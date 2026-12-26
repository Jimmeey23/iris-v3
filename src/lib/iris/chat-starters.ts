/**
 * The assistant's opening line and quick starts. Both are worked out from the person's own
 * tickets and studio, and avoid what they were shown last. Quick starts only ever begin a new
 * ticket: tapping one fills the message box, so nothing is sent and no AI is used.
 * Pure: the clock and the randomness are passed in.
 */
import type { Ticket } from "./sample-tickets";
import type { CurrentUser } from "./store";
import type { TodayGroup, TodayItem } from "./today";
import { istDate } from "./when";

export type Starter = {
  id: string;
  /** The type of issue. Shown once at a time, whichever studio it is for. */
  family: string;
  label: string;
  /** Put in the message box for the person to finish. */
  fill: string;
  weight: number;
};

export type ChatContext = {
  user: CurrentUser;
  tickets: readonly Ticket[];
  /** The person's own Today list. */
  today: Record<TodayGroup, TodayItem[]>;
  /** Studios to talk about, most relevant first. */
  studios: string[];
  studioName: (code: string) => string;
  ownerName: (id: string) => string | null;
  now: Date;
};

type Rand = () => number;
const DAY = 86_400_000;
const isOpen = (t: Pick<Ticket, "status">) => t.status !== "resolved" && t.status !== "closed";
const real = (t: Ticket) => !t.legacy && !t.tags?.includes("info-only") && !t.title.startsWith("[Recurrence check");
const isLate = (t: Ticket, now: Date) => t.slaStatus !== "paused" && (t.slaStatus === "breached" || Boolean(t.slaResolutionTarget && +new Date(t.slaResolutionTarget) < +now));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const hourIst = (now: Date) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now));

/** Studios worth suggesting: where their own tickets are, then their assigned ones, then the busiest. */
export function relevantStudios(user: CurrentUser, tickets: readonly Ticket[], max = 3): string[] {
  const allowed = user.studioCodes?.length ? new Set(user.studioCodes) : null;
  const score = new Map<string, number>();
  for (const code of allowed ?? []) score.set(code, 0.5);
  for (const t of tickets) {
    if (!t.studioCode || (allowed && !allowed.has(t.studioCode))) continue;
    const mine = t.reporterId === user.id || t.assigneeId === user.id || t.assigneeIds?.includes(user.id);
    score.set(t.studioCode, (score.get(t.studioCode) ?? 0) + (mine ? 10 : isOpen(t) ? 0.1 : 0));
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([c]) => c);
}

// ── Opening line ─────────────────────────────────────────────────────────────

