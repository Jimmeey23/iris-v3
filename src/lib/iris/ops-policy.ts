/**
 * Pure policy for the background machinery, ported from iris-ai-v2.
 *
 * Everything here is a plain function or constant with no database, no network
 * and no `server-only` import, so unit tests can import this file directly and
 * the server modules (outbox, sweeps, rate-limit) stay thin executors.
 */

import { addSlaBusinessDays, type BusinessHoursMap } from "./sla-calculator";

// -----------------------------------------------------------------------------------------
// Outbox
// -----------------------------------------------------------------------------------------

/** Give up after this many attempts; the row is parked as 'failed' for a human. */
export const OUTBOX_MAX_ATTEMPTS = 6;
/** First retry after 2 minutes, then doubling: 2, 4, 8, 16, 32 minutes, capped at 6 h. */
export const OUTBOX_BASE_DELAY_MS = 2 * 60_000;
export const OUTBOX_MAX_DELAY_MS = 6 * 3_600_000;
/** A row left in 'sending' longer than this was lost to a crash/timeout; its lease is released. */
export const OUTBOX_STUCK_MS = 10 * 60_000;

/** Backoff before attempt number `attempts` (1-based), in milliseconds. Pure. */
export function outboxBackoffMs(attempts: number): number {
  return Math.min(OUTBOX_MAX_DELAY_MS, OUTBOX_BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1));
}

/** Whether a delivery that just failed on attempt `attempts` is parked as failed. Pure. */
export function outboxGivesUp(attempts: number): boolean {
  return attempts >= OUTBOX_MAX_ATTEMPTS;
}

/** When a row stuck in 'sending' since `updatedAt` counts as abandoned by a dead worker. Pure. */
export function outboxIsStuck(updatedAt: Date | string, now: Date): boolean {
  return now.getTime() - new Date(updatedAt).getTime() > OUTBOX_STUCK_MS;
}

// -----------------------------------------------------------------------------------------
// Sweeps
// -----------------------------------------------------------------------------------------

/**
 * How often each background job may run, in seconds. Request-driven sweeps ride on
 * ordinary traffic (every open tab polls tickets/notifications), and the daily cron
 * is the backstop for a day when nobody signs in.
 */
export const SWEEP_WINDOWS = {
  /** The outbox holds mail that is already late by definition. */
  outbox: 120,
  /** SLA transitions and escalation: a 5-minute resolution is finer than the targets are. */
  sla: 300,
  /** Bike/mic recurrence checks fall due by the day; every 15 minutes is plenty. */
  recurrence: 900,
  /** Weekly digest: checked every 15 minutes; it only sends on Monday from 09:00 IST, once per person. */
  digest: 900,
  /** Open tickets without AI close-out questions (created by the database, AI was down...). */
  enrich: 600,
} as const;

export type SweepJob = keyof typeof SWEEP_WINDOWS;

/** app_settings key that holds a job's claim (`{ at: ISO }`), matching v2's `sweep:*` rows. */
export function sweepClaimKey(job: SweepJob): string {
  return `sweep:${job}`;
}

/**
 * Whether a claim row recorded at `lastRunAt` may be re-taken at `now` for `job`. Pure -
 * the database does the same comparison inside the upsert; this mirrors it for tests.
 */
export function sweepDue(lastRunAt: string | null, job: SweepJob, now: Date): boolean {
  if (!lastRunAt) return true;
  return now.getTime() - new Date(lastRunAt).getTime() > SWEEP_WINDOWS[job] * 1000;
}

/** Local in-process gate for polled routes (v2: one DB attempt per minute per instance). */
export const SWEEP_LOCAL_GATE_MS = 60_000;

// -----------------------------------------------------------------------------------------
// SLA + escalation
// -----------------------------------------------------------------------------------------

/** A ticket enters 'at_risk' once this fraction of its resolution window has elapsed. */
export const SLA_AT_RISK_FRACTION = 0.75;

export type SlaTicket = {
  slaStatus: string | null;
  slaResolutionTarget: Date | string | null;
  createdAt: Date | string;
  status: string;
};

