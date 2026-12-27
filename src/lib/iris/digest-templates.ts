// IRIS - Digest & Notification Email Templates

import { renderDigestEmail, type DigestRenderPayload } from "./email-renderer";

export type DigestData = DigestRenderPayload;

export const DIGEST_TEMPLATES: Record<string, { subject: string; bodyHtml: (data: DigestData) => string }> = {
  daily_digest: {
    subject: "IRIS Daily Operations Digest: {{date}} · {{studio}}",
    bodyHtml: (data) => renderDigestEmail({ ...data, period: "daily" }).html,
  },
  weekly_digest: {
    subject: "IRIS Weekly Operations Digest: {{date}} · {{studio}}",
    bodyHtml: (data) => renderDigestEmail({ ...data, period: "weekly" }).html,
  },
};


// === Digest data generators - compute REAL stats from ALL_TICKETS ===
// These used to return hardcoded numbers ("totalTickets: 28", etc.). Now
// they filter ALL_TICKETS by studio and period (daily = last 24h,
// weekly = last 7 days) and compute real counts, SLA compliance, and
// top issue categories. The recipient\'s own tickets are pulled from the
// full set (not hardcoded "IRIS-2026-0142").

export interface DigestType {
  code: string;
  name: string;
  schedule: string;
  description: string;
}

/** Metadata for the two digest templates (daily + weekly). */
export const DIGEST_TYPES: DigestType[] = [
  {
    code: "daily_digest",
    name: "Daily Operations Digest",
    schedule: "Sent on request from this screen",
    description: "Morning summary of the previous 24 hours: new tickets, SLA compliance, critical issues, and your personal queue.",
  },
  {
    code: "weekly_digest",
    name: "Weekly Operations Digest",
    schedule: "Sent on request. Managers and admins also receive an automatic digest on Mondays from 9:00 am IST",
    description: "Weekly recap with trends, top issue categories, team performance, and recommendations for the week ahead.",
  },
];

import { ALL_TICKETS } from "./sample-tickets";
import { STUDIOS, EMPLOYEES } from "./types";
import { isPastDue, isTracked } from "./accountability";

const DAY_MS = 86400000;

/** Find a studio by name (case-insensitive partial match). */
function findStudioCode(name: string): string | undefined {
  const s = STUDIOS.find((st) => st.name.toLowerCase().includes(name.toLowerCase()));
  return s?.code;
}

/** Find an employee by name (case-insensitive partial match). */
function findEmployee(name: string) {
  return EMPLOYEES.find((e) => e.name.toLowerCase().includes(name.toLowerCase()));
}

const isDone = (t: (typeof ALL_TICKETS)[number]) => t.status === "resolved" || t.status === "closed";

/** Share of finished tickets that met their deadline; null when none finished. */
function slaCompliance(finished: typeof ALL_TICKETS): number | null {
  if (finished.length === 0) return null;
  const onTime = finished.filter((t) => t.slaStatus !== "breached").length;
  return Math.round((onTime / finished.length) * 1000) / 10;
}

/** Average resolution time in hours, formatted as "X.Y hours". */
function avgResolutionHours(tickets: typeof ALL_TICKETS): string {
  const resolved = tickets.filter((t) => (t.status === "resolved" || t.status === "closed") && t.resolvedAt && t.createdAt);
  if (resolved.length === 0) return "-";
  const totalH = resolved.reduce((n, t) => n + (+new Date(t.resolvedAt!) - +new Date(t.createdAt)) / 3600000, 0);
  return `${(totalH / resolved.length).toFixed(1)} hours`;
}