/** One or two short sentences: hello, the thing that matters most to them, an invitation. */
export function greeting(c: ChatContext, last: string | null = null, rand: Rand = Math.random): string {
  const first = c.user.name.split(" ")[0] || "there";
  const h = hourIst(c.now);
  const part = h < 5 ? "Hello" : h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
  const hellos = [`${part}, ${first}.`, `Hi ${first}.`, `Hey ${first}.`];
  const name = (t: Ticket) => `**${t.ticketId}** (${clip(t.title, 44)})`;

  let hooks: string[];
  let asks = ["Or tell me what's happened.", "Anything new to report?", "Or is it something else?"];
  const { now, waiting } = c.today;
  if (now.length) {
    const top = now[0].ticket;
    const more = now.length - 1;
    hooks =
      top.priority === "P0"
        ? [`${name(top)} is critical and still open.`, `First things first: ${name(top)} is critical.`]
        : more
          ? [`${now.length} tickets need you. I'd start with ${name(top)}.`, `Start with ${name(top)}, then ${more} more.`, `${name(top)} is the one to move first.`]
          : [`Just one thing needs you: ${name(top)}.`, `Only ${name(top)} needs you right now.`];
  } else {
    asks = ["What's happened?", "What do you need?", "What can I sort out?", "What's on your mind?"];
    const closed = c.tickets.find((t) => real(t) && !isOpen(t) && t.assigneeId === c.user.id && t.resolvedAt && +c.now - +new Date(t.resolvedAt) < 2 * DAY);
    const report = c.tickets
      .filter((t) => real(t) && isOpen(t) && t.reporterId === c.user.id && t.assigneeId && t.assigneeId !== c.user.id && c.ownerName(t.assigneeId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    hooks = [];
    if (report) hooks.push(`Your report ${name(report)} is with ${c.ownerName(report.assigneeId!)!.split(" ")[0]}.`);
    if (closed) hooks.push(`Nice work closing ${name(closed)}.`);
    if (waiting.length) hooks.push(`Nothing due from you, ${waiting.length} waiting on others.`);
    const studio = c.studios[0];
    const fresh = studio ? c.tickets.filter((t) => real(t) && t.studioCode === studio && istDate(new Date(t.createdAt)) === istDate(c.now)).length : 0;
    if (fresh) hooks.push(`${fresh} new ticket${fresh === 1 ? "" : "s"} at ${c.studioName(studio)} today.`);
    if (!hooks.length) hooks = ["Nothing is waiting on you.", "You're all clear."];
  }
  const all = hellos.flatMap((a) => hooks.flatMap((b) => asks.map((d) => `${a} ${b} ${d}`))).filter((x) => x !== last);
  return all[Math.floor(rand() * all.length)];
}

// ── Quick starts ─────────────────────────────────────────────────────────────

/** Ticket types that are routine workflows, not problems anyone reports. */
const PROCESS_TYPES = /lead capture|tracking|enquir|inquir|\bsop\b|survey|request for|onboarding|reporting|data entry|follow-up post|assessment/i;
/** Everyday problems that fill the list out where a studio hasn't reported many kinds yet. */
const EVERYDAY = ["Air conditioning", "Sound system", "Class credits", "Payment", "Booking", "Equipment", "Water leak", "Cleanliness", "Lost item", "Late class start", "Member complaint", "Injury", "Lighting", "Washroom", "Check-in", "Refund"];

/** What gets reported most at a studio, last 90 days. Type names only: titles can hold people's names. */
function commonTypes(c: ChatContext, studio: string | null, n = 10): string[] {
  const m = new Map<string, number>();
  for (const t of c.tickets) {
    const name = t.subcategory?.trim();
    if (!name || !real(t) || (studio && t.studioCode !== studio) || +c.now - +new Date(t.createdAt) > 90 * DAY) continue;
    if (PROCESS_TYPES.test(`${t.category} ${name}`)) continue;
    m.set(name, (m.get(name) ?? 0) + (t.priority === "P3" ? 0.5 : 1));
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name]) => name);
}

export function starterPool(c: ChatContext): Starter[] {
  const studios: Array<string | null> = c.studios.length ? c.studios : [null];
  return studios.flatMap((code, rank) => {
    const near = 1 / (rank + 1); // their main studio comes up most
    const at = code ? ` at ${c.studioName(code)}` : "";
    const common = commonTypes(c, code);
    const known = new Set(common.map((x) => x.toLowerCase()));
    const make = (name: string, weight: number): Starter => ({
      id: `report:${code ?? "all"}:${name}`, family: name.toLowerCase(), weight: weight * near, label: `Report: ${name}${at}`, fill: `${name}${at}: `,
    });
    return [...common.map((x) => make(x, 3)), ...EVERYDAY.filter((x) => !known.has(x.toLowerCase())).map((x) => make(x, 1))];
  });
}

/** A varied handful: one per type of issue, and nothing shown recently while there are others. */
export function pickStarters(pool: Starter[], n: number, o: { recent?: string[]; not?: Starter[]; rand?: Rand } = {}): Starter[] {
  const rand = o.rand ?? Math.random;
  const recent = new Set(o.recent);
  const used = new Set(o.not?.map((s) => s.family));
  return pool
    .map((s) => ({ s, seen: recent.has(s.id) ? 1 : 0, key: rand() ** (1 / s.weight) })) // weighted shuffle
    .sort((a, b) => a.seen - b.seen || b.key - a.key)
    .map((x) => x.s)
    .filter((s) => !used.has(s.family) && used.add(s.family))
    .slice(0, n);
}
