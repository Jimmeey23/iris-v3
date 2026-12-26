/**
 * "4th AC complaint in Studio 2 this month: fix the root cause?"
 *
 * Groups recent tickets that are about the same physical thing in the same place. Narrower
 * than the category-level recurrence badge on purpose: an alert has to name something a
 * person can go and fix. Trainer feedback never forms a pattern: it is
 * private to admins, and a root-cause ticket quoting it would not be. Pure.
 */
import type { Ticket } from "./sample-tickets";
import { areaOf, subjectOf } from "./ticket-subject";
import { isDone } from "./next-step";

export type IssuePattern = {
  key: string;
  subject: string;
  studioCode: string;
  area: string | null;
  tickets: Ticket[];
  openCount: number;
  headline: string;
};

export const PATTERN_DAYS = 30;
export const PATTERN_MIN = 3;
/** Marks the ticket raised to fix a pattern for good. */
export const ROOT_CAUSE_TAG = "root-cause";

export const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};

export function findPatterns(tickets: readonly Ticket[], studioName: (code: string) => string, now: Date = new Date()): IssuePattern[] {
  const recent = tickets.filter(
    (t) =>
      t.studioCode && !t.legacy && t.category !== "Trainer Feedback" && !t.tags?.includes("info-only") &&
      !t.title.startsWith("[Recurrence check") && +now - +new Date(t.createdAt) <= PATTERN_DAYS * 86_400_000,
  );
  const rooted = new Set(tickets.filter((t) => t.tags?.includes(ROOT_CAUSE_TAG) && !isDone(t.status)).map((t) => String(t.collectedInfo?.patternKey ?? "")));
  const groups = new Map<string, Ticket[]>();
  const add = (k: string, t: Ticket) => groups.set(k, [...(groups.get(k) ?? []), t]);

  for (const t of recent) {
    if (t.tags?.includes(ROOT_CAUSE_TAG)) continue;
    const s = subjectOf(t.title, (t.description ?? "").slice(0, 600));
    if (!s) continue;
    // A numbered bike or mic is one item wherever it stands; anything else is per room.
    add([t.studioCode, s.label, s.number ? "" : areaOf(t) ?? ""].join("|"), t);
  }

  const out: IssuePattern[] = [];
  for (const [key, list] of groups) {
    if (list.length < PATTERN_MIN || rooted.has(key)) continue;
    const [studioCode, subject, area] = key.split("|");
    const sorted = [...list].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    const place = [area || null, studioName(studioCode).split(",")[0]].filter(Boolean).join(", ");
    out.push({
      key, subject, studioCode, area: area || null, tickets: sorted,
      openCount: sorted.filter((t) => !isDone(t.status)).length,
      headline: `${ordinal(list.length)} ${subject} issue at ${place} in ${PATTERN_DAYS} days`,
    });
  }
  return out.sort((a, b) => b.tickets.length - a.tickets.length || b.openCount - a.openCount);
}

/** Starting text for the root-cause ticket; the AI may improve the cause and plan. */
export function rootCauseDraft(p: IssuePattern, studioName: (code: string) => string) {
  const place = [p.area, studioName(p.studioCode).split(",")[0]].filter(Boolean).join(", ");
  return {
    title: `Fix the root cause: ${p.subject} at ${place}`.slice(0, 200),
    description: [
      `${p.subject} has been reported ${p.tickets.length} times at ${place} in the last ${PATTERN_DAYS} days. Fixing each report on its own has not stopped it.`,
      "",
      "Reports so far:",
      ...p.tickets.slice(0, 10).map((t) => `- ${t.ticketId}: ${t.title}`),
    ].join("\n"),
  };
}