/** Top N issue categories from a ticket set, with trend (last vs prior period). */
function topIssues(tickets: typeof ALL_TICKETS, priorTickets: typeof ALL_TICKETS, n: number) {
  const counts = new Map<string, number>();
  for (const t of tickets) {
    const key = t.subcategory || t.category;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const priorCounts = new Map<string, number>();
  for (const t of priorTickets) {
    const key = t.subcategory || t.category;
    priorCounts.set(key, (priorCounts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([category, count]) => {
      const prior = priorCounts.get(category) ?? 0;
      const trend = count - prior;
      return { category, count, trend: `${trend > 0 ? "+" : ""}${trend}` };
    });
}

/** The recipient's open tickets, soonest deadline first. */
function myTicketsFor(empId: string | undefined, allTickets: typeof ALL_TICKETS) {
  if (!empId) return [];
  const target = (t: (typeof ALL_TICKETS)[number]) => (t.slaResolutionTarget ? +new Date(t.slaResolutionTarget) : Infinity);
  const span = (h: number) => (h < 48 ? `${h}h` : `${Math.round(h / 24)}d`);
  return allTickets
    .filter((t) => t.assigneeId === empId && !isDone(t))
    .sort((a, b) => target(a) - target(b))
    .slice(0, 5)
    .map((t) => {
      const hoursLeft = Math.round((target(t) - Date.now()) / 3600000);
      return {
        id: t.ticketId,
        title: t.title,
        priority: t.priority,
        status: t.status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
        dueIn: !Number.isFinite(hoursLeft) ? "No deadline" : hoursLeft < 0 ? `${span(-hoursLeft)} overdue` : `${span(hoursLeft)} left`,
      };
    });
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function buildDigest(period: "daily" | "weekly", studio: string, recipientName: string): DigestData {
  const span = period === "daily" ? DAY_MS : 7 * DAY_MS;
  const now = Date.now();
  const studioCode = findStudioCode(studio);
  const scoped = ALL_TICKETS.filter((t) => !studioCode || t.studioCode === studioCode);
  const between = (at: string | Date | null | undefined, from: number, to: number) => Boolean(at) && +new Date(at!) >= from && +new Date(at!) < to;
  const created = scoped.filter((t) => between(t.createdAt, now - span, now + 1));
  const prior = scoped.filter((t) => between(t.createdAt, now - 2 * span, now - span));
  // Imported and information-only tickets are filed closed: nobody resolved them.
  const resolved = scoped.filter((t) => isDone(t) && isTracked(t) && between(t.resolvedAt, now - span, now + 1));
  const open = scoped.filter((t) => !isDone(t));
  const critical = open.filter((t) => t.priority === "P0").length;
  const escalated = open.filter((t) => t.status === "escalated" || t.escalationLevel > 0).length;
  const late = open.filter((t) => isPastDue(t)).length;
  const unowned = open.filter((t) => !t.assigneeId).length;
  const issues = topIssues(created, prior, period === "daily" ? 4 : 5);
  const repeat = issues.find((i) => i.count >= 3);

  const insights: DigestData["insights"] = [];
  if (repeat) insights.push({ type: "Recurring issue", text: `${repeat.category} was reported ${repeat.count} times in this period. Check for a shared cause.`, confidence: 100 });
  if (late) insights.push({ type: "Deadlines", text: `${plural(late, "open ticket")} ${late === 1 ? "is" : "are"} past deadline.`, confidence: 100 });
  if (unowned) insights.push({ type: "Ownership", text: `${plural(unowned, "open ticket")} ${unowned === 1 ? "has" : "have"} no owner.`, confidence: 100 });
  if (!insights.length) insights.push({ type: "Status", text: "No recurring issues, overdue tickets or unassigned tickets.", confidence: 100 });

  const recommendations = [
    critical && `Confirm safety and a completion date for ${plural(critical, "critical ticket")}`,
    unowned && `Assign an owner to ${plural(unowned, "ticket")}`,
    late && `Agree a new completion date for ${plural(late, "overdue ticket")}`,
    escalated && `Clear what is blocking ${plural(escalated, "escalated ticket")}`,
    period === "weekly" && repeat && `Plan a lasting fix for ${repeat.category}`,
  ].filter((x): x is string => Boolean(x));

  return {
    recipientName,
    period,
    date: new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    studio,
    summary: {
      openTickets: open.length,
      totalTickets: scoped.length,
      newTickets: created.length,
      resolvedTickets: resolved.length,
      escalatedTickets: escalated,
      slaCompliance: slaCompliance(resolved),
      avgResolutionTime: avgResolutionHours(resolved),
      criticalOpen: critical,
    },
    topIssues: issues,
    myTickets: myTicketsFor(findEmployee(recipientName)?.id, ALL_TICKETS),
    insights,
    recommendations,
  };
}

export const generateDailyDigest = (studio: string, recipientName: string) => buildDigest("daily", studio, recipientName);
export const generateWeeklyDigest = (studio: string, recipientName: string) => buildDigest("weekly", studio, recipientName);
