import {
  DAY_MS, addMonths, bucketFor, buckets, dayEnd, dayStart, istDay, istHour, lastCompleteMonth, monthColumns, monthRange, rangeLabel, weekdayOf,
  type DateRange,
} from "./period";
import type { AnalyticsResult, Dim, Fact, Filters, Finding, Metrics, MonthRow, Names, QualityCheck, Query, Reopen, Row, Slice } from "./types";

/**
 * Every number in Analytics comes from here: the page, the drill-down lists, the Excel file
 * and the printed report. Pure, so the definitions are pinned by scripts/unit/analytics.test.ts.
 *
 * Raised counts every ticket. Performance numbers (resolved, SLA, times, backlog, escalations)
 * leave out information-only tickets, which have nothing to resolve, and imported legacy
 * tickets, which were closed in bulk.
 */
export const tracked = (f: Fact) => !f.infoOnly && !f.legacy;
const within = (t: number | null, r: DateRange) => t !== null && t >= dayStart(r.from) && t < dayEnd(r.to);
const openAt = (f: Fact, at: number) => f.createdAt < at && (f.doneAt === null || f.doneAt >= at);
const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);
const HOUR = 3_600_000;

export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return Math.round((s[lo] + (s[hi] - s[lo]) * (i - lo)) * 10) / 10;
}

export function applyFilters(facts: Fact[], f: Filters): Fact[] {
  const ok = (xs: string[], v: string | null) => !xs.length || (v !== null && xs.includes(v));
  return facts.filter((t) => ok(f.studios, t.studio) && ok(f.departments, t.department) && ok(f.priorities, t.priority) && ok(f.categories, t.category) && ok(f.sources, t.source) && ok(f.owners, t.owner));
}

/** The moment a period is judged at: its end, or now when it is still running. */
const cutoff = (r: DateRange, now: number) => Math.min(dayEnd(r.to), now);

/** Resolution target fell due in the period (and has already passed). */
const slaDueIn = (f: Fact, r: DateRange, now: number) => tracked(f) && !f.slaPaused && f.resolutionDue !== null && f.resolutionDue >= dayStart(r.from) && f.resolutionDue < cutoff(r, now);
const slaMet = (f: Fact) => f.doneAt !== null && f.resolutionDue !== null && f.doneAt <= f.resolutionDue;
const respDueIn = (f: Fact, r: DateRange, now: number) => tracked(f) && f.responseDue !== null && f.responseDue >= dayStart(r.from) && f.responseDue < cutoff(r, now);
/** Closing a ticket is also a response. */
const firstAnswer = (f: Fact) => (f.respondedAt === null ? f.doneAt : f.doneAt === null ? f.respondedAt : Math.min(f.respondedAt, f.doneAt));
const respMet = (f: Fact) => { const a = firstAnswer(f); return a !== null && f.responseDue !== null && a <= f.responseDue; };
const overdueAt = (f: Fact, at: number) => tracked(f) && openAt(f, at) && !f.slaPaused && f.resolutionDue !== null && f.resolutionDue < at;

const needsMember = (f: Fact) => ["Pricing and Memberships", "Customer Service and Communication"].includes(f.category);

/** The tickets behind one number. */
export function inSlice(f: Fact, s: Slice, r: DateRange, now: number, reopened: Map<string, number[]>): boolean {
  const at = cutoff(r, now);
  switch (s) {
    case "raised": return within(f.createdAt, r);
    case "resolved": return tracked(f) && within(f.doneAt, r);
    case "open": return tracked(f) && openAt(f, at);
    case "overdue": return overdueAt(f, at);
    case "sla_missed": return slaDueIn(f, r, now) && !slaMet(f);
    case "resp_missed": return respDueIn(f, r, now) && !respMet(f);
    case "escalated": return tracked(f) && within(f.createdAt, r) && f.escalation > 0;
    case "reopened": return (reopened.get(f.id) ?? []).some((t) => within(t, r));
    case "critical": return within(f.createdAt, r) && f.priority === "P0";
    case "no_studio": return within(f.createdAt, r) && !f.legacy && !f.studio;
    case "no_subcategory": return within(f.createdAt, r) && !f.legacy && !f.subcategory;
    case "no_owner": return tracked(f) && openAt(f, at) && !f.owner;
    case "no_response": return tracked(f) && openAt(f, at) && f.respondedAt === null && f.responseDue !== null && f.responseDue < at;
    case "no_resolution": return tracked(f) && within(f.doneAt, r) && !f.hasResolution;
    case "no_member": return within(f.createdAt, r) && !f.legacy && needsMember(f) && !f.memberId;
    case "safety_closed": return within(f.createdAt, r) && f.infoOnly && f.safetyWords;
    case "closed_info": return within(f.createdAt, r) && f.infoOnly;
  }
}

