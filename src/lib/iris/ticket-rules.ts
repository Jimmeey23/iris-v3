/**
 * What the words on every screen mean. Menu badges, lists, cards, the heatmap, Radar and the
 * greeting all count with these, so one idea never shows two numbers.
 *
 * Pure: no I/O. Server queries (analytics, reports, digest) follow the same definitions in SQL.
 */
export type RuleTicket = {
  status: string;
  slaStatus?: string | null;
  slaResolutionTarget?: string | Date | null;
  resolvedAt?: string | Date | null;
  updatedAt?: string | Date | null;
  escalationLevel?: number | null;
  tags?: string[] | null;
  legacy?: boolean;
  assigneeId?: string | null;
  assigneeIds?: string[] | null;
  reporterId?: string | null;
};

const DONE = new Set(["resolved", "closed"]);

/** Resolved or closed. */
export const isDone = (t: Pick<RuleTicket, "status">) => DONE.has(t.status);
/** Not yet resolved or closed. */
export const isOpen = (t: Pick<RuleTicket, "status">) => !DONE.has(t.status);
/** Shared for people to read: nothing to resolve, no SLA. */
export const isInfoOnly = (t: Pick<RuleTicket, "tags">) => (t.tags ?? []).includes("info-only");
/** Real work IRIS measures: leaves out information-only tickets and imported history. */
export const isTracked = (t: Pick<RuleTicket, "tags" | "legacy">) => !isInfoOnly(t) && !t.legacy;

/** Open, with a manager or admin overseeing its owner. */
export const isEscalated = (t: RuleTicket) => isOpen(t) && (t.status === "escalated" || (t.escalationLevel ?? 0) > 0);

/** Open and past its resolution target. A paused clock is never past it. */
export function isPastSla(t: RuleTicket, now = Date.now()): boolean {
  if (!isOpen(t) || isInfoOnly(t) || t.slaStatus === "paused") return false;
  if (t.slaStatus === "breached") return true;
  return t.slaResolutionTarget ? new Date(t.slaResolutionTarget).getTime() < now : false;
}
/** Open, not past its target yet, but most of the time has gone. */
export const isAtRisk = (t: RuleTicket, now = Date.now()) =>
  isOpen(t) && !isInfoOnly(t) && t.slaStatus === "at_risk" && !isPastSla(t, now);

/** The Escalations list and its menu badge: escalated, or past SLA. */
export const needsEscalationView = (t: RuleTicket, now = Date.now()) => isEscalated(t) || isPastSla(t, now);

/** Primary or secondary owner. */
export const ownedBy = (t: RuleTicket, employeeId: string) => t.assigneeId === employeeId || !!t.assigneeIds?.includes(employeeId);
export const reportedBy = (t: RuleTicket, employeeId: string) => !!employeeId && t.reporterId === employeeId;

export type SlaView =
  /** Nothing to show: information only, or no target. */
  | { kind: "none" }
  | { kind: "met" }
  | { kind: "late"; lateMs: number }
  | { kind: "paused" }
  | { kind: "running" | "at_risk" | "overdue"; target: Date | null };

/** What an SLA badge says. A finished ticket shows how it ended, never a running clock. */
export function slaView(t: RuleTicket, now = Date.now()): SlaView {
  if (isInfoOnly(t)) return { kind: "none" };
  const target = t.slaResolutionTarget ? new Date(t.slaResolutionTarget) : null;
  if (isDone(t)) {
    // Imported history was closed in bulk, so its dates say nothing about service.
    if (!target || t.legacy) return { kind: "none" };
    const done = t.resolvedAt ?? t.updatedAt;
    if (!done) return { kind: "none" };
    const lateMs = new Date(done).getTime() - target.getTime();
    // A minute of slack, as on the ticket's own SLA bar.
    return lateMs > 60_000 ? { kind: "late", lateMs } : { kind: "met" };
  }
  if (t.slaStatus === "paused") return { kind: "paused" };
  if (isPastSla(t, now)) return { kind: "overdue", target };
  if (!target) return { kind: "none" };
  return { kind: isAtRisk(t, now) ? "at_risk" : "running", target };
}

/** Work I own that needs a move from me: not started yet, escalated, or late or close to it. */
export const waitingOnMe = (t: RuleTicket, employeeId: string, now = Date.now()) =>
  isOpen(t) && ownedBy(t, employeeId) && (t.status === "open" || isEscalated(t) || isPastSla(t, now) || isAtRisk(t, now));

/** Where a piece of feedback stands: shared with its owners, read by someone, or done with. */
export type FeedbackState = "shared" | "read" | "done";
export const feedbackState = (receipts: Array<{ doneAt: string | null }>): FeedbackState =>
  receipts.some((r) => r.doneAt) ? "done" : receipts.length ? "read" : "shared";
