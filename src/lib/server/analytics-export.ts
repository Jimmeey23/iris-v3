import { monthLabel } from "@/lib/analytics/period";
import "server-only";
import { istDay } from "@/lib/analytics/period";
import { dimLabel } from "@/lib/analytics/compute";
import type { AnalyticsResult, Dim, Fact, Metrics, MonthRow, Names, Row } from "@/lib/analytics/types";
import { buildXlsx, type XCell, type XSheet } from "./xlsx";

const DIM_TITLE: Record<Dim, string> = { studio: "Studio", department: "Department", category: "Category", issue: "Issue", priority: "Priority", source: "Source", owner: "Owner" };
const pct = (v: number | null): XCell => ({ pct: v });
const day = (t: number | null): XCell => (t === null ? null : { date: istDay(t), format: "day" });

export const SUMMARY: Array<{ label: string; get: (m: Metrics) => number | null; unit: "n" | "%" | "h"; note: string; better: "up" | "down" | "none" }> = [
  { label: "Raised", get: (m) => m.raised, unit: "n", note: "Every ticket created in the period", better: "none" },
  { label: "Resolved", get: (m) => m.resolved, unit: "n", note: "Resolved or closed in the period", better: "up" },
  { label: "Open at period end", get: (m) => m.open, unit: "n", note: "Not yet resolved at the end of the period", better: "down" },
  { label: "Past SLA at period end", get: (m) => m.overdue, unit: "n", note: "Open and past the resolution target", better: "down" },
  { label: "Resolved within SLA", get: (m) => m.slaPct, unit: "%", note: "Share of tickets due in the period that were resolved on time; tickets still open count as late", better: "up" },
  { label: "First response within target", get: (m) => m.respPct, unit: "%", note: "Share of responses due in the period that were on time", better: "up" },
  { label: "Median time to resolve", get: (m) => m.medianH, unit: "h", note: "Half of tickets took less than this", better: "down" },
  { label: "Slowest 10% took over", get: (m) => m.p90H, unit: "h", note: "90th percentile time to resolve", better: "down" },
  { label: "Median first response", get: (m) => m.medianRespH, unit: "h", note: "Time to the first recorded reply", better: "down" },
  { label: "Escalated", get: (m) => m.escalationPct, unit: "%", note: "Share of tickets raised that were escalated", better: "down" },
  { label: "Reopened", get: (m) => m.reopenPct, unit: "%", note: "Tickets reopened, as a share of those resolved", better: "down" },
  { label: "Critical (P0) raised", get: (m) => m.critical, unit: "n", note: "P0 tickets created in the period", better: "down" },
];

const HEAD = ["Raised", "Raised (comparison)", "Resolved", "Open at period end", "Past SLA", "Within SLA", "On-time first response", "Median hours to resolve", "Escalated", "Reopened"];
const metricCells = (r: Row): XCell[] => [r.cur.raised, r.prev?.raised ?? null, r.cur.resolved, r.cur.open, r.cur.overdue, pct(r.cur.slaPct), pct(r.cur.respPct), r.cur.medianH, r.cur.escalated, r.cur.reopened];