export const reopenMap = (xs: Reopen[]) => {
  const m = new Map<string, number[]>();
  for (const x of xs) m.set(x.id, [...(m.get(x.id) ?? []), x.at]);
  return m;
};

export function metrics(facts: Fact[], r: DateRange, now: number, reopened: Map<string, number[]>): Metrics {
  const at = cutoff(r, now);
  let raised = 0, raisedTracked = 0, resolved = 0, open = 0, overdue = 0, slaDue = 0, met = 0, respDue = 0, rMet = 0, escalated = 0, reop = 0, critical = 0;
  const res: number[] = [], resp: number[] = [];
  for (const f of facts) {
    if (within(f.createdAt, r)) {
      raised++;
      if (f.priority === "P0") critical++;
      if (tracked(f)) { raisedTracked++; if (f.escalation > 0) escalated++; }
    }
    if (!tracked(f)) continue;
    if (within(f.doneAt, r)) { resolved++; res.push(Math.max(0, f.doneAt! - f.createdAt) / HOUR); }
    if (within(f.respondedAt, r)) resp.push(Math.max(0, f.respondedAt! - f.createdAt) / HOUR);
    if (openAt(f, at)) open++;
    if (overdueAt(f, at)) overdue++;
    if (slaDueIn(f, r, now)) { slaDue++; if (slaMet(f)) met++; }
    if (respDueIn(f, r, now)) { respDue++; if (respMet(f)) rMet++; }
    if ((reopened.get(f.id) ?? []).some((t) => within(t, r))) reop++;
  }
  return {
    raised, resolved, open, overdue, slaDue, slaMet: met, slaPct: pct(met, slaDue), respDue, respMet: rMet, respPct: pct(rMet, respDue),
    medianH: quantile(res, 0.5), p90H: quantile(res, 0.9), medianRespH: quantile(resp, 0.5),
    escalated, escalationPct: pct(escalated, raisedTracked), reopened: reop, reopenPct: pct(reop, resolved), critical,
  };
}

const NONE = "-";
export const dimValue = (f: Fact, d: Dim): string => {
  switch (d) {
    case "studio": return f.studio ?? NONE;
    case "department": return f.department ?? NONE;
    case "category": return f.category;
    case "issue": return `${f.category} › ${f.subcategory ?? "Not specified"}`;
    case "priority": return f.priority;
    case "source": return f.source;
    case "owner": return f.owner ?? NONE;
  }
};
const SOURCE: Record<string, string> = { ai_assistant: "AI assistant", form_intake: "Form", email: "Email", manual: "Manual", webhook: "Integration", voice: "Voice", system: "Automatic" };
const PRIORITY: Record<string, string> = { P0: "P0 Critical", P1: "P1 High", P2: "P2 Medium", P3: "P3 Low" };
export function dimLabel(d: Dim, key: string, n: Names): string {
  if (key === NONE) return d === "owner" ? "Unassigned" : "Not specified";
  if (d === "studio") return n.studios[key]?.split(",")[0] ?? key;
  if (d === "department") return n.departments[key] ?? key;
  if (d === "owner") return n.owners[key] ?? key;
  if (d === "source") return SOURCE[key] ?? key;
  if (d === "priority") return PRIORITY[key] ?? key;
  return key;
}

