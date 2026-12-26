import "server-only";
import type { PoolClient } from "pg";
import { mainPool as pool } from "./db";
import { TICKET_SELECT, toClientTicket } from "./tickets";
import { notifyTicketEventNow } from "./notify";
import type { NotifyEvent } from "@/lib/iris/notify-events";
import type { Ticket } from "@/lib/iris/sample-tickets";
import type { BusinessHoursMap } from "@/lib/iris/sla-calculator";
import { accountableOwner, isTracked, mayNotify, reminderDue, safety, updateDueAfter, updateState } from "@/lib/iris/accountability";
import { ESCALATION_STEP_DAYS } from "@/lib/iris/ops-policy";

/**
 * The reminders that keep a ticket moving, before and after its deadline:
 *   - half-way to the deadline and the day before: the owner
 *   - an update is due: the owner; still nothing one more turn later: their manager too
 *   - a P0 not made safe in time: owner, manager and department head
 *   - at the top of the ladder and still open: everyone on it, once a week
 * Each goes out once (sla_trigger_log), and only in studio hours unless it is a P0.
 */
const WEEK = 7 * 86_400_000;
type Due = { event: NotifyEvent; key: string };

export function noticesDue(t: Ticket, o: { start: Date; lastRaised: Date | null; /** When the owner was reminded about the silence starting at this time. */ remindedAt: (key: string) => Date | null; nameOf: (id: string) => string | null; hours: BusinessHoursMap | null; now: Date }): Due[] {
  const { now, hours } = o;
  if (!isTracked(t) || t.slaStatus === "paused" || !mayNotify(t.priority, hours, now)) return [];
  const out: Due[] = [];
  const target = t.slaResolutionTarget ? new Date(t.slaResolutionTarget) : null;

  const reminder = target && reminderDue(o.start, target, now);
  if (reminder) out.push({ event: "sla_at_risk", key: `${reminder}:${target.toISOString()}` });

  const s = safety(t);
  if (s && !s.done && now > s.dueAt) out.push({ event: "safety_overdue", key: s.dueAt.toISOString() });

  const u = updateState(t, o.nameOf, hours, now);
  if (u?.late) {
    // The owner is always asked first; the manager hears only if that went unanswered a full turn.
    const key = u.from.toISOString();
    const reminded = o.remindedAt(key);
    if (!reminded) out.push({ event: "update_due", key });
    else if (now > updateDueAfter(reminded, { priority: t.priority, safe: Boolean(s?.done), hours })) out.push({ event: "update_missed", key });
  }

  if (target && t.escalationLevel >= ESCALATION_STEP_DAYS.length && target < now && o.lastRaised) {
    const weeks = Math.floor((+now - +o.lastRaised) / WEEK);
    if (weeks >= 1) out.push({ event: "late_review", key: `${target.toISOString()}:${weeks}` });
  }
  return out;
}

/** True the first time for this ticket, notice and key. */
async function first(c: PoolClient, id: string, d: Due): Promise<boolean> {
  const { rowCount } = await c.query(
    `insert into iris.sla_trigger_log (ticket_id, trigger_event, trigger_action, metadata)
     select $1, $2, 'notify', jsonb_build_object('key', $3::text)
      where not exists (select 1 from iris.sla_trigger_log where ticket_id = $1 and trigger_event = $2 and metadata->>'key' = $3::text)`,
    [id, d.event, d.key],
  );
  return (rowCount ?? 0) > 0;
}

export async function sendReminders({ now = new Date(), dry = false }: { now?: Date; dry?: boolean } = {}): Promise<{ ticket: string; event: string }[]> {
  const c = await pool.connect();
  const sent: { ticket: string; event: string }[] = [];
  try {
    await c.query("set search_path = iris, public");
    const rows = (
      await c.query(
        `select x.*, iris.sla_clock_start(x.created_at, x.metadata) as clock_start,
                (select max(l.escalated_at) from escalation_log l where l.ticket_id = x.id) as last_raised
           from (${TICKET_SELECT} where t.status not in ('resolved','closed') and t.sla_status <> 'paused'
                   and not ('info-only' = any(coalesce(t.tags, '{}'))) and coalesce(t.metadata->>'legacy_import', '') <> 'true') x`,
      )
    ).rows;
    const names = new Map((await c.query("select id, name from employees")).rows.map((r) => [r.id as string, r.name as string]));
    const reminded = new Map(
      (
        await c.query("select ticket_id, metadata->>'key' as key, fired_at from sla_trigger_log where trigger_event = 'update_due' and ticket_id = any($1)", [rows.map((r) => r.id)])
      ).rows.map((r) => [`${r.ticket_id}|${r.key}`, new Date(r.fired_at)]),
    );
    const hours = ((await c.query("select value from app_settings where key = 'sla.business_hours'")).rows[0]?.value ?? null) as BusinessHoursMap | null;
    for (const r of rows) {
      const t = toClientTicket(r) as unknown as Ticket;
      const due = noticesDue(t, { start: new Date(r.clock_start), lastRaised: r.last_raised ? new Date(r.last_raised) : null, nameOf: (id) => names.get(id) ?? null, remindedAt: (key) => reminded.get(`${t.id}|${key}`) ?? null, hours, now });
      for (const d of due) {
        if (!dry && !(await first(c, t.id, d))) continue;
        sent.push({ ticket: t.ticketId, event: d.event });
        if (dry) continue;
        const owner = accountableOwner(t);
        await notifyTicketEventNow(d.event, { id: t.id, title: t.title }, null, { dedupe: `${d.event}:${d.key}`, background: true, ...(d.event === "late_review" && owner ? { watcherEmployeeIds: [owner] } : {}) });
      }
    }
    return sent;
  } finally {
    c.release();
  }
}