/** Whether the SLA sweep would mark this ticket at risk. Pure; SQL applies the same rule. */
export function isSlaAtRisk(t: SlaTicket, now: Date): boolean {
  if (t.status === "resolved" || t.status === "closed") return false;
  if (t.slaStatus !== "on_track") return false;
  if (!t.slaResolutionTarget) return false;
  const target = new Date(t.slaResolutionTarget).getTime();
  const start = new Date(t.createdAt).getTime();
  if (target <= now.getTime()) return false;
  return now.getTime() >= start + (target - start) * SLA_AT_RISK_FRACTION;
}

export type EscalationTicket = {
  status: string;
  slaStatus: string | null;
  slaResolutionTarget: Date | string | null;
  escalationLevel: number;
  /** When the previous automatic/manual escalation happened, if any. */
  lastEscalatedAt?: Date | string | null;
  /** P0 climbs on the clock, day and night; everything else in open studio days. */
  priority?: string;
  /** The owner gave a new date: nothing climbs before then. */
  holdUntil?: Date | string | null;
};

/** Open studio days past the deadline at which each level is brought in. */
export const ESCALATION_STEP_DAYS = [1, 3, 5];

/** No escalation level may follow the previous one (or the breach) in under this many hours. */
export const MIN_ESCALATION_GAP_HOURS = 6;

/** The configured gap, never below MIN_ESCALATION_GAP_HOURS. */
export function escalationGapHours(configured: number | null | undefined): number {
  const n = Number(configured);
  return Math.max(MIN_ESCALATION_GAP_HOURS, Number.isFinite(n) ? n : 0);
}

export type EscalationSettings = {
  /** Hours past the target after which a breached ticket escalates. */
  afterBreachHours: number;
  /** Escalation stops at this level. */
  maxLevel: number;
  /** Studio hours, for counting open days. */
  hours?: BusinessHoursMap | null;
};

/**
 * Whether a breached ticket is due for escalation at `now`, and to which level. Pure.
 *
 * Ported from v2's applyEscalations: only unresolved breached tickets, only once per
 * level, only while the level cap allows. Level 1 fires `gap` hours past the target; every
 * later level also waits `gap` hours after the previous escalation, so a ticket found long
 * after its breach climbs one level per gap instead of all at once. `gap` is never below
 * MIN_ESCALATION_GAP_HOURS. That is for P0; other priorities use ESCALATION_STEP_DAYS.
 * The manager resolution (reporting manager → department head → admin) happens in SQL;
 * this decides *whether* to escalate.
 */
export function escalationDecision(
  t: EscalationTicket,
  s: EscalationSettings,
  now: Date,
): { escalate: true; nextLevel: number } | { escalate: false; reason: string } {
  if (t.status === "resolved" || t.status === "closed") return { escalate: false, reason: "resolved" };
  if (t.slaStatus !== "breached") return { escalate: false, reason: "not-breached" };
  if (!t.slaResolutionTarget) return { escalate: false, reason: "no-target" };
  const nextLevel = t.escalationLevel + 1;
  if (nextLevel > s.maxLevel) return { escalate: false, reason: "max-level" };
  const due = nextEscalationDue(t, s);
  if (!due || now.getTime() < due.getTime()) return { escalate: false, reason: "not-due" };
  return { escalate: true, nextLevel };
}

/** When the next level becomes due (ignores status / cap checks). */
export function nextEscalationDue(t: EscalationTicket, s: EscalationSettings): Date | null {
  if (!t.slaResolutionTarget) return null;
  const held = t.holdUntil ? new Date(t.holdUntil).getTime() : 0;
  if (t.priority && t.priority !== "P0") {
    const step = (n: number) => ESCALATION_STEP_DAYS[n] ?? ESCALATION_STEP_DAYS.at(-1)! + 2 * (n - ESCALATION_STEP_DAYS.length + 1);
    const due = addSlaBusinessDays(new Date(t.slaResolutionTarget), step(t.escalationLevel), s.hours).getTime();
    // A ticket found long after its deadline still climbs one step at a time.
    const gap = step(t.escalationLevel) - (t.escalationLevel ? step(t.escalationLevel - 1) : 0);
    const afterLast = t.lastEscalatedAt ? addSlaBusinessDays(new Date(t.lastEscalatedAt), gap, s.hours).getTime() : 0;
    return new Date(Math.max(due, afterLast, held));
  }
  const gapMs = escalationGapHours(s.afterBreachHours) * 3_600_000;
  const fromTarget = new Date(t.slaResolutionTarget).getTime() + gapMs * (t.escalationLevel + 1);
  const fromLast = t.lastEscalatedAt ? new Date(t.lastEscalatedAt).getTime() + gapMs : 0;
  return new Date(Math.max(fromTarget, fromLast));
}

