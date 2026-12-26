import { NextResponse, after } from "next/server";
import { asSystem, withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { notifyTicketEvent } from "@/lib/server/notify";
import { enforceRateLimit, userKey } from "@/lib/server/rate-limit";
import { normalizeIdempotencyKey, idempotentReplayHeader } from "@/lib/iris/ops-policy";
import { sweepAfterResponse } from "@/lib/server/sweeps";
import { memberDetailGaps } from "@/lib/iris/intake-schema";
import { createTicket } from "@/lib/server/create-ticket";
import { SYSTEM_TAGS } from "@/lib/server/info-only";
import { autoLinkTicket } from "@/lib/server/auto-link";
import { TICKET_LIST_SELECT, attachThreads, fetchTicket, toClientTicket } from "@/lib/server/tickets";
import { realMomenceId } from "@/lib/iris/momence-id";
import { enrichTicket } from "@/lib/server/ai-enrich";

export async function GET(request: Request) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  // ?since=<ISO>: only tickets that changed after it, so an open tab can stay current for a few
  // bytes a minute instead of re-reading every ticket and thread.
  const sinceRaw = new URL(request.url).searchParams.get("since");
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw) : null;
  try {
    const now = new Date().toISOString();
    if (since) {
      const rows = await withUser(auth.session.user_id, async (c) =>
        (
          await c.query(
            `${TICKET_LIST_SELECT}
              where t.updated_at > $1
                 or t.id in (select a.ticket_id from ticket_activities a where a.created_at > $1)
                 or t.id in (select m.ticket_id from ticket_comments m where m.created_at > $1)
              order by t.created_at desc limit 500`,
            [since],
          )
        ).rows,
      );
      // Deleted tickets leave no row to compare, so their ids come from the audit log.
      const deletedIds = await asSystem(async (c) => {
        if (rows.length) await attachThreads(c, rows);
        const gone = await c.query<{ entity_id: string }>(
          "select entity_id from audit_log where action = 'ticket_deleted' and created_at > $1 limit 500",
          [since],
        );
        return gone.rows.map((r) => r.entity_id);
      });
      sweepAfterResponse();
      return NextResponse.json({ tickets: rows.map(toClientTicket), deletedIds, now, partial: true });
    }
    // RLS decides which tickets are visible; threads for exactly those ids are
    // then read in one batch without re-checking access per row.
    const rows = await withUser(auth.session.user_id, async (c) =>
      (await c.query(`${TICKET_LIST_SELECT} order by t.created_at desc`)).rows,
    );
    await asSystem((c) => attachThreads(c, rows));
    // Every open tab polls this route - the request-driven sweeps (SLA, escalation,
    // outbox drain) ride on it after the response, claimed once per window.
    sweepAfterResponse();
    return NextResponse.json({ tickets: rows.map(toClientTicket), now });
  } catch (err) {
    return dbError(err);
  }
}

