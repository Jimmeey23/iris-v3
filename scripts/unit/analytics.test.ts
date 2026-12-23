import { describe, expect, it } from "bun:test";
import { computeAnalytics, drill, metrics, quantile, reopenMap } from "../../src/lib/analytics/compute";
import { buckets, compareRange, dayStart, istDay, monthColumns, monthLabel, presetRange, weekStart } from "../../src/lib/analytics/period";
import { NO_FILTERS, type Dim, type Fact, type Query, type Slice } from "../../src/lib/analytics/types";
import { buildXlsx } from "../../src/lib/server/xlsx";

const NOW = Date.parse("2026-12-23T04:00:00Z"); // Wed 23 Dec 2026, 9:30am IST
const H = 3_600_000, D = 24 * H;
const at = (day: string, hour = 10) => dayStart(day) + hour * H;
let n = 0;
const fact = (over: Partial<Fact> = {}): Fact => {
  n++;
  return {
    id: `t${n}`, ref: `P57-${n}`, title: "x", category: "Scheduling", subcategory: "Time Change", priority: "P2", status: "open", studio: "KH", department: "OPS", owner: "e1", source: "email",
    createdAt: at("2026-11-10"), doneAt: null, respondedAt: null, responseDue: null, resolutionDue: null, slaPaused: false, escalation: 0, infoOnly: false, legacy: false,
    member: null, memberId: null, asset: null, sentiment: null, hasResolution: true, safetyWords: false, ...over,
  };
};
const query = (over: Partial<Query> = {}): Query => {
  const range = presetRange("last_month", NOW);
  return { preset: "last_month", range, compareId: "previous", compare: compareRange(range, "previous"), filters: NO_FILTERS, now: NOW, ...over };
};
const NAMES = { studios: { KH: "Kwality House, Kemps Corner", SHQ: "Supreme HQ, Bandra" }, departments: { OPS: "Operations" }, owners: { e1: "Asha", e2: "Ravi" }, capacity: { e1: 2, e2: 20 } };

