/**
 * "Unresolved bike issues in Bandra this month" → the ticket list's own filters.
 * Rules cover the usual phrasings instantly; the AI is only asked when words are left over
 * that the rules can't place. The result is always plain filters the person can see and
 * change. Pure.
 */
import { matchStudio, normalizeText, STUDIO_ALIAS_MAP } from "./aliases";
import { istDate } from "./when";

export const QUICK_IDS = ["mine", "unassigned", "breached", "at_risk", "urgent", "today", "stale", "escalated"] as const;
export type QuickId = (typeof QUICK_IDS)[number];
export type TicketQuery = {
  scope: "open" | "all" | "done";
  search: string;
  priority: string[];
  status: string[];
  studio: string[];
  department: string[];
  slaStatus: string[];
  category: string[];
  quick: QuickId[];
  /** Created on or between, yyyy-mm-dd studio time. */
  from: string | null;
  to: string | null;
};

const STATUSES = ["open", "in_progress", "awaiting_response", "escalated", "resolved", "closed"];
const SLA = ["on_track", "at_risk", "breached", "paused"];
const DAY = 86_400_000;
const FILLER = new Set(
  ("a an and any all are at be by can did do does for from get give has have i in is it list me my need of on or please raised reported logged created filed show find see that the their " +
    "them there these this those to us was were what which who with about related regarding issue issues problem problems complaint complaints ticket tickets request requests case cases report reports " +
    "still not yet been studio house everything anything look only just new now since").split(" "),
);

export const emptyQuery = (): TicketQuery => ({ scope: "all", search: "", priority: [], status: [], studio: [], department: [], slaStatus: [], category: [], quick: [], from: null, to: null });

export type ParsedQuery = { query: TicketQuery; /** False when words are left the rules could not place. */ sure: boolean };

export function parseTicketQuery(raw: string, opts: { categories?: string[]; departments?: Array<{ code: string; name: string }>; now?: Date } = {}): ParsedQuery {
  const now = opts.now ?? new Date();
  const q = emptyQuery();
  let t = ` ${raw.toLowerCase().replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}&\s-]/gu, " ").replace(/\s+/g, " ").trim()} `;
  /** Removes a phrase and says whether it was there. */
  const eat = (re: RegExp) => { const hit = re.test(t); if (hit) t = t.replace(re, " "); return hit; };
  const ago = (d: number) => istDate(new Date(now.getTime() - d * DAY));
  const today = istDate(now);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const month = today.slice(0, 7);

  // Dates
  if (eat(/\b(?:from |since )?yesterday\b/)) { q.from = ago(1); q.to = ago(1); }
  else if (eat(/\btoday\b/)) { q.from = today; }
  else if (eat(/\blast week\b/)) { q.from = ago(weekday + 7); q.to = ago(weekday + 1); }
  else if (eat(/\bthis week\b/)) q.from = ago(weekday);
  else if (eat(/\blast month\b/)) {
    const end = new Date(+new Date(`${month}-01T00:00:00Z`) - DAY).toISOString().slice(0, 10);
    q.from = `${end.slice(0, 7)}-01`; q.to = end;
  } else if (eat(/\bthis month\b/)) q.from = `${month}-01`;
  else if (eat(/\bthis year\b/)) q.from = `${today.slice(0, 4)}-01-01`;
  else {
    const m = /\b(?:in |over |from )?(?:the )?(?:last|past) (\d{1,3}) (day|week|month)s?\b/.exec(t);
    if (m) { q.from = ago(Number(m[1]) * ({ day: 1, week: 7, month: 30 }[m[2]] ?? 1)); t = t.replace(m[0], " "); }
  }

  // Lifecycle. "Unresolved" before "resolved".
  if (eat(/\b(?:unresolved|not resolved|not fixed|unfixed|still open|pending|outstanding|open)\b/)) q.scope = "open";
  else if (eat(/\b(?:resolved|closed|fixed|completed|done)\b/)) q.scope = "done";
  if (eat(/\b(?:awaiting (?:a )?(?:response|reply)|waiting (?:on|for)(?: a)?(?: reply| response)?|on hold)\b/)) q.status.push("awaiting_response");
  if (eat(/\b(?:in progress|being worked on|started)\b/)) q.status.push("in_progress");
  if (eat(/\b(?:not started|untouched)\b/)) q.status.push("open");

  // Urgency and state
  if (eat(/\b(?:overdue|breached|late|past due|missed sla)\b/)) q.quick.push("breached");
  if (eat(/\b(?:at risk|due soon|about to breach)\b/)) q.quick.push("at_risk");
  if (eat(/\bescalated\b/)) q.quick.push("escalated");
  if (eat(/\b(?:unassigned|no owner|without an owner|nobody owns)\b/)) q.quick.push("unassigned");
  if (eat(/\b(?:stale|stuck|no updates?|gone quiet)\b/)) q.quick.push("stale");
  if (eat(/\b(?:assigned to me|my|mine)\b/)) q.quick.push("mine");
  for (const p of ["p0", "p1", "p2", "p3"]) if (eat(new RegExp(`\\b${p}s?\\b`))) q.priority.push(p.toUpperCase());
  if (eat(/\bcritical\b/)) q.priority.push("P0");
  if (eat(/\b(?:urgent|high priority)\b/)) q.quick.push("urgent");
  if (eat(/\blow priority\b/)) q.priority.push("P3");

  // Studio: remove the alias that matched so it doesn't become a search word.
  const studio = matchStudio(t);
  if (studio) {
    q.studio.push(studio);
    for (const a of [...(STUDIO_ALIAS_MAP[studio] ?? [])].sort((x, y) => y.length - x.length)) {
      const at = t.indexOf(` ${a} `);
      if (at >= 0) t = `${t.slice(0, at)} ${t.slice(at + a.length + 1)}`;
    }
  }
  // Full names only: "repair" alone is a search word, not a whole category.
  for (const c of opts.categories ?? []) if (t.includes(` ${c.toLowerCase()} `)) { q.category.push(c); t = t.replace(` ${c.toLowerCase()} `, "  "); }
  for (const d of opts.departments ?? []) {
    const n = d.name.toLowerCase();
    if (t.includes(` ${n} `) && / (department|dept|team|queue) /.test(t)) { q.department.push(d.code); t = t.replace(` ${n} `, "  ").replace(/ (department|dept|team|queue) /, " "); }
  }

  const left = t.split(/\s+/).filter((w) => w && !FILLER.has(w));
  q.search = left.join(" ");
  // One or two words is a thing to search for ("bike", "sound system"); more is a thought the rules missed.
  return { query: tidy(q), sure: left.length <= 2 };
}

