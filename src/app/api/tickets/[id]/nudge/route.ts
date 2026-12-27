import { NextResponse, type NextRequest } from "next/server";
import { pool } from "@/lib/server/db";
import { isAboutTrainer } from "@/lib/iris/trainer-routing";
import { dbError, requireSession } from "@/lib/server/auth";
import { respondConfig, sendWhatsAppTemplate, toE164 } from "@/lib/server/respond-io";
import { RateLimitError, enforceRateLimit, userKey } from "@/lib/server/rate-limit";

/**
 * Admin-only: send an instant in-app nudge to a ticket's owners (or chosen
 * employees) asking them to close the ticket on priority, plus the respondio_nudge
 * WhatsApp template via respond.io ({{1}} first name, {{2}} ticket id,
 * {{3}} title, {{4}} ticket id).
 * Body: { employeeIds?: string[]; message?: string }
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/tickets/[id]/nudge">) {
  const auth = await requireSession({ admin: true });
  if ("error" in auth) return auth.error;
  const { session } = auth;
  try {
    await enforceRateLimit("ticket-write", userKey(session.user_id));
  } catch (e) {
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: e.message }, { status: 429, headers: { "Retry-After": String(e.resetsInSec) } });
    }
    return NextResponse.json({ error: "Try again in a moment." }, { status: 503 });
  }

  const { id } = await ctx.params;
  const b = await request.json().catch(() => ({}));
  const message = typeof b.message === "string" ? b.message.trim().slice(0, 500) : "";
  const requested: string[] = Array.isArray(b.employeeIds)
    ? b.employeeIds.filter((x: unknown): x is string => typeof x === "string").slice(0, 50)
    : [];

  const client = await pool.connect();
  try {
    await client.query("set search_path = iris, public");
    const t = (
      await client.query(
        "select id, ticket_id, title, priority, status, assignee_id, assignee_ids, category, collected_info from tickets where id = $1 or ticket_id = $1 limit 1",
        [id],
      )
    ).rows[0];
    if (!t) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

    const owners: string[] = [...new Set([t.assignee_id, ...(t.assignee_ids ?? [])].filter(Boolean))];
    // A ticket about a trainer is only discussed with the people who own it.
    const about = isAboutTrainer({ category: t.category, collectedInfo: t.collected_info });
    const targets = requested.length ? (about ? requested.filter((x) => owners.includes(x)) : requested) : owners;
    if (!targets.length) return NextResponse.json({ error: "This ticket has no owner to nudge" }, { status: 400 });

    const { rows: people } = await client.query(
      `select e.id, e.name, e.phone, u.id as user_id
         from employees e left join users u on u.employee_id = e.id and u.is_active is not false
        where e.id = any($1)`,
      [targets],
    );
    const actorName =
      (await client.query("select name from employees where id = $1", [session.employee_id])).rows[0]?.name ?? session.email;

    const title = "Priority request on your ticket";
    const body = `${t.ticket_id}: ${t.title}\n${message ? `${actorName}: ${message}` : `${actorName} has asked you to prioritise this. Post an update with a completion date, or mark it resolved.`}`;
    const sent: string[] = [];
    const skipped: string[] = [];
    for (const p of people) {
      if (!p.user_id) {
        skipped.push(p.name);
        continue;
      }
      await client.query("select create_notification($1, $2, $3, $4, $5, $6)", [
        p.user_id,
        "critical",
        title,
        body,
        t.id,
        t.priority ?? "P2",
      ]);
      sent.push(p.name);
    }
    // WhatsApp: independent of the in-app notification (someone without an IRIS
    // login can still get the WhatsApp). Failures never block the nudge.
    const whatsapp: string[] = [];
    const whatsappSkipped: { name: string; reason: string }[] = [];
    const cfg = await respondConfig(client).catch(() => null);
    await Promise.all(
      people.map(async (p) => {
        if (!cfg) return whatsappSkipped.push({ name: p.name, reason: "respond.io is not connected" });
        const phone = toE164(p.phone);
        if (!phone) return whatsappSkipped.push({ name: p.name, reason: "no phone number on file" });
        const [firstName, ...rest] = String(p.name ?? "").trim().split(/\s+/);
        try {
          await sendWhatsAppTemplate(cfg, { phone, firstName: firstName || "there", lastName: rest.join(" ") }, "respondio_nudge", [
            firstName || "there",
            t.ticket_id,
            t.title,
            t.ticket_id,
          ]);
          whatsapp.push(p.name);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error("[nudge] WhatsApp failed", t.ticket_id, p.id, msg);
          // Admin-only endpoint: show the provider's reason so failures can be fixed without log access.
          whatsappSkipped.push({ name: p.name, reason: `WhatsApp send failed: ${msg.slice(0, 200)}` });
        }
      }),
    );

    if (sent.length || whatsapp.length) {
      const parts = [
        sent.length ? `in-app: ${sent.join(", ")}` : "",
        whatsapp.length ? `WhatsApp: ${whatsapp.join(", ")}` : "",
        whatsappSkipped.length ? `WhatsApp not sent: ${whatsappSkipped.map((w) => `${w.name} (${w.reason})`).join(", ")}` : "",
      ].filter(Boolean);
      await client
        .query(
          `insert into ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
           values ($1, 'nudge', $2, $3, $4)`,
          [t.id, `Nudged to close on priority (${parts.join("; ")})`, session.user_id, actorName],
        )
        .catch(() => {});
    }
    return NextResponse.json({ sent, skipped, whatsapp, whatsappSkipped });
  } catch (err) {
    return dbError(err);
  } finally {
    client.release();
  }
}
