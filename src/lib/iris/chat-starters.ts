/**
 * The assistant's opening line and quick starts. Both are worked out from the person's own
 * tickets, role, studio and the time of day, and avoid what they were shown last.
 * Pure: the clock and the randomness are passed in.
 */
import { bestArticle, keyTerms } from "./answer-intents";
import type { KnowledgeArticle } from "./knowledge-base/compose";
import type { Ticket } from "./sample-tickets";
import type { CurrentUser } from "./store";
import type { TodayGroup, TodayItem } from "./today";
import { istDate } from "./when";

export type StarterAction =
  | { kind: "ticket"; id: string }
  | { kind: "send"; text: string }
  | { kind: "fill"; text: string }
  | { kind: "article"; id: string }
  | { kind: "command"; id: "plan" | "handover" };

export type Starter = {
  id: string;
  group: "yours" | "report" | "ask" | "guide";
  /** Only one of a family is shown at a time. */
  family: string;
  label: string;
  act: StarterAction;
  weight: number;
  /** Answered by the AI agent, so it uses tokens. */
  ai?: boolean;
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
  articles: readonly KnowledgeArticle[];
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
const FALLBACK = ["Air conditioning", "Sound system", "Class credits", "Payment"];

/** What gets reported most at a studio, last 90 days. Type names only: titles can hold people's names. */
function commonTypes(c: ChatContext, studio: string | null, n = 6): Array<{ name: string; n: number; trainer: boolean }> {
  const m = new Map<string, { score: number; n: number; trainer: boolean }>();
  for (const t of c.tickets) {
    const name = t.subcategory?.trim();
    if (!name || !real(t) || (studio && t.studioCode !== studio) || +c.now - +new Date(t.createdAt) > 90 * DAY) continue;
    if (PROCESS_TYPES.test(`${t.category} ${name}`)) continue;
    const g = m.get(name) ?? { score: 0, n: 0, trainer: /trainer|instructor/i.test(`${t.category} ${name}`) };
    g.score += t.priority === "P3" ? 0.5 : 1;
    g.n++;
    m.set(name, g);
  }
  const top = [...m.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, n).map(([name, g]) => ({ name, n: g.n, trainer: g.trainer }));
  for (const name of FALLBACK) if (top.length < 4) top.push({ name, n: 0, trainer: false });
  return top;
}

export function starterPool(c: ChatContext): Starter[] {
  const out: Starter[] = [];
  const add = (s: Starter) => out.push(s);
  const manages = c.user.tier !== "executive";
  const h = hourIst(c.now);

  for (const i of c.today.now.slice(0, 5)) {
    add({ id: `open:${i.ticket.id}`, group: "yours", family: `t:${i.ticket.id}`, weight: 3, label: `${i.action.label} ${i.ticket.ticketId}: ${clip(i.ticket.title, 42)}`, act: { kind: "ticket", id: i.ticket.id } });
  }
  for (const t of c.tickets.filter((x) => real(x) && isOpen(x) && x.reporterId === c.user.id && x.assigneeId !== c.user.id).slice(0, 3)) {
    add({ id: `mine:${t.id}`, group: "yours", family: "reported", weight: 2, label: `Where is my report ${t.ticketId}?`, act: { kind: "send", text: t.ticketId } });
  }
  if (c.today.now.length + c.today.waiting.length + c.today.watch.length) {
    add({ id: "plan", group: "yours", family: "plan", weight: h < 13 ? 4 : 1.5, label: "Plan my day", act: { kind: "command", id: "plan" } });
    add({ id: "my-open", group: "yours", family: "my-open", weight: 1, label: "My open tickets", act: { kind: "send", text: "My open tickets" } });
  }

  const studios: Array<string | null> = c.studios.length ? c.studios : [null];
  studios.forEach((code, rank) => {
    const near = 1 / (rank + 1); // their main studio comes up most
    const at = code ? ` at ${c.studioName(code)}` : "";
    const here = c.tickets.filter((t) => real(t) && isOpen(t) && (!code || t.studioCode === code));
    const key = code ?? "all";

    for (const type of commonTypes(c, code)) {
      add({ id: `report:${key}:${type.name}`, group: "report", family: `type:${type.name}`, weight: 2 * near, label: `Report: ${type.name}${at}`, act: { kind: "fill", text: `${type.name}${at}: ` } });
      if (type.n >= 3 && !type.trainer) {
        add({ id: `before:${key}:${type.name}`, group: "ask", family: "history", weight: 1.5 * near, label: `Past ${type.name} fixes${at}`, act: { kind: "send", text: `Any similar ${type.name} issues${at} before?` } });
      }
      const guide = type.n ? bestArticle([...c.articles], keyTerms(type.name))?.article : null;
      if (guide) add({ id: `guide:${guide.id}`, group: "guide", family: "guide", weight: 1.5 * near, label: `Guide: ${clip(guide.title, 48)}`, act: { kind: "article", id: guide.id } });
    }

    const late = here.filter((t) => isLate(t, c.now)).length;
    if (late) add({ id: `late:${key}`, group: "ask", family: "late", weight: (manages ? 3 : 1) * near, label: `${late} overdue ticket${late === 1 ? "" : "s"}${at}`, act: { kind: "send", text: `Overdue tickets${at}` } });
    const unowned = here.filter((t) => !t.assigneeId).length;
    if (manages && unowned) add({ id: `unowned:${key}`, group: "ask", family: "unowned", weight: 3 * near, label: `${unowned} ticket${unowned === 1 ? "" : "s"} with no owner${at}`, act: { kind: "send", text: `Unassigned tickets${at}` } });
    if (manages && here.length >= 3) {
      add({ id: `sum:${key}`, group: "ask", family: "summary", weight: 2 * near, ai: true, label: `Summarise what's open${at}`, act: { kind: "send", text: `Summarise the open tickets${at}: what to fix first, and what keeps repeating` } });
    }
    add({ id: `week:${key}`, group: "ask", family: "week", weight: 1 * near, label: `This week's tickets${at}`, act: { kind: "send", text: `How many tickets this week${at}?` } });
    const day = h >= 17 ? "tomorrow" : "today";
    add({ id: `classes:${key}`, group: "ask", family: "classes", weight: 2 * near, label: `Classes ${day}${at}`, act: { kind: "send", text: `Classes ${day}${at}` } });
  });

  add({ id: "handover", group: "ask", family: "handover", weight: h >= 16 ? 4 : 1, label: "Write a handover note", act: { kind: "command", id: "handover" } });
  add({ id: "member", group: "ask", family: "member", weight: 1.5, label: "Look up a member", act: { kind: "fill", text: "Find member " } });
  return out;
}

/** A varied handful: not what was shown recently, one per family, no group taking over. */
export function pickStarters(pool: Starter[], n: number, o: { recent?: string[]; not?: Starter[]; rand?: Rand } = {}): Starter[] {
  const rand = o.rand ?? Math.random;
  const recent = new Set(o.recent);
  const not = o.not ?? [];
  const ranked = pool
    .filter((s) => !not.some((x) => x.id === s.id || x.family === s.family))
    .map((s) => ({ s, seen: recent.has(s.id) ? 1 : 0, key: rand() ** (1 / s.weight) })) // weighted shuffle
    .sort((a, b) => a.seen - b.seen || b.key - a.key)
    .map((x) => x.s);
  const out: Starter[] = [];
  for (const cap of [Math.ceil(n / 2), n]) {
    for (const s of ranked) {
      if (out.length >= n) break;
      if (out.some((x) => x.id === s.id || x.family === s.family) || out.filter((x) => x.group === s.group).length >= cap) continue;
      out.push(s);
    }
  }
  return out;
}
