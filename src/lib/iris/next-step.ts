/**
 * The one line that says where a ticket stands: who it is waiting on, since when, and what
 * happens next. Written by AI or by a person when someone posts an update; otherwise worked
 * out from the ticket itself, so every ticket always has one. Pure.
 */
import type { Ticket } from "./sample-tickets";
import { followUpLabel, validFollowUp } from "./follow-up";
import { istDate } from "./when";

export const WAITING_ON = ["owner", "vendor", "member", "approval", "team", "nobody"] as const;
export type WaitingOn = (typeof WAITING_ON)[number];
/** Waiting on someone outside the owner's hands. */
export const EXTERNAL = new Set<WaitingOn>(["vendor", "member", "approval", "team"]);

/** Stored in collected_info._next. */
export type StoredNextStep = {
  waitingOn: WaitingOn;
  /** Named party when known ("Voltas technician"). */
  who: string | null;
  /** When the wait began (ISO). */
  since: string;
  next: string;
  /** yyyy-mm-dd, studio time. */
  followUpAt: string | null;
  by: "ai" | "person";
  at: string;
  /** Ticket status when written; a different status makes the line out of date. */
  status: string;
};

export type NextStep = {
  waiting: string;
  next: string;
  tone: "act" | "wait" | "done" | "info";
  external: boolean;
  followUpAt: string | null;
  followUp: "none" | "later" | "today" | "late";
  source: "ai" | "person" | "rules";
};

type TicketLike = Pick<
  Ticket,
  "status" | "tags" | "createdAt" | "updatedAt" | "activities" | "comments" | "assigneeId" | "escalationLevel" | "requiresAcknowledgment" | "collectedInfo" | "resolvedAt"
>;

const DAY = 86_400_000;
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
export const isDone = (status: string) => status === "resolved" || status === "closed";

/** Checks what a client or the AI sent before it is stored. Null when there is no usable next step. */
export function cleanNextStep(raw: unknown, ctx: { by: "ai" | "person"; status: string; now?: Date; previous?: StoredNextStep | null }): StoredNextStep | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const now = ctx.now ?? new Date();
  const next = clip(r.next, 160);
  const waitingOn = WAITING_ON.includes(r.waitingOn as WaitingOn) ? (r.waitingOn as WaitingOn) : null;
  if (!next || !waitingOn) return null;
  const who = clip(r.who, 60) || null;
  const prev = ctx.previous;
  // Still waiting on the same party: the wait did not start over.
  const sameWait = prev && prev.waitingOn === waitingOn && (!who || !prev.who || prev.who.toLowerCase() === who.toLowerCase());
  return {
    waitingOn,
    who: who ?? (sameWait ? prev.who : null),
    since: sameWait ? prev.since : now.toISOString(),
    next,
    followUpAt: validFollowUp(r.followUpAt, now),
    by: ctx.by,
    at: now.toISOString(),
    status: ctx.status,
  };
}

/** The stored line, or null when the ticket has none or it is malformed. */
export function storedNextStep(info: Record<string, unknown> | null | undefined): StoredNextStep | null {
  const n = info?._next as Partial<StoredNextStep> | undefined;
  if (!n || typeof n.next !== "string" || !n.next || !WAITING_ON.includes(n.waitingOn as WaitingOn) || typeof n.at !== "string") return null;
  return {
    waitingOn: n.waitingOn as WaitingOn,
    who: typeof n.who === "string" ? n.who : null,
    since: typeof n.since === "string" ? n.since : n.at,
    next: n.next,
    followUpAt: typeof n.followUpAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(n.followUpAt) ? n.followUpAt : null,
    by: n.by === "person" ? "person" : "ai",
    at: n.at,
    status: typeof n.status === "string" ? n.status : "",
  };
}

/** Out of date once the status moved on or someone commented after it was written. */
export function isStale(n: StoredNextStep, t: Pick<Ticket, "status" | "comments">): boolean {
  // An automatic escalation raises the alarm; it does not change who we are waiting on.
  if (n.status !== t.status && t.status !== "escalated") return true;
  const at = +new Date(n.at);
  return t.comments.some((c) => +new Date(c.timestamp) > at + 2000);
}