/** True when the sentence held nothing but words to look for. */
export const isSearchOnly = (q: TicketQuery): boolean => JSON.stringify({ ...q, search: "" }) === JSON.stringify(emptyQuery());

/** Tidies clashes: an open-only quick filter with "resolved" would always be empty. */
function tidy(q: TicketQuery): TicketQuery {
  if (q.scope === "all" && q.quick.some((x) => x === "breached" || x === "at_risk" || x === "stale" || x === "unassigned")) q.scope = "open";
  return q;
}

const list = (v: unknown, ok: readonly string[]) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ok.includes(x)))] : []);
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

/** Keeps only real options from the AI's answer; anything else is dropped. */
export function cleanQuery(raw: unknown, known: { studios: string[]; departments: string[]; categories: string[] }): TicketQuery | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return tidy({
    scope: r.scope === "open" || r.scope === "done" ? r.scope : "all",
    search: typeof r.search === "string" ? r.search.replace(/\s+/g, " ").trim().slice(0, 80) : "",
    priority: list(r.priority, ["P0", "P1", "P2", "P3"]),
    status: list(r.status, STATUSES),
    studio: list(r.studio, known.studios),
    department: list(r.department, known.departments),
    slaStatus: list(r.slaStatus, SLA),
    category: list(r.category, known.categories),
    quick: list(r.quick, QUICK_IDS) as QuickId[],
    from: day(r.from),
    to: day(r.to),
  });
}

const stem = (w: string) => (w.length > 3 ? w.replace(/(?:ies|es|s)$/, "") : w);

/** Every word must appear somewhere in the ticket, so "bike pedal" finds "pedal on bike 4". */
export function matchesSearch(fields: Array<string | null | undefined>, search: string): boolean {
  const s = search.trim().toLowerCase();
  if (!s) return true;
  const hay = fields.filter(Boolean).join(" \n ").toLowerCase();
  // Two letters are a word ("AC"), not a fragment of "back" or "place".
  if (s.length !== 2 && hay.includes(s)) return true;
  const expanded = ` ${normalizeText(hay)} `;
  const words = normalizeText(s).split(" ").filter(Boolean);
  return words.length > 0 && words.every((w) => (w.length <= 3 ? expanded.includes(` ${w} `) : expanded.includes(stem(w))));
}

/** True when the ticket was created inside the (inclusive) date range. */
export function inRange(createdAt: string, from: string | null, to: string | null): boolean {
  if (!from && !to) return true;
  const d = istDate(new Date(createdAt));
  return (!from || d >= from) && (!to || d <= to);
}