const DIMS: Dim[] = ["studio", "department", "category", "issue", "priority", "source", "owner"];
const group = (facts: Fact[], d: Dim) => {
  const m = new Map<string, Fact[]>();
  for (const f of facts) { const k = dimValue(f, d); const g = m.get(k); if (g) g.push(f); else m.set(k, [f]); }
  return m;
};

function rowsFor(facts: Fact[], d: Dim, q: Query, n: Names, re: Map<string, number[]>): Row[] {
  const out: Row[] = [];
  for (const [key, list] of group(facts, d)) {
    const cur = metrics(list, q.range, q.now, re);
    const prev = q.compare ? metrics(list, q.compare, q.now, re) : null;
    if (cur.raised || cur.resolved || cur.open || cur.slaDue || prev?.raised) out.push({ key, label: dimLabel(d, key, n), cur, prev });
  }
  return d === "priority" ? out.sort((a, b) => a.key.localeCompare(b.key)) : out.sort((a, b) => b.cur.raised - a.cur.raised || b.cur.open - a.cur.open || a.label.localeCompare(b.label));
}

const AGE: Array<[string, number]> = [["Under 1 day", 1], ["1-3 days", 3], ["3-7 days", 7], ["1-2 weeks", 14], ["2-4 weeks", 28], ["Over 4 weeks", Infinity]];
const NEGATIVE = new Set(["Disappointed", "Frustrated", "Angry", "Threatening to leave"]);
const mostCommon = (xs: string[]) => { const c = new Map<string, number>(); xs.forEach((x) => c.set(x, (c.get(x) ?? 0) + 1)); return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? NONE; };