/** "today", "yesterday", "Tue" within a week, else "12 Dec". */
export function sinceLabel(iso: string | Date, now: Date = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((+new Date(`${istDate(now)}T00:00:00Z`) - +new Date(`${istDate(d)}T00:00:00Z`)) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return d.toLocaleDateString("en-IN", days < 7 ? { weekday: "short", timeZone: "Asia/Kolkata" } : { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

const PARTY: Record<WaitingOn, string> = { owner: "the owner", vendor: "the vendor", member: "the member", approval: "an approval", team: "another team", nobody: "nobody" };

/** When the ticket entered its current status. */
function statusSince(t: TicketLike): string {
  const hit = [...t.activities].reverse().find((a) => a.type === "status_changed" && a.description.toLowerCase().endsWith(`to ${t.status}`));
  return hit?.timestamp ?? t.createdAt;
}

export function lastTouched(t: Pick<Ticket, "activities" | "comments" | "createdAt">): string {
  const times = [t.createdAt, ...t.activities.map((a) => a.timestamp), ...t.comments.map((c) => c.timestamp)];
  return times.reduce((a, b) => (+new Date(b) > +new Date(a) ? b : a));
}

export function nextStepFor(t: TicketLike, ownerName: string | null, now: Date = new Date()): NextStep {
  const base = { external: false, followUpAt: null, followUp: "none" as const, source: "rules" as const };
  if (t.tags?.includes("info-only")) return { ...base, waiting: "For information only", next: "Nothing to do. Read it and take note.", tone: "info" };
  if (isDone(t.status)) {
    return { ...base, waiting: `Resolved ${sinceLabel(t.resolvedAt ?? t.updatedAt, now)}`, next: "Nothing left to do. Reopen it if the issue comes back.", tone: "done" };
  }

  const stored = storedNextStep(t.collectedInfo);
  const today = istDate(now);
  // A promised date still counts after newer comments; only finishing the ticket clears it.
  const followUpAt = stored?.followUpAt ?? null;
  const followUp = !followUpAt ? "none" : followUpAt > today ? "later" : followUpAt === today ? "today" : "late";
  const owner = ownerName ?? "the owner";
  const Owner = ownerName ?? "The owner";

  if (stored && !isStale(stored, t)) {
    const external = EXTERNAL.has(stored.waitingOn);
    const party = stored.who ?? (stored.waitingOn === "owner" ? owner : PARTY[stored.waitingOn]);
    return {
      waiting: stored.waitingOn === "nobody" ? "Not waiting on anyone" : `Waiting on ${party} since ${sinceLabel(stored.since, now)}`,
      next: stored.next,
      tone: external && followUp !== "today" && followUp !== "late" ? "wait" : "act",
      external,
      followUpAt,
      followUp,
      source: stored.by,
    };
  }

  const rules = { ...base, followUpAt, followUp } as const;
  if (!t.assigneeId) return { ...rules, waiting: "Nobody owns this yet", next: "Assign an owner.", tone: "act" };
  if (t.requiresAcknowledgment) return { ...rules, waiting: `Waiting on ${owner} to accept it`, next: `${Owner} accepts the ticket.`, tone: "act" };
  if (t.status === "awaiting_response") {
    return {
      ...rules,
      waiting: `Waiting on a reply since ${sinceLabel(statusSince(t), now)}`,
      next: followUpAt ? `Check back ${followUpLabel(followUpAt, now)}.` : "Chase the reply, then note what they said.",
      tone: followUp === "today" || followUp === "late" ? "act" : "wait",
      external: true,
    };
  }
  if (t.status === "escalated") return { ...rules, waiting: `Escalated${t.escalationLevel ? ` to level ${t.escalationLevel}` : ""}`, next: `${Owner} posts what is being done and by when.`, tone: "act" };
  if (t.status === "open") return { ...rules, waiting: `Not started since ${sinceLabel(t.createdAt, now)}`, next: `${Owner} starts work and posts a first update.`, tone: "act" };
  const touched = lastTouched(t);
  const quiet = +now - +new Date(touched) > 3 * DAY;
  return {
    ...rules,
    waiting: quiet ? `No update since ${sinceLabel(touched, now)}` : `${Owner} is working on it`,
    next: quiet ? `${Owner} posts where this stands.` : "Post an update, or mark it resolved when done.",
    tone: "act",
  };
}
