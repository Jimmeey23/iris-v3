/**
 * Who answers for a ticket, and how often they must say where it stands.
 *
 * The owner stays the owner until it is closed. Escalating brings in overseers (the
 * manager, then the department head, then an admin) who unblock, approve more time or
 * formally take over; it never moves the ticket off the owner's name.
 *
 * Kept in collected_info: `_overseers`, `_late_plan`, `_made_safe`, `_late_owner`.
 * Pure: no I/O, shared by the sweeps, the ticket page, Today and the scoreboard.
 */
import type { Ticket } from "./sample-tickets";
import { addSlaBusinessDays, isOpenAt, type BusinessHoursMap } from "./sla-calculator";

const HOUR = 3_600_000;
type Info = Record<string, unknown> | null | undefined;

// ── Overseers ────────────────────────────────────────────────────────────────

export type Overseer = { id: string; level: number };
type Held = Pick<Ticket, "assigneeId" | "assigneeIds" | "escalationLevel" | "collectedInfo">;

/** Everyone recorded as overseeing, whatever the level is now. */
export function storedOverseers(info: Info): Overseer[] {
  const raw = info?._overseers;
  if (!Array.isArray(raw)) return [];
  return raw.filter((o): o is Overseer => Boolean(o) && typeof o.id === "string" && Number.isInteger(o.level));
}

/** Who oversees it now: brought in at or below the current level, and not the owner. */
export function overseersOf(t: Held): Overseer[] {
  return storedOverseers(t.collectedInfo).filter((o) => o.level <= (t.escalationLevel ?? 0) && o.id !== t.assigneeId);
}

/** The people who have to do the work: lead first, overseers left out. */
export function ownersOf(t: Held): string[] {
  const watching = new Set(overseersOf(t).map((o) => o.id));
  const all = [...(t.assigneeId ? [t.assigneeId] : []), ...(t.assigneeIds ?? [])];
  return [...new Set(all)].filter((id) => !watching.has(id));
}

export const isOverseer = (t: Held, id: string) => overseersOf(t).some((o) => o.id === id);

/** Whose record the ticket counts on: the owner when it went late, even if someone took over after. */
export function accountableOwner(t: Held & Pick<Ticket, "slaResolutionTarget">): string | null {
  const late = t.collectedInfo?._late_owner as { id?: string; target?: string } | undefined;
  if (late?.id && t.slaResolutionTarget && +new Date(late.target ?? 0) === +new Date(t.slaResolutionTarget)) return late.id;
  const before = t.collectedInfo?._escalation_owners as Record<string, string> | undefined;
  return ((t.escalationLevel ?? 0) > 0 && before?.["1"]) || t.assigneeId || null;
}

// ── Making it safe (P0) ──────────────────────────────────────────────────────

/** A P0 has to be made safe in this many hours; the full fix has its own deadline. */
export const SAFE_WITHIN_HOURS = 8;
export type MadeSafe = { at: string; by: string; note: string };

/** Null when it isn't a P0. The clock restarts when a ticket is reopened. */
export function safety(t: Pick<Ticket, "priority" | "createdAt" | "activities" | "collectedInfo">): { dueAt: Date; done: MadeSafe | null } | null {
  if (t.priority !== "P0") return null;
  const start = clockStart(t);
  const s = t.collectedInfo?._made_safe as MadeSafe | undefined;
  return { dueAt: new Date(+start + SAFE_WITHIN_HOURS * HOUR), done: s?.at && +new Date(s.at) >= +start ? s : null };
}

// ── Updates ──────────────────────────────────────────────────────────────────

/** Open studio days between updates. P0 runs on the clock until it is safe, then daily. */
export const UPDATE_EVERY_DAYS: Record<string, number> = { P0: 1, P1: 1, P2: 2, P3: 3 };
export const P0_UPDATE_HOURS = 4;
/** A promised date moves the next update out, but never further than this. */
const LONGEST_SILENCE_DAYS = 7;

export function updateRule(priority: string): string {
  const n = UPDATE_EVERY_DAYS[priority] ?? 2;
  return priority === "P0" ? `every ${P0_UPDATE_HOURS} hours until it's safe` : n === 1 ? "every working day" : `every ${n} working days`;
}

type Timeline = Pick<Ticket, "createdAt" | "activities">;
const latest = (times: string[]) => new Date(Math.max(...times.map((x) => +new Date(x))));

/** When the current clock began: filed, or last reopened. */
function clockStart(t: Timeline): Date {
  return latest([t.createdAt, ...t.activities.filter((a) => a.type === "reopened").map((a) => a.timestamp)]);
}

/** When the current owner became answerable. Adding a co-owner or an overseer doesn't count. */
export function ownerSince(t: Timeline): Date {
  const handed = t.activities.filter((a) => /^(re)?assigned (from|to) /i.test(a.description) && (a.type === "assigned" || a.type === "reassigned"));
  return latest([clockStart(t).toISOString(), ...handed.map((a) => a.timestamp)]);
}

type Tracked = Held & Timeline & Pick<Ticket, "priority" | "status" | "slaStatus" | "tags" | "legacy" | "comments" | "resolvedAt" | "slaResolutionTarget">;