export function computeAnalytics(all: Fact[], reopens: Reopen[], q: Query, names: Names): AnalyticsResult {
  const facts = applyFilters(all, q.filters);
  const re = reopenMap(reopens);
  const { range, compare, now } = q;
  const at = cutoff(range, now);
  const bucket = bucketFor(range);
  const cur = metrics(facts, range, now, re);
  const prev = compare ? metrics(facts, compare, now, re) : null;
  const by = Object.fromEntries(DIMS.map((d) => [d, rowsFor(facts, d, q, names, re)])) as Record<Dim, Row[]>;

  const trend = buckets(range, bucket).filter((b) => dayStart(b.from) < now).map((b) => {
    const m = metrics(facts, b, now, re);
    return { label: b.label, from: b.from, to: b.to, partial: b.partial || dayEnd(b.to) > now, raised: m.raised, resolved: m.resolved, open: m.open, slaPct: m.slaPct, medianH: m.medianH };
  });

  // Month by month always ends at the most recent complete month, whatever period is on screen.
  const last = lastCompleteMonth(now);
  const columns = monthColumns(last);
  const perMonth = (list: Fact[]) => columns.map((m) => metrics(list, monthRange(m), now, re));
  const monthRows = (d: Dim): MonthRow[] =>
    [...group(facts, d)].map(([key, list]) => ({ key, label: dimLabel(d, key, names), values: perMonth(list) }))
      .filter((r) => r.values.some((v) => v.raised || v.resolved))
      .sort((a, b) => b.values.reduce((s, v) => s + v.raised, 0) - a.values.reduce((s, v) => s + v.raised, 0));

  const raisedNow = facts.filter((f) => within(f.createdAt, range));
  const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const f of raisedNow) heatmap[weekdayOf(istDay(f.createdAt))][istHour(f.createdAt)]++;

  const openNow = facts.filter((f) => tracked(f) && openAt(f, at));
  let lo = 0;
  const ageing = AGE.map(([label, hi]) => {
    const list = openNow.filter((f) => { const d = (at - f.createdAt) / DAY_MS; return d >= lo && d < hi; });
    lo = hi;
    const n = (p: string) => list.filter((f) => f.priority === p).length;
    return { label, P0: n("P0"), P1: n("P1"), P2: n("P2"), P3: n("P3"), total: list.length };
  });
  const due = (days: number) => openNow.filter((f) => f.resolutionDue !== null && !f.slaPaused && f.resolutionDue >= at && f.resolutionDue < at + days * DAY_MS).length;

  const studios = by.studio.filter((r) => r.cur.raised).map((r) => ({ key: r.key, label: r.label }));
  const categories = by.category.filter((r) => r.cur.raised).slice(0, 10).map((r) => r.key);
  const values = studios.map((s) => categories.map((c) => raisedNow.filter((f) => (f.studio ?? NONE) === s.key && f.category === c).length));

  const rep = new Map<string, Fact[]>();
  for (const f of raisedNow) if (f.subcategory && f.studio) { const k = `${f.studio}|${f.category} › ${f.subcategory}`; rep.set(k, [...(rep.get(k) ?? []), f]); }
  const repeats = [...rep].filter(([, l]) => l.length >= 3).map(([k, l]) => {
    const i = k.indexOf("|"), studioKey = k.slice(0, i), issue = k.slice(i + 1);
    return {
      issue, studioKey, studio: dimLabel("studio", studioKey, names), count: l.length, open: l.filter((f) => tracked(f) && openAt(f, at)).length,
      previous: compare ? facts.filter((f) => within(f.createdAt, compare) && f.studio === studioKey && dimValue(f, "issue") === issue).length : null,
      lastAt: Math.max(...l.map((f) => f.createdAt)),
    };
  }).sort((a, b) => b.count - a.count).slice(0, 25);

  const bucketBy = (key: (f: Fact) => string | null) => { const m = new Map<string, Fact[]>(); for (const f of raisedNow) { const k = key(f); if (k) m.set(k, [...(m.get(k) ?? []), f]); } return [...m].filter(([, l]) => l.length >= 2); };
  const members = bucketBy((f) => f.memberId).map(([, l]) => ({
    member: l.find((f) => f.member)?.member ?? l[0].memberId!, count: l.length, open: l.filter((f) => tracked(f) && openAt(f, at)).length,
    negative: l.filter((f) => f.sentiment && NEGATIVE.has(f.sentiment)).length, lastAt: Math.max(...l.map((f) => f.createdAt)), topIssue: mostCommon(l.map((f) => f.subcategory ?? f.category)),
  })).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, 25);
  const assets = bucketBy((f) => (f.asset ? `${f.studio ?? NONE}|${f.asset}` : null)).map(([k, l]) => ({
    asset: l[0].asset!, studio: dimLabel("studio", k.slice(0, k.indexOf("|")), names), count: l.length, open: l.filter((f) => tracked(f) && openAt(f, at)).length, lastAt: Math.max(...l.map((f) => f.createdAt)),
  })).sort((a, b) => b.count - a.count).slice(0, 25);

  const moods = raisedNow.filter((f) => f.sentiment && f.sentiment !== "Don't know");
  // Mild to severe, then anything older forms recorded, so the rows always add up to the total.
  const MOODS = ["Calm", "Disappointed", "Frustrated", "Angry", "Threatening to leave"];
  const sentiment = [...MOODS, ...new Set(moods.map((f) => f.sentiment!).filter((x) => !MOODS.includes(x)))].map((label) => ({ label, count: moods.filter((f) => f.sentiment === label).length })).filter((x) => x.count);

  const count = (s: Slice) => facts.filter((f) => inSlice(f, s, range, now, re)).length;
  const raisedLive = raisedNow.filter((f) => !f.legacy).length;
  const quality: QualityCheck[] = [
    { id: "safety_closed", label: "Safety words, closed as information only", why: "Mentions an injury, harassment or unsafe contact but had no owner action or SLA", count: count("safety_closed"), of: count("closed_info") },
    { id: "no_owner", label: "Open with no owner", why: "Nobody is responsible, so nobody is chased", count: count("no_owner"), of: cur.open },
    { id: "no_response", label: "Open and never answered in time", why: "First response target has passed with no reply recorded", count: count("no_response"), of: cur.open },
    { id: "no_studio", label: "No studio", why: "Left out of every studio comparison", count: count("no_studio"), of: raisedLive },
    { id: "no_subcategory", label: "No subcategory", why: "Can't be counted as a repeat issue", count: count("no_subcategory"), of: raisedLive },
    { id: "no_member", label: "Member issue without a Momence profile", why: "Repeat complaints from the same person can't be spotted", count: count("no_member"), of: raisedNow.filter((f) => !f.legacy && needsMember(f)).length },
    { id: "no_resolution", label: "Resolved without a written resolution", why: "Nothing to learn from next time", count: count("no_resolution"), of: cur.resolved },
  ];

  return {
    range, compare, rangeLabel: rangeLabel(range), compareLabel: compare ? rangeLabel(compare) : null, bucket, generatedAt: new Date(now).toISOString(),
    ticketsCovered: raisedNow.length, excluded: { infoOnly: raisedNow.filter((f) => f.infoOnly).length, legacy: raisedNow.filter((f) => f.legacy).length },
    total: { cur, prev }, trend, by,
    months: { columns, last, total: perMonth(facts), byStudio: monthRows("studio"), byDepartment: monthRows("department"), byCategory: monthRows("category") },
    heatmap, ageing, dueSoon: { today: due(1), next3: due(3), overdue: cur.overdue, noTarget: openNow.filter((f) => f.resolutionDue === null).length },
    matrix: { studios, categories, values }, repeats, members, assets, sentiment, sentimentRecorded: moods.length,
    findings: findings(cur, prev, by, repeats, quality, names, dayEnd(range.to) <= now), quality,
  };
}