/** Human-readable reason stored on the escalation_log row and the ticket activity. */
export function escalationReason(level: number, afterHours: number, priority?: string): string {
  if (priority && priority !== "P0") {
    const d = ESCALATION_STEP_DAYS[level - 1] ?? ESCALATION_STEP_DAYS.at(-1)!;
    return `Still open ${d} working day${d === 1 ? "" : "s"} after its deadline (level ${level}).`;
  }
  return `Critical, and still open ${afterHours * level} hours after its deadline (level ${level}).`;
}

// -----------------------------------------------------------------------------------------
// Rate limiting
// -----------------------------------------------------------------------------------------

export type Limit = { max: number; windowSeconds: number };

/**
 * Fixed-window limits per bucket, ported from v2's LIMITS and adapted to v3's routes.
 * Every bucket that can spend money (AI), send mail, or be abused anonymously has one.
 */
export const RATE_LIMITS = {
  /** AI assistant conversation turns. */
  "ai-chat": { max: 30, windowSeconds: 60 },
  feedback: { max: 10, windowSeconds: 600 },
  /** Intake classification (may fall through to one AI call). */
  "intake-classify": { max: 20, windowSeconds: 60 },
  /** The owner and deadline shown while a report is being filled in: a few database reads, no AI. */
  "intake-preview": { max: 60, windowSeconds: 60 },
  /** Filing a ticket. A person raising several in a row is normal; a script is not. */
  "ticket-create": { max: 20, windowSeconds: 60 },
  /** Comments and status updates - each can fan out to email. */
  "ticket-write": { max: 60, windowSeconds: 60 },
  /** Password sign-in, keyed by IP and email; stops credential stuffing early. */
  login: { max: 10, windowSeconds: 300 },
  /** "Forgot password" requests, keyed by IP and email; each one sends an email. */
  "password-reset": { max: 5, windowSeconds: 900 },
  /** Test / preview emails from the notification settings. */
  "email-test": { max: 10, windowSeconds: 600 },
} as const satisfies Record<string, Limit>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

/** Counter key. Identity is a user id, or `ip|email` for anonymous buckets. Pure. */
export function rateLimitKey(bucket: RateLimitBucket, identity: string): string {
  return `${bucket}:${identity}`;
}

/**
 * Fixed-window arithmetic, shared by the SQL upsert and the tests.
 * `windowStart` null means "no row yet". Returns the new count for this window, and how
 * many seconds until the window resets (for the 429 body). Pure.
 */
export function rateWindow(
  windowStart: Date | string | null,
  windowSeconds: number,
  previousCount: number,
  now: Date,
): { count: number; windowStart: Date; resetsInSec: number } {
  const expired = windowStart === null || now.getTime() - new Date(windowStart).getTime() > windowSeconds * 1000;
  const start = expired ? now : new Date(windowStart);
  const count = expired ? 1 : previousCount + 1;
  const resetsInSec = Math.max(1, Math.ceil((start.getTime() + windowSeconds * 1000 - now.getTime()) / 1000));
  return { count, windowStart: start, resetsInSec };
}

// -----------------------------------------------------------------------------------------
// Ticket idempotency
// -----------------------------------------------------------------------------------------

/**
 * Normalise a client-supplied Idempotency-Key: trimmed printable ASCII, 16-128 chars.
 * Returns null when absent/invalid, so an invalid key is ignored rather than blocking
 * the request. Pure.
 */
export function normalizeIdempotencyKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim();
  if (key.length < 16 || key.length > 128) return null;
  if (!/^[\x21-\x7E]+$/.test(key)) return null; // printable, no spaces
  return key;
}

/** Cache/audit header value echoing which key replayed. Pure. */
export function idempotentReplayHeader(key: string): Record<string, string> {
  return { "Idempotency-Replayed": "true", "Idempotency-Key": key };
}
