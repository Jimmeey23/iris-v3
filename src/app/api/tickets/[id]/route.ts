import { after, NextResponse, type NextRequest } from "next/server";
import { asSystem, withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { enforceRateLimit, userKey } from "@/lib/server/rate-limit";
import { fetchTicket } from "@/lib/server/tickets";
import { loadStaff } from "@/lib/server/trainer-owners";
import { allowedSentence, isAboutTrainer, trainerRouteFor } from "@/lib/iris/trainer-routing";
import { decideOwnership, policyCollectedInfo } from "@/lib/iris/ownership-policy";
import { cleanNextStep, isDone, storedNextStep } from "@/lib/iris/next-step";
import { INFO_ONLY_TAG, SYSTEM_TAGS, isFormAssessment, releaseInfoOnly } from "@/lib/server/info-only";
import { holdToTrainerManagers, ownerForDepartment, rerouteTicket, routingFacts, withFullAccess } from "@/lib/server/create-ticket";
import { slaTargetsFor } from "@/lib/server/sla-targets";
import { enrichTicket } from "@/lib/server/ai-enrich";
import { notifyTicketEvent, statusEvent } from "@/lib/server/notify";

const STATUSES = ["open", "in_progress", "awaiting_response", "resolved", "closed", "escalated"];
const PRIORITIES = ["P0", "P1", "P2", "P3"];
const strList = (v: unknown, max = 10) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 64)))].slice(0, max) : [];
const SLA = ["on_track", "at_risk", "breached", "paused"];

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/tickets/[id]">) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  try {
    const ticket = await withUser(auth.session.user_id, (c) => fetchTicket(c, id));
    if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ticket });
  } catch (err) {
    return dbError(err);
  }
}

interface BeforeSnapshot {
  status: string;
  priority: string;
  assignee_id: string | null;
  assignee_ids: string[] | null;
  department_codes: string[] | null;
  escalation_level: number;
  sla_status: string;
  created_at: string;
  resolution_summary: string | null;
}

