/**
 * One line per owner: how often they finish on time, whether they keep people updated, and
 * what is still late. Counts on whoever owned the ticket when it went late, so handing it
 * up or being taken over doesn't clear anyone's record. Pure.
 */
import type { Ticket } from "./sample-tickets";
import { accountableOwner, isPastDue, isTracked, ownerSince, ownerUpdates, safety, updateDueAfter } from "./accountability";
import type { BusinessHoursMap } from "./sla-calculator";

const DAY = 86_400_000;
/** Updates weren't expected before this, so silence before it isn't counted against anyone. */
export const UPDATES_COUNT_FROM = new Date("2026-12-28T00:00:00+05:30");
export type ScoreRow = {
  id: string;
  name: string;
  finished: number;
  onTime: number;
  /** Updates given when due, and the times one was missed. */
  updatesKept: number;
  updatesMissed: number;
  open: number;
  late: number;
  oldestOpenDays: number | null;
};

export const share = (n: number, of: number): number | null => (of ? Math.round((n / of) * 100) : null);
export const onTimePct = (r: ScoreRow) => share(r.onTime, r.finished);
export const updatesPct = (r: ScoreRow) => share(r.updatesKept, r.updatesKept + r.updatesMissed);

export function buildScoreboard(
  tickets: readonly Ticket[],
  o: { nameOf: (id: string) => string | null | undefined; hours?: BusinessHoursMap | null; days?: number; now?: Date },
): ScoreRow[] {
  const now = o.now ?? new Date();
  const from = new Date(+now - (o.days ?? 7) * DAY);
  const updatesFrom = from > UPDATES_COUNT_FROM ? from : UPDATES_COUNT_FROM;
  const rows = new Map<string, ScoreRow>();

  for (const t of tickets) {
    if (!isTracked(t)) continue;
    const done = t.status === "resolved" || t.status === "closed";
    const end = done ? new Date(t.resolvedAt ?? t.updatedAt) : now;
    if (done && end < from) continue;
    const id = accountableOwner(t);
    const name = id && o.nameOf(id);
    if (!id || !name) continue;
    const r = rows.get(id) ?? { id, name, finished: 0, onTime: 0, updatesKept: 0, updatesMissed: 0, open: 0, late: 0, oldestOpenDays: null };
    rows.set(id, r);

    if (done) {
      r.finished++;
      if (t.slaResolutionTarget && +end <= +new Date(t.slaResolutionTarget)) r.onTime++;
    } else {
      r.open++;
      if (isPastDue(t, now)) r.late++;
      r.oldestOpenDays = Math.max(r.oldestOpenDays ?? 0, Math.floor((+now - +new Date(t.createdAt)) / DAY));
    }
    if (t.slaStatus === "paused") continue;

    // Walk the updates in order; each gap longer than the rule allows counts once per missed turn.
    const start = ownerSince(t);
    const safe = Boolean(safety(t)?.done);
    let at = start;
    for (const next of [...ownerUpdates({ ...t, assigneeId: id }, o.nameOf).filter((d) => d > start && d <= end), null]) {
      const until = next ?? end;
      let due = updateDueAfter(at, { priority: t.priority, safe, hours: o.hours });
      if (next && until <= due && until >= updatesFrom) r.updatesKept++;
      for (let guard = 0; due < until && guard < 400; guard++) {
        if (due >= updatesFrom) r.updatesMissed++;
        due = updateDueAfter(due, { priority: t.priority, safe, hours: o.hours });
      }
      if (next) at = next;
    }
  }

  const score = (r: ScoreRow) => {
    const parts = [onTimePct(r), updatesPct(r)].filter((x): x is number => x !== null);
    return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : -1;
  };
  return [...rows.values()].sort((a, b) => score(b) - score(a) || a.late - b.late || b.finished - a.finished || a.name.localeCompare(b.name));
}

/** Who to thank first: finished something, all of it on time, and never went quiet. */
export function bestThisWeek(rows: readonly ScoreRow[]): ScoreRow[] {
  return rows.filter((r) => r.finished > 0 && r.onTime === r.finished && r.updatesMissed === 0 && r.late === 0).slice(0, 3);
}