describe("Periods", () => {
  it("defaults to the last complete month and compares with the month before", () => {
    expect(presetRange("last_month", NOW)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(compareRange({ from: "2026-11-01", to: "2026-11-30" }, "previous")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(compareRange({ from: "2026-11-01", to: "2026-11-30" }, "last_year")).toEqual({ from: "2025-11-01", to: "2025-11-30" });
  });
  it("runs weeks Wednesday to Tuesday", () => {
    expect(weekStart("2026-12-22")).toBe("2026-12-16");
    expect(presetRange("last_week", NOW)).toEqual({ from: "2026-12-16", to: "2026-12-22" });
  });
  it("compares month to date with the same days", () => {
    expect(compareRange({ from: "2026-12-01", to: "2026-12-23" }, "previous")).toEqual({ from: "2026-11-01", to: "2026-11-23" });
    expect(compareRange({ from: "2027-03-01", to: "2027-03-31" }, "previous")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });
  it("uses the IST calendar day", () => {
    expect(istDay(Date.parse("2026-11-30T19:00:00Z"))).toBe("2026-12-01");
  });
  it("puts the same month of two years side by side across 14 months", () => {
    const c = monthColumns("2026-11");
    expect(c).toHaveLength(14);
    expect(c.slice(0, 5).map(monthLabel)).toEqual(["Nov-2025", "Nov-2026", "Oct-2025", "Oct-2026", "Sep-2026"]);
    expect(new Set(c).size).toBe(14);
  });
  it("covers a range once, marking part periods", () => {
    const b = buckets({ from: "2026-11-01", to: "2026-11-30" }, "week");
    expect(b[0].from).toBe("2026-11-01");
    expect(b[0].partial).toBe(true);
    expect(b[b.length - 1].to).toBe("2026-11-30");
  });
});

describe("Measures", () => {
  const r = { from: "2026-11-01", to: "2026-11-30" };
  const m = (xs: Fact[], reopens: Array<{ id: string; at: number }> = []) => metrics(xs, r, NOW, reopenMap(reopens));
  it("counts a ticket still open past its target as late, not as missing", () => {
    const due = at("2026-11-12");
    const x = m([fact({ resolutionDue: due, doneAt: due - H, status: "resolved" }), fact({ resolutionDue: due, doneAt: due + H, status: "resolved" }), fact({ resolutionDue: due })]);
    expect([x.slaDue, x.slaMet, x.slaPct]).toEqual([3, 1, 33.3]);
    expect([x.open, x.overdue]).toEqual([1, 1]);
  });
  it("judges backlog at the end of the period", () => {
    const x = m([fact({ createdAt: at("2026-10-20"), doneAt: at("2026-12-05"), status: "closed" }), fact({ createdAt: at("2026-12-02") })]);
    expect([x.raised, x.resolved, x.open]).toEqual([0, 0, 1]);
  });
  it("leaves information-only and imported tickets out of performance", () => {
    const done = { doneAt: at("2026-11-11"), status: "closed", resolutionDue: at("2026-11-10", 11) };
    const x = m([fact({ infoOnly: true, ...done }), fact({ legacy: true, ...done }), fact(done)]);
    expect([x.raised, x.resolved, x.slaDue]).toEqual([3, 1, 1]);
  });
  it("treats closing as a reply, and reopens as events", () => {
    const f = fact({ responseDue: at("2026-11-10", 14), doneAt: at("2026-11-10", 12), status: "closed" });
    const x = m([f], [{ id: f.id, at: at("2026-11-20") }, { id: f.id, at: at("2026-12-20") }]);
    expect([x.respDue, x.respPct, x.reopened, x.reopenPct]).toEqual([1, 100, 1, 100]);
  });
  it("returns no percentage or time when there is nothing to measure", () => {
    const x = m([]);
    expect([x.slaPct, x.respPct, x.medianH, x.reopenPct]).toEqual([null, null, null, null]);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });
});

describe("The page and its drill-downs agree", () => {
  n = 0;
  const xs: Fact[] = [];
  for (let i = 0; i < 240; i++) {
    const c = at("2025-09-15") + i * 1.9 * D;
    const due = c + (1 + (i % 5)) * D;
    const done = i % 7 === 0 ? null : c + ((i * 37) % 200) * H;
    xs.push(fact({
      createdAt: c, resolutionDue: due, responseDue: c + 4 * H, respondedAt: i % 4 ? c + (i % 9) * H : null, doneAt: done !== null && done < NOW ? done : null, status: done !== null && done < NOW ? "closed" : "open",
      studio: i % 11 === 0 ? null : i % 2 ? "KH" : "SHQ", owner: i % 13 === 0 ? null : i % 3 ? "e1" : "e2", priority: `P${i % 4}`, escalation: i % 10 === 0 ? 1 : 0, infoOnly: i % 17 === 0, legacy: i % 19 === 0,
      subcategory: i % 12 === 0 ? null : i % 5 ? "Time Change" : "Level Change", memberId: i % 6 === 0 ? "mum:1" : null, member: "Priya", asset: i % 8 === 0 ? "Bike #4" : null,
    }));
  }
  const reopens = xs.filter((x, i) => x.doneAt && i % 15 === 0).map((x) => ({ id: x.id, at: x.doneAt! + H }));
  for (const [name, q] of [["last month", query()], ["12 months", query({ preset: "last_12_months", range: presetRange("last_12_months", NOW), compare: null })], ["this month", query({ range: presetRange("this_month", NOW) })]] as Array<[string, Query]>) {
    it(`for ${name}`, () => {
      const a = computeAnalytics(xs, reopens, q, NAMES);
      const count = (s: Slice, w: Partial<Record<Dim, string>> = {}) => drill(xs, reopens, q, s, w).length;
      const t = a.total.cur;
      expect(count("raised")).toBe(t.raised);
      expect(count("resolved")).toBe(t.resolved);
      expect(count("open")).toBe(t.open);
      expect(count("overdue")).toBe(t.overdue);
      expect(count("sla_missed")).toBe(t.slaDue - t.slaMet);
      expect(count("resp_missed")).toBe(t.respDue - t.respMet);
      expect(count("escalated")).toBe(t.escalated);
      expect(count("reopened")).toBe(t.reopened);
      for (const d of Object.keys(a.by) as Dim[]) {
        expect(a.by[d].reduce((s, r) => s + r.cur.raised, 0)).toBe(t.raised);
        expect(a.by[d].reduce((s, r) => s + r.cur.open, 0)).toBe(t.open);
        for (const r of a.by[d]) expect(count("raised", { [d]: r.key })).toBe(r.cur.raised);
      }
      expect(a.trend.reduce((s, b) => s + b.raised, 0)).toBe(t.raised);
      expect(a.trend.reduce((s, b) => s + b.resolved, 0)).toBe(t.resolved);
      expect(a.trend[a.trend.length - 1].open).toBe(t.open);
      expect(a.heatmap.flat().reduce((x, y) => x + y, 0)).toBe(t.raised);
      expect(a.ageing.reduce((s, b) => s + b.total, 0)).toBe(t.open);
      for (const x of a.quality) expect(count(x.id)).toBe(x.count);
      for (const f of a.findings) expect(count(f.slice, f.dim && f.value ? { [f.dim]: f.value } : {})).toBeGreaterThan(0);
    });
  }
  it("applies filters everywhere", () => {
    const a = computeAnalytics(xs, reopens, query({ filters: { ...NO_FILTERS, studios: ["KH"] } }), NAMES);
    expect(a.by.studio.map((r) => r.key)).toEqual(["KH"]);
    expect(a.months.byStudio.map((r) => r.label)).toEqual(["Kwality House"]);
  });
});

describe("Findings", () => {
  it("says nothing about tiny samples", () => {
    const a = computeAnalytics([fact({ createdAt: at("2026-11-03"), doneAt: at("2026-11-04"), status: "closed" })], [], query(), NAMES);
    expect(a.findings).toEqual([]);
  });
  it("puts safety reports closed as information first", () => {
    const a = computeAnalytics([fact({ infoOnly: true, safetyWords: true, doneAt: at("2026-11-10"), status: "closed" })], [], query(), NAMES);
    expect(a.findings[0].slice).toBe("safety_closed");
  });
});

describe("Excel file", () => {
  it("is a zip that starts with the content types and escapes text", () => {
    const b = buildXlsx([{ name: "A/B", rows: [["Name", { date: "2026-11-01", format: "month" }], ["<x> & y", 3]] }]);
    expect(b.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    expect(b.includes(Buffer.from("[Content_Types].xml"))).toBe(true);
  });
});
