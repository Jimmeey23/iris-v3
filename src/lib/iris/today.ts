/**
 * The Today screen: one ranked list of what needs a person, in three groups, each row with
 * the reason it is there and the single most useful action. Finished, imported and
 * information-only tickets never appear. Pure.
 */
import type { Ticket } from "./sample-tickets";
import { followUpLabel } from "./follow-up";
import { isOverseer, latePlan, updateState } from "./accountability";
import { istDate } from "./when";
import type { BusinessHoursMap } from "./sla-calculator";
import { isDone, nextStepFor, type NextStep } from "./next-step";

export type TodayGroup = "now" | "waiting" | "watch";
export type TodayAction = { kind: "accept" | "start" | "assign" | "update"; label: string };
export type TodayItem = { ticket: Ticket; group: TodayGroup; reason: string; action: TodayAction; step: NextStep; rank: number };

export type TodayOptions = {
  me: string;
  /** "mine": tickets I own (plus ownerless ones for managers). "all": everything I can see. */
  scope: "mine" | "all";
  canAssign: boolean;
  ownerName: (id: string) => string | null;
  /** Studio hours, for working out when updates are due. */
  hours?: BusinessHoursMap | null;
  now?: Date;
};

const HOUR = 3_600_000;
const PRIORITY: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

export function spanLabel(ms: number): string {
  const h = Math.max(0, ms) / HOUR;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}

const dayPassed = (day: string, now: Date) => day < istDate(now);

export function buildToday(tickets: readonly Ticket[], o: TodayOptions): Record<TodayGroup, TodayItem[]> {
  const now = o.now ?? new Date();
  const out: Record<TodayGroup, TodayItem[]> = { now: [], waiting: [], watch: [] };

  for (const t of tickets) {
    if (isDone(t.status) || t.legacy || t.tags?.includes("info-only")) continue;
    const own = t.assigneeId === o.me || Boolean(t.assigneeIds?.includes(o.me));
    if (o.scope === "mine" && !own && !(o.canAssign && !t.assigneeId)) continue;

    const overseeing = isOverseer(t, o.me);
    const working = own && !overseeing;
    const plan = latePlan(t);
    const update = updateState(t, o.ownerName, o.hours, now);
    const step = nextStepFor(t, t.assigneeId ? o.ownerName(t.assigneeId) : null, now);
    const paused = t.slaStatus === "paused";
    const due = !paused && t.slaResolutionTarget ? +new Date(t.slaResolutionTarget) - +now : null;
    const overdue = !paused && (t.slaStatus === "breached" || (due !== null && due < 0));

    // First matching reason wins; `tier` orders the reasons within "do now".
    let group: TodayGroup = "watch";
    let reason = due !== null ? `On track, due in ${spanLabel(due)}` : "On track";
    let tier = 9;
    const put = (g: TodayGroup, r: string, n: number) => { group = g; reason = r; tier = n; };

    const owner = (t.assigneeId && o.ownerName(t.assigneeId)) || "the owner";
    const by = due !== null && due < 0 ? ` by ${spanLabel(-due)}` : "";
    // Overseeing is a different job: get a plan out of the owner, then clear the way.
    if (overseeing && overdue && plan && !dayPassed(plan.date, now)) put("waiting", `You're overseeing. ${owner} says it will be done ${followUpLabel(plan.date, now)}: ${plan.blocking}`, 0);
    else if (overseeing && overdue) put("now", plan ? `You're overseeing. ${owner}'s date has passed` : `You're overseeing. ${owner} hasn't given a new date yet`, t.priority === "P0" ? 0 : 2);
    else if (t.priority === "P0") put("now", overdue ? `Critical, and overdue${due !== null && due < 0 ? ` by ${spanLabel(-due)}` : ""}` : "Critical and still open", 0);
    else if (!t.assigneeId) put("now", "Nobody owns this yet", 1);
    else if (step.followUp === "late") put("now", `Follow-up was due ${followUpLabel(step.followUpAt!, now)}`, 2);
    else if (step.followUp === "today") put("now", "Follow-up is due today", 2);
    // Overdue, but with a date to wait for: chasing again before then helps nobody.
    else if (step.external && step.followUp === "later") put("waiting", `${step.waiting}. Check back ${followUpLabel(step.followUpAt!, now)}${overdue ? " (overdue)" : ""}`, overdue ? 0 : 1);
    else if (overdue && working) put("now", plan ? `Overdue${by}. You said it will be done ${followUpLabel(plan.date, now)}` : `Overdue${by}. Say what's holding it up and give a new date`, 3);
    else if (overdue) put("now", `Overdue${by}`, 3);
    else if (t.status === "escalated") put("now", "Escalated", 3);
    else if (due !== null && due < 24 * HOUR) put("now", `Due in ${spanLabel(due)}`, 4);
    else if (working && update?.late) put("now", update.last ? `Your update is due, last one ${spanLabel(+now - +update.last)} ago` : "Your first update is due", 4);
    else if (working && t.requiresAcknowledgment) put("now", "Waiting for you to accept it", 5);
    else if (working && t.status === "open" && !t.firstResponseAt && t.slaResponseTarget && +new Date(t.slaResponseTarget) < +now && !paused) put("now", "First reply is late", 5);
    else if (step.external) put("waiting", step.waiting, 2);
    else if (paused) put("waiting", "Clock is paused", 3);
    else if (t.status === "open") put("watch", due !== null ? `Not started, due in ${spanLabel(due)}` : "Not started", 0);
    else if (step.source === "rules" && step.waiting.startsWith("No update")) put("watch", step.waiting, 0);

    const action: TodayAction = !t.assigneeId
      ? { kind: "assign", label: "Assign" }
      : overseeing
        ? { kind: "update", label: "Open" }
      : working && t.requiresAcknowledgment
        ? { kind: "accept", label: "Accept" }
        : working && t.status === "open"
          ? { kind: "start", label: "Start" }
          : { kind: "update", label: "Update" };

    const rank = tier * 1e6 + (PRIORITY[t.priority] ?? 9) * 1e5 + Math.max(-9e4, Math.min(9e4, (due ?? 9e4 * HOUR) / HOUR));
    out[group].push({ ticket: t, group, reason, action, step, rank });
  }
  for (const g of Object.values(out)) g.sort((a, b) => a.rank - b.rank || +new Date(a.ticket.createdAt) - +new Date(b.ticket.createdAt));
  return out;
}