const PRIORITIES = ["P0", "P1", "P2", "P3"];
const SOURCES = ["manual", "ai_assistant", "email", "webhook", "form_intake", "voice"];
const strList = (v: unknown, max = 10) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 64)))].slice(0, max) : [];
const str = (v: unknown, max = 5000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export async function POST(request: Request) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { session } = auth;
  try {
    await enforceRateLimit("ticket-create", userKey(session.user_id));
  } catch (e) {
    const resetsIn = e instanceof Error && "resetsInSec" in e ? String((e as { resetsInSec: number }).resetsInSec) : "60";
    return NextResponse.json({ error: (e as Error).message }, { status: 429, headers: { "Retry-After": resetsIn } });
  }
  const b = await request.json().catch(() => ({}));
  const title = str(b.title, 300);
  const category = str(b.category, 120);
  if (!title || !category) return NextResponse.json({ error: "Title and category are required" }, { status: 400 });
  const requestedPriority = PRIORITIES.includes(b.priority) ? b.priority : "P2";
  // Members affected: say who and how badly, or it can't be raised. A P0 is never held up.
  const info = b.collectedInfo && typeof b.collectedInfo === "object" ? b.collectedInfo : {};
  const answers = info.intake?.details ?? (info.templateValues ? { memberImpact: info.templateValues.memberImpact, affectedMembers: info.templateValues.affectedMembers, disruption: info.templateValues.disruption } : null);
  if (requestedPriority !== "P0" && answers && typeof answers === "object") {
    const gaps = memberDetailGaps(answers, Boolean(str(b.affectedClient) || str(b.clientMomenceId)));
    if (gaps.length) return NextResponse.json({ error: `Before this can be raised, add: ${gaps.join(", ")}`, missing: gaps }, { status: 422 });
  }
  const source = SOURCES.includes(b.source) ? b.source : "manual";
  const tags = Array.isArray(b.tags) ? b.tags.filter((t: unknown) => typeof t === "string" && !SYSTEM_TAGS.includes(t)).slice(0, 20) : [];
  const idempotencyKey = normalizeIdempotencyKey(
    request.headers.get("idempotency-key") ?? request.headers.get("x-idempotency-key") ?? b.idempotencyKey,
  );

  try {
    if (idempotencyKey) {
      const existingId = await withUser(session.user_id, async (c) => {
        const { rows } = await c.query(`select id from tickets where created_by_user_id = $1 and idempotency_key = $2`, [
          session.user_id,
          idempotencyKey,
        ]);
        return rows[0]?.id as string | undefined;
      });
      if (existingId) {
        const ticket = await withUser(session.user_id, (c) => fetchTicket(c, existingId));
        return NextResponse.json({ ticket }, { headers: idempotentReplayHeader(idempotencyKey) });
      }
    }

    // Trainer Feedback is admin-only under RLS. Anyone may still file one: the insert runs
    // as the system (values are all server-built) and the filer gets a receipt, not the record.
    const adminOnly = category === "Trainer Feedback" && session.role !== "admin";
    const run = <T,>(fn: Parameters<typeof asSystem<T>>[0]) => (adminOnly ? asSystem(fn) : withUser(session.user_id, fn));
    const ticket = await run(async (c) => {
      const id = await createTicket(c, {
        title,
        description: str(b.description) ?? "",
        category,
        subcategory: str(b.subcategory, 120),
        priority: requestedPriority,
        source,
        studioCode: str(b.studioCode, 10),
        departmentCode: str(b.departmentCode, 10),
        tags,
        reporterEmployeeId: session.employee_id ?? null,
        createdByUserId: session.user_id,
        idempotencyKey,
        manualRouting: b.manualRouting === true,
        manualPriority: b.manualPriority === true,
        overrideOwners: b.overrideOwners === true && session.role === "admin",
        applyRoutingRules: b.applyRoutingRules !== false,
        assigneeId: str(b.assigneeId, 64),
        assigneeIds: strList(b.assigneeIds),
        departmentCodes: strList(b.departmentCodes),
        // The intake AI's rulebook pick travels with the draft; keywords are the fallback.
        aiRouting: { rule: str(b.routingRule, 40), also: strList(b.routingAlso) },
        affectedClient: str(b.affectedClient, 200),
        clientMomenceId: str(realMomenceId(b.clientMomenceId), 64),
        membershipId: str(b.membershipId, 64),
        bookingId: str(realMomenceId(b.bookingId), 64),
        businessImpact: str(b.businessImpact),
        operationalImpact: str(b.operationalImpact),
        severity: str(b.severity, 40),
        recommendedResolution: str(b.recommendedResolution),
        // Keys starting with "_" are IRIS's own routing facts, never taken from a request.
        collectedInfo:
          b.collectedInfo && typeof b.collectedInfo === "object" && !Array.isArray(b.collectedInfo)
            ? Object.fromEntries(Object.entries(b.collectedInfo as Record<string, unknown>).filter(([k]) => !k.startsWith("_")))
            : {},
      });
      return fetchTicket(c, id);
    });
    if (ticket) notifyTicketEvent("ticket_created", ticket, session);
    // Tidy title / summary / facts and second-check the category, after the response is sent.
    if (ticket) after(() => enrichTicket(ticket.id, { userId: session.user_id }).then(() => undefined, () => undefined));
    // Link it to tickets about the same equipment, area, class, trainer, member or partner.
    if (ticket) after(() => asSystem(async (c) => { await c.query("set search_path = iris, public"); await autoLinkTicket(c, ticket.id); }).then(() => undefined, () => undefined));
    if (adminOnly && ticket) {
      return NextResponse.json(
        { ticket: { id: ticket.id, ticketId: ticket.ticketId, title: ticket.title, category: ticket.category, status: ticket.status }, locked: true },
        { status: 201 },
      );
    }
    return NextResponse.json({ ticket }, { status: 201 });
  } catch (err) {
    // A concurrent request with the same key won the insert race: replay the first ticket.
    if (idempotencyKey && (err as { code?: string })?.code === "23505" && (err as { constraint?: string }).constraint === "uq_tickets_idempotency") {
      const existing = await asSystem(async (c) => {
        const { rows } = await c.query(`select id from tickets where created_by_user_id = $1 and idempotency_key = $2`, [
          session.user_id,
          idempotencyKey,
        ]);
        return rows[0]?.id ? await fetchTicket(c, rows[0].id as string) : null;
      }).catch(() => null);
      if (existing) {
        const headers = idempotentReplayHeader(idempotencyKey);
        if (category === "Trainer Feedback" && session.role !== "admin") {
          return NextResponse.json(
            { ticket: { id: existing.id, ticketId: existing.ticketId, title: existing.title, category: existing.category, status: existing.status }, locked: true },
            { headers },
          );
        }
        return NextResponse.json({ ticket: existing }, { headers });
      }
    }
    return dbError(err);
  }
}