export function analyticsWorkbook(a: AnalyticsResult, facts: Fact[], names: Names, filterText: string): Buffer {
  const title = (t: string): XCell[][] => [[{ text: t, bold: true }], [`${a.rangeLabel}${a.compareLabel ? `, compared with ${a.compareLabel}` : ""}. ${filterText}`], []];
  const table = (name: string, t: string, header: XCell[], rows: XCell[][], widths?: number[]): XSheet => ({ name, headerRow: 3, widths, rows: [...title(t), header, ...rows] });
  const by = (d: Dim): XSheet => table(`By ${DIM_TITLE[d].toLowerCase()}`, `Tickets by ${DIM_TITLE[d].toLowerCase()}`, [DIM_TITLE[d], ...HEAD], a.by[d].map((r) => [r.label, ...metricCells(r)]));
  const cols = a.months.columns.map((m): XCell => ({ date: `${m}-01`, format: "month" }));
  const block = (label: string, rows: MonthRow[]): XCell[][] => [[], [{ text: `Tickets raised by ${label}`, bold: true }], ...rows.map((r) => [r.label, ...r.values.map((v) => v.raised)] as XCell[])];
  const from = Date.parse(`${a.range.from}T00:00:00+05:30`), to = Date.parse(`${a.range.to}T00:00:00+05:30`) + 86_400_000;
  return buildXlsx([
    {
      ...table("Summary", "Ticket performance summary", ["Measure", "This period", ...(a.compare ? ["Comparison"] : []), "What it means"],
        SUMMARY.map((s) => { const c = (m: Metrics): XCell => (s.unit === "%" ? pct(s.get(m)) : s.get(m)); return [s.unit === "h" ? `${s.label} (hours)` : s.label, c(a.total.cur), ...(a.total.prev ? [c(a.total.prev)] : []), s.note]; }), [32, 14, ...(a.compare ? [14] : []), 80]),
      filter: false,
    },
    table("Findings", "What stands out", ["Finding", "Detail"], a.findings.map((f) => [f.title, f.detail]), [70, 80]),
    {
      ...table("Month by month", "Last 14 complete months (same month of each year side by side)", ["Measure", ...cols], [
        ...SUMMARY.map((s): XCell[] => [s.unit === "h" ? `${s.label} (hours)` : s.label, ...a.months.total.map((m): XCell => (s.unit === "%" ? pct(s.get(m)) : s.get(m)))]),
        ...block("studio", a.months.byStudio), ...block("department", a.months.byDepartment), ...block("category", a.months.byCategory),
      ], [38, ...cols.map(() => 11)]),
      filter: false,
    },
    table("Trend", `Trend by ${a.bucket}`, ["From", "To", "Raised", "Resolved", "Open at end", "Within SLA", "Median hours to resolve"], a.trend.map((t) => [{ date: t.from, format: "day" }, { date: t.to, format: "day" }, t.raised, t.resolved, t.open, pct(t.slaPct), t.medianH])),
    by("studio"), by("department"), by("owner"), by("priority"), by("category"), by("issue"), by("source"),
    table("Backlog age", "Age of open tickets at period end", ["Age", "P0", "P1", "P2", "P3", "Total"], a.ageing.map((r) => [r.label, r.P0, r.P1, r.P2, r.P3, r.total])),
    table("Repeat issues", "Same issue at the same studio, 3 or more times", ["Issue", "Studio", "Times", "Comparison", "Still open", "Latest"], a.repeats.map((r) => [r.issue, r.studio, r.count, r.previous, r.open, day(r.lastAt)])),
    table("Repeat members", "Members with 2 or more tickets", ["Member", "Tickets", "Open", "Unhappy", "Main issue", "Latest"], a.members.map((m) => [m.member, m.count, m.open, m.negative, m.topIssue, day(m.lastAt)])),
    table("Data quality", "Gaps that weaken these numbers", ["Check", "Tickets", "Out of", "Why it matters"], a.quality.map((q) => [q.label, q.count, q.of, q.why])),
    table("Tickets", "Tickets raised in the period", ["Ticket", "Title", "Category", "Subcategory", "Priority", "Status", "Studio", "Department", "Owner", "Source", "Raised", "First response", "Resolution due", "Resolved", "Hours to resolve", "Information only"],
      facts.filter((f) => f.createdAt >= from && f.createdAt < to).slice(0, 20_000).map((f) => [
        f.ref, f.title, f.category, f.subcategory, f.priority, f.status.replace(/_/g, " "), dimLabel("studio", f.studio ?? "-", names), dimLabel("department", f.department ?? "-", names), dimLabel("owner", f.owner ?? "-", names), dimLabel("source", f.source, names),
        day(f.createdAt), day(f.respondedAt), day(f.resolutionDue), day(f.doneAt), f.doneAt && !f.legacy && !f.infoOnly ? Math.round((f.doneAt - f.createdAt) / 360_000) / 10 : null, f.infoOnly ? "Yes" : "No",
      ])),
  ]);
}

const h = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const fmtHours = (x: number | null) => (x === null ? "-" : x < 1 ? `${Math.round(x * 60)} min` : x < 48 ? `${Math.round(x * 10) / 10} h` : `${Math.round((x / 24) * 10) / 10} days`);
const show = (v: number | null, u: "n" | "%" | "h") => (v === null ? "-" : u === "%" ? `${v}%` : u === "h" ? fmtHours(v) : v.toLocaleString("en-IN"));