/** Tickets with somebody answering for them. Assessments, imports and re-checks aren't. */
export function isTracked(t: Pick<Ticket, "tags" | "legacy">): boolean {
  return !t.legacy && !t.tags?.includes("info-only") && !t.tags?.includes("recurrence-check");
}
const finished = (status: string) => status === "resolved" || status === "closed";

/** Comments by the owner or a co-owner. A manager's comment doesn't answer for the owner. */
export function ownerUpdates(t: Held & Pick<Ticket, "comments">, nameOf: (id: string) => string | null | undefined): Date[] {
  const names = new Set(ownersOf(t).map(nameOf).filter(Boolean));
  return t.comments.filter((c) => names.has(c.author)).map((c) => new Date(c.timestamp)).sort((a, b) => +a - +b);
}

/** When the next update is due after one at `from`. */
export function updateDueAfter(from: Date, o: { priority: string; safe?: boolean; hours?: BusinessHoursMap | null }): Date {
  if (o.priority === "P0" && !o.safe) return new Date(+from + P0_UPDATE_HOURS * HOUR);
  return addSlaBusinessDays(from, UPDATE_EVERY_DAYS[o.priority] ?? 2, o.hours);
}

export type UpdateState = { last: Date | null; dueAt: Date; late: boolean; from: Date };

/** Null when nobody owes an update: finished, paused, unowned or not tracked. */
export function updateState(t: Tracked, nameOf: (id: string) => string | null | undefined, hours: BusinessHoursMap | null | undefined, now: Date = new Date()): UpdateState | null {
  if (!isTracked(t) || finished(t.status) || t.slaStatus === "paused" || !t.assigneeId) return null;
  const last = ownerUpdates(t, nameOf).at(-1) ?? null;
  const since = ownerSince(t);
  const from = last && last > since ? last : since;
  let dueAt = updateDueAfter(from, { priority: t.priority, safe: Boolean(safety(t)?.done), hours });
  // "Part arrives Friday": nothing new to say before then.
  const next = t.collectedInfo?._next as { followUpAt?: string | null; at?: string } | undefined;
  if (last && next?.followUpAt && t.priority !== "P0") {
    const promised = endOfDay(next.followUpAt);
    const cap = addSlaBusinessDays(from, LONGEST_SILENCE_DAYS, hours);
    if (promised > dueAt) dueAt = promised < cap ? promised : cap;
  }
  return { last, from, dueAt, late: now > dueAt };
}

// ── Late tickets: the owner's explanation ────────────────────────────────────

export type LatePlan = {
  /** What is holding it up, in the owner's words. */
  blocking: string;
  /** yyyy-mm-dd they say it will be done. */
  date: string;
  by: string;
  at: string;
  /** The deadline this answers for; a new deadline needs a new answer. */
  target: string;
  /** Escalation waits until then. Given once per deadline. */
  holdUntil: string | null;
};
/** How long one good answer can hold off the next escalation, in open studio days. */
export const LONGEST_HOLD_DAYS = 3;

export function endOfDay(day: string): Date {
  return new Date(`${day}T21:00:00+05:30`);
}

export function latePlan(t: { collectedInfo?: Info; slaResolutionTarget?: Date | string | null }): LatePlan | null {
  const p = t.collectedInfo?._late_plan as LatePlan | undefined;
  if (!p?.at || !p.date || !t.slaResolutionTarget) return null;
  return +new Date(p.target) === +new Date(t.slaResolutionTarget) ? p : null;
}

export function isPastDue(t: Pick<Ticket, "slaResolutionTarget" | "slaStatus" | "status">, now: Date = new Date()): boolean {
  return !finished(t.status) && t.slaStatus !== "paused" && Boolean(t.slaResolutionTarget) && +new Date(t.slaResolutionTarget!) < +now;
}

/** Records the answer; the first one for a deadline also holds off escalation. P0 is never held. */
export function makeLatePlan(
  i: { blocking: string; date: string; by: string; priority: string; target: Date | string; previous: LatePlan | null; hours?: BusinessHoursMap | null },
  now: Date = new Date(),
): LatePlan {
  const cap = addSlaBusinessDays(now, LONGEST_HOLD_DAYS, i.hours);
  const wanted = endOfDay(i.date);
  const hold = i.priority === "P0" ? null : (i.previous ? i.previous.holdUntil : (wanted < cap ? wanted : cap).toISOString());
  return { blocking: i.blocking, date: i.date, by: i.by, at: now.toISOString(), target: new Date(i.target).toISOString(), holdUntil: hold };
}

// ── Reminders before the deadline ────────────────────────────────────────────

/** The reminder due now, or null. Half-way, then a day before when the window is long enough. */
export function reminderDue(start: Date, target: Date, now: Date): "half" | "day" | null {
  const window = +target - +start;
  if (now >= target || window <= 0) return null;
  if (window > 36 * HOUR && +now >= +target - 24 * HOUR) return "day";
  return +now >= +start + window / 2 ? "half" : null;
}

/** Only a P0 may disturb people outside studio hours. */
export const mayNotify = (priority: string, hours: BusinessHoursMap | null | undefined, now: Date) => priority === "P0" || isOpenAt(now, hours);