/** Diff the pre-update row against the saved ticket and notify each stage that changed. */
function notifyPatchChanges(
  before: BeforeSnapshot,
  ticket: NonNullable<Awaited<ReturnType<typeof fetchTicket>>>,
  session: Parameters<typeof notifyTicketEvent>[2],
) {
  const newAssignee = ticket.assigneeId ?? null;
  if (newAssignee !== before.assignee_id && newAssignee) {
    notifyTicketEvent("ticket_assigned", ticket, session, { previousAssigneeId: before.assignee_id });
  }

  const prevOwners = new Set(before.assignee_ids ?? (before.assignee_id ? [before.assignee_id] : []));
  const addedOwners = (ticket.assigneeIds ?? []).filter((oid) => !prevOwners.has(oid) && oid !== newAssignee);
  if (addedOwners.length > 0) {
    notifyTicketEvent("owner_added", ticket, session, { addedOwnerIds: addedOwners });
  }

  const prevDepts = new Set(before.department_codes ?? []);
  const addedDepts = (ticket.departmentCodes ?? []).filter((dc) => !prevDepts.has(dc) && dc !== ticket.departmentCode);
  if (addedDepts.length > 0) {
    notifyTicketEvent("department_added", ticket, session, { addedDepartmentCodes: addedDepts });
  }

  const ev = statusEvent(before.status, ticket.status);
  if (ev && !(ev === "escalated" && ticket.escalationLevel > before.escalation_level)) {
    notifyTicketEvent(ev, ticket, session, { previousStatus: before.status });
  }
  if (ticket.escalationLevel > before.escalation_level) notifyTicketEvent("escalated", ticket, session);
  if (ticket.slaStatus !== before.sla_status) {
    if (ticket.slaStatus === "breached") notifyTicketEvent("sla_breached", ticket, session, { dedupe: `sla:${ticket.slaResolutionTarget}` });
    else if (ticket.slaStatus === "at_risk") notifyTicketEvent("sla_at_risk", ticket, session, { dedupe: `sla:${ticket.slaResolutionTarget}` });
  }
}

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/tickets/[id]">) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  try {
    await enforceRateLimit("ticket-write", userKey(auth.session.user_id));
  } catch (e) {
    const resetsIn = e instanceof Error && "resetsInSec" in e ? String((e as { resetsInSec: number }).resetsInSec) : "60";
    return NextResponse.json({ error: (e as Error).message }, { status: 429, headers: { "Retry-After": resetsIn } });
  }
  const b = await request.json().catch(() => ({}));

  const sets: string[] = [];
  const vals: unknown[] = [];
  const set = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };

  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    set("status", b.status);
  }
  if (b.priority !== undefined) {
    if (!PRIORITIES.includes(b.priority)) return NextResponse.json({ error: "Invalid priority" }, { status: 400 });
    set("priority", b.priority);
  }
  if (b.slaStatus !== undefined) {
    if (!SLA.includes(b.slaStatus)) return NextResponse.json({ error: "Invalid SLA status" }, { status: 400 });
    set("sla_status", b.slaStatus);
  }
  // Owners are set inside the transaction: who may own the ticket depends on what it is about.
  const ownersSent = b.assigneeId !== undefined || Array.isArray(b.assigneeIds);
  if (Array.isArray(b.departmentCodes)) set("department_codes", strList(b.departmentCodes));
  if (b.departmentCode !== undefined) set("department_code", b.departmentCode || null);
  // Linked tickets are stored by their human ticket number (P57-…); tags are free text.
  if (Array.isArray(b.relatedTicketIds)) set("related_ticket_ids", strList(b.relatedTicketIds, 20).filter((x) => /^P57-[A-Z0-9-]{1,20}$/i.test(x)).slice(0, 20));
  let tagsAt = -1;
  if (Array.isArray(b.tags)) {
    set("tags", strList(b.tags, 30).map((x) => x.slice(0, 60)).filter((x) => !SYSTEM_TAGS.includes(x)));
    tagsAt = vals.length - 1;
  }
  if (typeof b.resolutionSummary === "string") set("resolution_summary", b.resolutionSummary.slice(0, 5000));
  if (typeof b.resolution === "string") set("resolution", b.resolution.slice(0, 5000));
  if (typeof b.investigationNotes === "string") set("investigation_notes", b.investigationNotes.slice(0, 10000));
  if (b.escalationLevel !== undefined) {
    if (!Number.isInteger(b.escalationLevel)) return NextResponse.json({ error: "Invalid escalation level" }, { status: 400 });
    if (auth.session.role !== "admin" && auth.session.role !== "manager") {
      return NextResponse.json({ error: "Only admins and managers can change the escalation level" }, { status: 403 });
    }
    set("escalation_level", Math.max(0, Math.min(5, b.escalationLevel)));
  }
  // Non-admins can't add SLA time directly; they request it from their reporting manager
  // via /api/sla-extensions and it's added only on approval.
  if (b.slaStatus !== undefined && auth.session.role !== "admin") {
    return NextResponse.json({ error: "Only admins can pause or change the SLA" }, { status: 403 });
  }
  if (b.extendSlaHours !== undefined && auth.session.role !== "admin") {
    return NextResponse.json({ error: "Ask your reporting manager for more time instead" }, { status: 403 });
  }
  if (b.extendSlaHours !== undefined && b.slaResolutionTarget !== undefined) {
    // Both would assign sla_resolution_target in one UPDATE, which Postgres rejects.
    return NextResponse.json({ error: "Send either extendSlaHours or slaResolutionTarget, not both" }, { status: 400 });
  }
  const extendHours = Number.isFinite(b.extendSlaHours) && b.extendSlaHours > 0 ? Math.min(168, Math.floor(b.extendSlaHours)) : 0;
  if (b.acknowledge === true) {
    vals.push(
      JSON.stringify({
        _requires_acknowledgment: false,
        _acknowledged_at: new Date().toISOString(),
        _acknowledged_by: auth.session.email,
      }),
    );
    sets.push(`collected_info = coalesce(collected_info, '{}'::jsonb) || $${vals.length}::jsonb`);
    // The reporter acknowledging their own ticket is not a first response.
    vals.push(auth.session.user_id);
    sets.push(
      `first_response_at = case when created_by_user_id is distinct from $${vals.length}::uuid then coalesce(first_response_at, now()) else first_response_at end`,
    );
  }
  // Reopening clears the resolution timestamp so SLA and reports treat it as live again.
  if (b.status !== undefined && !["resolved", "closed"].includes(b.status)) sets.push("resolved_at = null");

  const isAdmin = auth.session.role === "admin";
  if (isAdmin) {
    const text = (k: string, col: string, max: number, required = false) => {
      if (typeof b[k] !== "string") return;
      const v = b[k].trim().slice(0, max);
      if (required && !v) return;
      set(col, v || null);
    };
    text("title", "title", 300, true);
    text("description", "description", 20000, true);
    text("category", "category", 120, true);
    text("subcategory", "subcategory", 160);
    text("studioCode", "studio_code", 16);
    text("recommendedResolution", "recommended_resolution", 10000);
    text("businessImpact", "business_impact", 5000);
    text("severity", "severity", 40);
    if (b.slaResolutionTarget === null || typeof b.slaResolutionTarget === "string") {
      const d = b.slaResolutionTarget ? new Date(b.slaResolutionTarget) : null;
      if (d && Number.isNaN(d.getTime())) return NextResponse.json({ error: "Invalid SLA target" }, { status: 400 });
      set("sla_resolution_target", d);
      // A hand-set future target un-breaches the clock (paused stays paused).
      if (d && d.getTime() > Date.now()) sets.push(`sla_status = case when sla_status = 'paused' then 'paused' else 'on_track' end`);
    }
    if (b.unlock === true) sets.push("metadata = metadata - 'legacy_import' - 'lock_assignment' - 'sla_exempt'");
  }
  // extendSlaHours is applied inside the transaction below, so it counts as a change here.
  // The next step is stored in its own statement below, so it counts as a change here too.
  const hasNextStep = Boolean(b.nextStep && typeof b.nextStep === "object");
  if (!sets.length && !ownersSent && extendHours <= 0 && !hasNextStep) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  try {
    let before: BeforeSnapshot | null = null;
    const prevCategory: { category?: string | null; subcategory?: string | null } = {};
    const staff = ownersSent ? await loadStaff() : [];
    const ticket = await withUser(auth.session.user_id, async (c) => {
      const cur = (
        await c.query(
          "select metadata, status, priority, assignee_id, assignee_ids, department_codes, escalation_level, sla_status, created_at, resolution_summary, category, subcategory, tags, title, description, studio_code, collected_info, collected_info->'_next' as next_step, iris.sla_clock_start(created_at, metadata) as clock_start from tickets where id = $1 for update",
          [id],
        )
      ).rows[0];
      before = cur ?? null;
      if (!cur) return null;
      prevCategory.category = cur.category;
      prevCategory.subcategory = cur.subcategory;
      if (!isAdmin && cur.metadata?.lock_assignment && (b.assigneeId !== undefined || b.assigneeIds !== undefined)) {
        throw Object.assign(new Error("Imported legacy tickets can't be reassigned"), { code: "P0001" });
      }
      if (!isAdmin && cur.metadata?.legacy_import && (b.status !== undefined || hasNextStep || b.extendSlaHours !== undefined || b.slaStatus !== undefined)) {
        throw Object.assign(new Error("Imported legacy tickets are closed and read-only"), { code: "P0001" });
      }
      // Information-only tickets (trainer assessments from the forms) have no lifecycle: no
      // reopening, no priority/SLA and no escalation. Older hosted class and trainer feedback
      // filed this way becomes a live ticket when it is recategorised; an assessment never does.
      const infoOnly = Array.isArray(cur.tags) && cur.tags.includes(INFO_ONLY_TAG);
      // These tags switch off status, SLA and escalation, so only IRIS sets or removes them:
      // editing the tag list keeps whatever the ticket had.
      if (tagsAt >= 0) vals[tagsAt] = [...(vals[tagsAt] as string[]), ...SYSTEM_TAGS.filter((x) => cur.tags?.includes(x))];
      const recategorising = typeof b.category === "string" && b.category.trim() && b.category.trim() !== cur.category;
      if (
        infoOnly &&
        (!recategorising || isFormAssessment(cur.tags)) &&
        (b.status !== undefined || b.priority !== undefined || b.escalationLevel !== undefined || hasNextStep ||
          b.slaStatus !== undefined || b.extendSlaHours !== undefined || b.slaResolutionTarget !== undefined)
      ) {
        throw Object.assign(new Error("This ticket is for information only: it has no status, SLA or escalation to change"), { code: "P0001" });
      }
      // More time on a finished ticket would only rewrite whether it met its SLA.
      if (extendHours > 0 && ["resolved", "closed"].includes(cur.status) && (b.status === undefined || ["resolved", "closed"].includes(b.status))) {
        throw Object.assign(new Error("This ticket is already resolved, so its SLA can't be extended. Reopen it first."), { code: "P0001" });
      }
      // Resolving needs a resolution summary: sent with this request or already on the ticket.
      // Closing straight from a live status resolves it too, so it needs the same summary.
      const resolving = b.status === "resolved" ? cur.status !== "resolved" : b.status === "closed" && !["resolved", "closed"].includes(cur.status);
      if (resolving && !(b.resolutionSummary?.trim?.() || cur.resolution_summary)) {
        throw Object.assign(new Error("A resolution summary is required to resolve a ticket"), { code: "P0001" });
      }

      // A ticket about a trainer is only ever owned by their managers or an admin.
      const nextCategory = (isAdmin && typeof b.category === "string" && b.category.trim()) || cur.category;
      const recategorised = nextCategory !== cur.category;
      const aboutTrainer = isAboutTrainer({ category: nextCategory, collectedInfo: recategorised ? null : cur.collected_info });
      let newRouting: Record<string, unknown> | null = null;
      if (aboutTrainer && ownersSent) {
        const pick = (k: string, now: string) => (isAdmin && typeof b[k] === "string" && b[k].trim() ? (b[k] as string) : now);
        const about = {
          title: pick("title", cur.title), description: pick("description", cur.description ?? ""),
          studioCode: pick("studioCode", cur.studio_code), studioCity: null, collectedInfo: cur.collected_info,
        };
        const route = trainerRouteFor(about, staff);
        const had: string[] = cur.assignee_ids?.length ? cur.assignee_ids : cur.assignee_id ? [cur.assignee_id] : [];
        const asked = [...(b.assigneeId ? [String(b.assigneeId)] : []), ...(Array.isArray(b.assigneeIds) ? strList(b.assigneeIds) : !had.includes(b.assigneeId) ? had.filter((x) => x !== cur.assignee_id) : had)];
        if (asked.some((x) => !route.allowed.includes(x) && !had.includes(x))) {
          throw Object.assign(new Error(`This is about a trainer, so it can only go to ${allowedSentence(route, staff)}`), { code: "P0001" });
        }
        let owners = [...new Set(asked)].filter((x) => route.allowed.includes(x));
        if (!owners.length) owners = route.owners;
        // A manager handing it on stays a co-owner, or they would lose sight of it mid-save.
        const actor = auth.session.employee_id;
        if (!isAdmin && actor && had.includes(actor) && route.allowed.includes(actor) && !owners.includes(actor)) owners.push(actor);
        const lead = b.assigneeId && owners.includes(b.assigneeId) ? b.assigneeId : cur.assignee_id && owners.includes(cur.assignee_id) ? cur.assignee_id : owners[0];
        set("assignee_id", lead);
        set("assignee_ids", [lead, ...owners.filter((x) => x !== lead)]);
        if (recategorised) {
          const policy = decideOwnership({ ...about, category: nextCategory, subcategory: null, reporterEmployeeId: null, staff });
          if (policy) newRouting = policyCollectedInfo(policy);
        }
      } else {
        if (b.assigneeId !== undefined) set("assignee_id", b.assigneeId || null);
        if (Array.isArray(b.assigneeIds)) set("assignee_ids", strList(b.assigneeIds));
      }

      // If reassigned and `routing.require_acknowledgment` is enabled, flag acknowledgment required
      if (b.assigneeId && b.assigneeId !== cur.assignee_id && b.acknowledge !== true) {
        const reqAck = (await c.query("select value from app_settings where key = 'routing.require_acknowledgment'")).rows[0];
        if (reqAck?.value === true) {
          vals.push(JSON.stringify({ _requires_acknowledgment: true, _acknowledged_at: null }));
          sets.push(`collected_info = coalesce(collected_info, '{}'::jsonb) || $${vals.length}::jsonb`);
        }
      }

      // Recompute SLA targets when priority changes (unless admin passed explicit slaResolutionTarget)
      let extended = false;
      if (b.priority && b.priority !== cur.priority && b.slaResolutionTarget === undefined) {
        // Count from the SLA clock start: the reopen, when the ticket was reopened.
        const clockStart = cur.clock_start ?? cur.created_at;
        const targets = await slaTargetsFor(c, b.priority, clockStart ? new Date(clockStart) : new Date());
        if (targets) {
          // Keep time already granted through approved extension requests.
          const approvedHours = Number(
            (
              await c.query("select coalesce(sum(hours), 0) as h from sla_extension_requests where ticket_id = $1 and status = 'approved' and coalesce(decided_at, created_at) >= $2", [id, cur.clock_start ?? cur.created_at])
            ).rows[0]?.h ?? 0,
          );
          let resolutionTarget = new Date(targets.slaResolutionTarget);
          if (approvedHours > 0) resolutionTarget = new Date(resolutionTarget.getTime() + approvedHours * 3600_000);
          // An extension in the same request is applied on top of the recomputed target.
          if (extendHours > 0) {
            resolutionTarget = new Date(Math.max(resolutionTarget.getTime(), Date.now()) + extendHours * 3600_000);
            extended = true;
          }
          set("sla_response_target", targets.slaResponseTarget);
          set("sla_resolution_target", resolutionTarget);
        }
      }
      if (extendHours > 0 && !extended) {
        // Extend from now when the target has already passed, so the extension is real time.
        vals.push(extendHours);
        sets.push(`sla_resolution_target = greatest(coalesce(sla_resolution_target, now()), now()) + make_interval(hours => $${vals.length}::int)`);
      }
      if (extendHours > 0) {
        // The target moved into the future: a breached/at-risk clock is live again. The
        // calculate_sla trigger re-derives the precise value on the next status change.
        sets.push(`sla_status = case when sla_status = 'paused' then 'paused' else 'on_track' end`);
      }

      const routedBefore = await routingFacts(c, id);
      if (sets.length) {
        vals.push(id);
        await c.query(`update tickets set ${sets.join(", ")} where id = $${vals.length}`, vals);
      }

      // Moved into or out of trainer feedback: the stored rule and escalation order follow.
      if (newRouting) {
        await c.query("update tickets set collected_info = coalesce(collected_info, '{}'::jsonb) || $2::jsonb where id = $1", [id, JSON.stringify(newRouting)]);
      } else if (ownersSent && recategorised && isAboutTrainer({ collectedInfo: cur.collected_info })) {
        await c.query("update tickets set collected_info = collected_info #- '{_routing,rule}' where id = $1", [id]);
      }

      // Who the ticket waits on and when to check back. Finishing it clears both, so a
      // reopened ticket doesn't come back with an old follow-up date.
      const status = b.status ?? cur.status;
      if (isDone(status)) {
        if (cur.next_step) await c.query("update tickets set collected_info = collected_info - '_next' where id = $1", [id]);
      } else if (hasNextStep) {
        const next = cleanNextStep(b.nextStep, { by: "person", status, previous: storedNextStep({ _next: cur.next_step }) });
        if (!next) throw Object.assign(new Error("Say who it's waiting on and what happens next"), { code: "P0001" });
        await c.query("update tickets set collected_info = coalesce(collected_info, '{}'::jsonb) || jsonb_build_object('_next', $2::jsonb) where id = $1", [id, JSON.stringify(next)]);
      }

      // An owner chosen by a person stays put when the ticket is later recategorised.
      const ownersPicked = b.assigneeId !== undefined || Array.isArray(b.assigneeIds);
      if (ownersPicked) {
        await c.query(
          `update tickets set collected_info = coalesce(collected_info, '{}'::jsonb)
             || jsonb_build_object('_routing', coalesce(collected_info->'_routing', '{}'::jsonb) || '{"decided_by": "manual"}'::jsonb)
            where id = $1`,
          [id],
        );
      } else if (typeof b.departmentCode === "string" && b.departmentCode && b.status === undefined) {
        // Handed to a department that wasn't on the ticket: someone there takes it.
        await ownerForDepartment(c, id, b.departmentCode, cur.department_codes ?? []);
      }

      if (b.acknowledge === true) {
        await c
          .query(
            `insert into ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
             values ($1, 'acknowledged', 'Ownership acknowledged', $2, $3)`,
            [id, auth.session.user_id, auth.session.email],
          )
          .catch(() => {});
      }

      // Manual escalation changes get the same audit trail as the automatic sweep.
      if (Number.isInteger(b.escalationLevel) && b.escalationLevel !== cur.escalation_level) {
        const nextLevel = Math.max(0, Math.min(5, b.escalationLevel));
        const up = nextLevel > cur.escalation_level;
        const reason =
          (typeof b.escalationReason === "string" && b.escalationReason.trim().slice(0, 500)) ||
          (up ? `Manually escalated to level ${nextLevel}.` : `Manually de-escalated to level ${nextLevel}.`);
        await c
          .query(
            `insert into escalation_log (ticket_id, escalation_level, escalated_to_role, reason, automatic, escalated_by_user_id)
             values ($1, $2, $3, $4, false, $5)`,
            [id, nextLevel, up ? "manual" : "manual_deescalation", reason, auth.session.user_id],
          )
          .catch(() => {});
        await c
          .query(
            `insert into ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
             values ($1, $2, $3, $4, $5)`,
            [id, up ? "escalated" : "deescalated", reason, auth.session.user_id, auth.session.email],
          )
          .catch(() => {});
      }

      // Older feedback filed as information only becomes a live ticket once recategorised.
      const now = (await c.query("select category, subcategory from tickets where id = $1", [id])).rows[0];
      if (now && (now.category !== cur.category || now.subcategory !== cur.subcategory)) {
        await releaseInfoOnly(c, id, { reopen: b.status === undefined });
      }
      // New category or studio: the right owner and escalation chain may have changed too.
      if (routedBefore && !ownersPicked) {
        if (b.departmentCode === undefined && !Array.isArray(b.departmentCodes)) await rerouteTicket(c, id, routedBefore);
        else await holdToTrainerManagers(c, id, routedBefore);
      }
      // Still shown once to whoever made the change, even if it has now left their queue.
      return withFullAccess(c, () => fetchTicket(c, id));
    });
    if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (before) notifyPatchChanges(before, ticket, auth.session);
    // Recategorised by hand: re-read the ticket so its close-out questions fit the new
    // category (until then the keyword rules apply). One small AI call, after the response.
    if ("category" in prevCategory && (prevCategory.category !== ticket.category || prevCategory.subcategory !== ticket.subcategory)) {
      const ticketId = ticket.id;
      const userId = auth.session.user_id;
      after(() => enrichTicket(ticketId, { userId, force: true }).then(() => undefined, () => undefined));
    }
    return NextResponse.json({ ticket });
  } catch (err) {
    return dbError(err);
  }
}

/** Admin-only hard delete. Activities, comments and attachments cascade; the audit log keeps a copy. */
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/tickets/[id]">) {
  const auth = await requireSession({ admin: true });
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  try {
    const gone = await asSystem(async (c) => {
      const { rows } = await c.query(
        "delete from tickets where id = $1 or ticket_id = $1 returning id, ticket_id, title, status, priority, studio_code, assignee_id",
        [id],
      );
      if (!rows[0]) return null;
      await c.query(
        `insert into audit_log (actor_user_id, actor_name, action, entity_type, entity_id, before_state)
         values ($1, $2, 'ticket_deleted', 'tickets', $3, $4)`,
        [auth.session.user_id, auth.session.email, rows[0].id, JSON.stringify(rows[0])],
      );
      return rows[0];
    });
    if (!gone) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ deleted: gone.ticket_id });
  } catch (err) {
    return dbError(err);
  }
}