/** Print-ready management report: the browser's Print > Save as PDF makes the PDF. */
export function analyticsReportHtml(a: AnalyticsResult, filterText: string, by: string, nonceScript = "window.print()"): string {
  const W = 720, H = 190, L = 34, B = 24, n = a.trend.length;
  const max = Math.max(1, ...a.trend.flatMap((t) => [t.raised, t.resolved]));
  const step = (W - L) / Math.max(1, n), bw = Math.min(16, (step - 4) / 2);
  const y = (v: number) => (H - B) * (1 - v / max);
  const every = Math.ceil(n / 12);
  const chart = n ? `<svg viewBox="0 0 ${W} ${H + 4}" role="img" aria-label="Tickets raised and resolved">${[0, 0.5, 1].map((k) => `<line x1="${L}" x2="${W}" y1="${y(max * k)}" y2="${y(max * k)}" stroke="#e5e7eb"/><text x="${L - 6}" y="${y(max * k) + 4}" text-anchor="end">${Math.round(max * k)}</text>`).join("")}${a.trend.map((t, i) => { const x = L + i * step + (step - bw * 2 - 2) / 2; return `<rect x="${x}" y="${y(t.raised)}" width="${bw}" height="${H - B - y(t.raised)}" fill="#257de0"/><rect x="${x + bw + 2}" y="${y(t.resolved)}" width="${bw}" height="${H - B - y(t.resolved)}" fill="#f47230"/>${i % every === 0 ? `<text x="${x + bw}" y="${H - 6}" text-anchor="middle">${h(t.label)}</text>` : ""}`; }).join("")}</svg><p class="key"><i style="background:#257de0"></i>Raised <i style="background:#f47230"></i>Resolved</p>` : "";
  const rows = (d: Dim, limit = 12) => `<table><thead><tr><th>${DIM_TITLE[d]}</th><th>Raised</th>${a.compare ? "<th>Comparison</th>" : ""}<th>Resolved</th><th>Open</th><th>Past SLA</th><th>Within SLA</th><th>Median resolve</th></tr></thead><tbody>${a.by[d].slice(0, limit).map((r) => `<tr><td>${h(r.label)}</td><td>${r.cur.raised}</td>${a.compare ? `<td>${r.prev?.raised ?? 0}</td>` : ""}<td>${r.cur.resolved}</td><td>${r.cur.open}</td><td>${r.cur.overdue}</td><td>${show(r.cur.slaPct, "%")}</td><td>${fmtHours(r.cur.medianH)}</td></tr>`).join("")}</tbody></table>`;
  const monthName = monthLabel;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ticket performance report, ${h(a.rangeLabel)}</title><style>
:root{color-scheme:light}body{font:12px/1.5 -apple-system,"Segoe UI",Inter,sans-serif;color:#1f2937;background:#fff;margin:32px auto;max-width:980px;padding:0 24px}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:28px 0 8px;break-after:avoid}.meta{color:#6b7280;margin:4px 0 20px}
.k{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:#e5e7eb;border:1px solid #e5e7eb}.k div{background:#fff;padding:10px 12px}.k b{display:block;font-size:20px;font-weight:600}.k span{color:#6b7280}
table{border-collapse:collapse;width:100%}th{font-weight:600;border-bottom:1.5px solid #9ca3af;text-align:right;padding:5px 6px;font-size:11px}td{border-bottom:1px solid #eef0f3;text-align:right;padding:5px 6px;font-variant-numeric:tabular-nums}th:first-child,td:first-child{text-align:left}
.m{font-size:9.5px}.m td,.m th{padding:4px 3px}li{margin:0 0 6px}svg{width:100%;height:auto}svg text{font-size:10px;fill:#6b7280}.key i{display:inline-block;width:10px;height:10px;margin:0 5px 0 10px;vertical-align:-1px}
button{font:inherit;padding:7px 14px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:6px;cursor:pointer}@page{size:A4 landscape;margin:12mm}@media print{*{print-color-adjust:exact;-webkit-print-color-adjust:exact}table{break-inside:avoid}button{display:none}body{margin:0;padding:0;max-width:none}tr,.k div{break-inside:avoid}thead{display:table-header-group}}
</style></head><body><button onclick="${nonceScript}">Print or save as PDF</button>
<h1>Ticket performance report</h1><p class="meta">Physique 57 India. ${h(a.rangeLabel)}${a.compareLabel ? `, compared with ${h(a.compareLabel)}` : ""}. ${h(filterText)} Prepared for ${h(by)} on ${new Date(a.generatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}.</p>
<div class="k">${SUMMARY.map((s) => `<div><span>${h(s.label)}</span><b>${show(s.get(a.total.cur), s.unit)}</b><span>${a.total.prev ? `Comparison: ${show(s.get(a.total.prev), s.unit)}` : "&nbsp;"}</span></div>`).join("")}</div>
${a.findings.length ? `<h2>What stands out</h2><ul>${a.findings.map((f) => `<li><b>${h(f.title)}.</b> ${h(f.detail)}</li>`).join("")}</ul>` : ""}
<h2>Tickets raised and resolved by ${a.bucket}</h2>${chart}
<h2>Studios</h2>${rows("studio")}<h2>Departments</h2>${rows("department")}<h2>Top issues</h2>${rows("issue", 15)}<h2>Owners</h2>${rows("owner", 15)}
<h2>Month by month</h2><table class="m"><thead><tr><th>Measure</th>${a.months.columns.map((m) => `<th>${monthName(m)}</th>`).join("")}</tr></thead><tbody>${SUMMARY.map((s) => `<tr><td>${h(s.label)}</td>${a.months.total.map((m) => `<td>${show(s.get(m), s.unit)}</td>`).join("")}</tr>`).join("")}</tbody></table>
<h2>How these are counted</h2><ul>${SUMMARY.map((s) => `<li><b>${h(s.label)}:</b> ${h(s.note)}.</li>`).join("")}<li>Information-only and imported legacy tickets count as raised, but not in performance measures.</li></ul>
</body></html>`;
}