/** Plain statements the numbers support. Small samples (under 5) never produce one. */
function findings(cur: Metrics, prev: Metrics | null, by: Record<Dim, Row[]>, repeats: AnalyticsResult["repeats"], quality: QualityCheck[], names: Names, ended: boolean): Finding[] {
  // Backlog figures are as at the end of the period, which may be weeks ago.
  const asOf = ended ? " at period end" : "";
  const out: Array<Finding & { rank: number }> = [];
  const safety = quality.find((x) => x.id === "safety_closed")!;
  if (safety.count) out.push({ rank: 100, tone: "act", title: `${safety.count} ticket${safety.count === 1 ? "" : "s"} mentioning a safety issue ${safety.count === 1 ? "was" : "were"} closed as information only`, detail: "Read each one and reopen it by changing its category if action is still needed.", slice: "safety_closed" });
  if (cur.overdue) {
    const worst = [...by.owner].sort((a, b) => b.cur.overdue - a.cur.overdue)[0];
    const share = worst ? Math.round((100 * worst.cur.overdue) / cur.overdue) : 0;
    out.push({ rank: 80 + Math.min(15, cur.overdue), tone: "act", title: `${cur.overdue} of ${cur.open} open tickets ${ended ? "were" : "are"} past their SLA${asOf}`, detail: worst && cur.overdue >= 5 && share >= 30 ? `${worst.label} holds ${worst.cur.overdue} of them (${share}%).` : "Sort by oldest to clear the longest waits first.", slice: "overdue" });
  }
  if (cur.slaPct !== null && cur.slaDue >= 5) {
    const d = prev?.slaPct != null && prev.slaDue >= 5 ? Math.round((cur.slaPct - prev.slaPct) * 10) / 10 : null;
    if (d !== null && Math.abs(d) >= 5) out.push({ rank: 70 + Math.min(20, Math.abs(d) / 2), tone: d > 0 ? "good" : "act", title: `SLA performance ${d > 0 ? "improved" : "fell"} ${Math.abs(d)} points to ${cur.slaPct}%`, detail: `${cur.slaMet} of ${cur.slaDue} tickets due in the period were resolved on time.`, slice: "sla_missed" });
    const weak = by.studio.filter((r) => r.key !== NONE && r.cur.slaDue >= 5 && r.cur.slaPct !== null).sort((a, b) => a.cur.slaPct! - b.cur.slaPct!)[0];
    if (weak && cur.slaPct - weak.cur.slaPct! >= 10) out.push({ rank: 65, tone: "act", title: `${weak.label} met SLA on ${weak.cur.slaPct}% of tickets, against ${cur.slaPct}% overall`, detail: `${weak.cur.slaDue - weak.cur.slaMet} of ${weak.cur.slaDue} due tickets were late.`, slice: "sla_missed", dim: "studio", value: weak.key });
  }
  if (prev && prev.raised >= 5) {
    const d = Math.round((100 * (cur.raised - prev.raised)) / prev.raised);
    if (Math.abs(d) >= 15) out.push({ rank: 55, tone: d > 0 ? "watch" : "good", title: `Tickets raised are ${d > 0 ? "up" : "down"} ${Math.abs(d)}%`, detail: `${cur.raised} raised, against ${prev.raised} in the comparison period.`, slice: "raised" });
    const riser = by.issue.filter((r) => r.cur.raised >= 5).map((r) => ({ r, d: r.cur.raised - (r.prev?.raised ?? 0) })).sort((a, b) => b.d - a.d)[0];
    if (riser && riser.d >= 3) out.push({ rank: 60, tone: "watch", title: `Biggest rise: ${riser.r.label.split(" › ")[1] ?? riser.r.label}`, detail: `${riser.r.cur.raised} tickets, up from ${riser.r.prev?.raised ?? 0}.`, slice: "raised", dim: "issue", value: riser.r.key });
  }
  if (cur.raised >= 5 && prev && cur.open - prev.open >= 5) out.push({ rank: 58, tone: "watch", title: `The open backlog grew by ${cur.open - prev.open} to ${cur.open}${asOf}`, detail: `${cur.resolved} tickets were resolved in the period.`, slice: "open" });
  const top = repeats[0];
  if (top && top.count >= 5) out.push({ rank: 50, tone: "watch", title: `${top.studio}: ${top.issue.split(" › ")[1]} came up ${top.count} times`, detail: top.open ? `${top.open} still open${asOf}. Repeated fixes suggest a permanent repair or process change is needed.` : "All closed, but repeated fixes suggest a permanent change is needed.", slice: "raised", dim: "issue", value: top.issue, studio: top.studioKey });
  const over = by.owner.filter((r) => r.key !== NONE && names.capacity[r.key] && r.cur.open > names.capacity[r.key]).sort((a, b) => b.cur.open / names.capacity[b.key] - a.cur.open / names.capacity[a.key])[0];
  if (over) out.push({ rank: 62, tone: "act", title: `${over.label} ${ended ? "had" : "has"} ${over.cur.open} open tickets${asOf}, above a limit of ${names.capacity[over.key]}`, detail: "Reassign some, or raise the limit in Settings if it is out of date.", slice: "open", dim: "owner", value: over.key });
  return out.sort((a, b) => b.rank - a.rank).slice(0, 6).map(({ rank: _r, ...f }) => f);
}

export function drill(all: Fact[], reopens: Reopen[], q: Query, s: Slice, where: Partial<Record<Dim, string>>, on?: DateRange): Fact[] {
  const re = reopenMap(reopens);
  const r = on ?? q.range;
  return applyFilters(all, q.filters)
    .filter((f) => inSlice(f, s, r, q.now, re) && (Object.entries(where) as Array<[Dim, string]>).every(([d, v]) => dimValue(f, d) === v))
    .sort((a, b) => (s === "overdue" || s === "sla_missed" ? (a.resolutionDue ?? 0) - (b.resolutionDue ?? 0) : s === "open" || s.startsWith("no_") ? a.createdAt - b.createdAt : b.createdAt - a.createdAt));
}

/** Earliest instant any of the numbers look back to. */
export function earliest(q: Query): number {
  const months = dayStart(`${addMonths(lastCompleteMonth(q.now), -13)}-01`);
  return Math.min(months, dayStart(q.range.from), q.compare ? dayStart(q.compare.from) : Infinity);
}
