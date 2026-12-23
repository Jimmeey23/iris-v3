/**
 * Reporting periods in studio time (IST, fixed UTC+05:30). Dates are inclusive yyyy-mm-dd.
 * The business week runs Wednesday to Tuesday.
 */
const IST_MS = 330 * 60_000;
export const DAY_MS = 86_400_000;

export type DateRange = { from: string; to: string };
export type PresetId = "last_month" | "this_month" | "last_week" | "last_30" | "last_90" | "last_quarter" | "last_12_months" | "custom";
export type CompareId = "previous" | "last_year" | "none";
export type Bucket = "day" | "week" | "month";

export const PRESETS: Array<{ id: PresetId; label: string }> = [
  { id: "last_month", label: "Last complete month" },
  { id: "this_month", label: "This month to date" },
  { id: "last_week", label: "Last complete week (Wed-Tue)" },
  { id: "last_30", label: "Last 30 days" },
  { id: "last_90", label: "Last 90 days" },
  { id: "last_quarter", label: "Last complete quarter" },
  { id: "last_12_months", label: "Last 12 complete months" },
  { id: "custom", label: "Custom dates" },
];

const pad = (n: number) => String(n).padStart(2, "0");
/** IST calendar date of an instant. */
export const istDay = (ms: number): string => new Date(ms + IST_MS).toISOString().slice(0, 10);
export const istHour = (ms: number): number => new Date(ms + IST_MS).getUTCHours();
/** 0 = Sunday. */
export const weekdayOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
/** The instant an IST day starts. */
export const dayStart = (day: string): number => Date.parse(`${day}T00:00:00Z`) - IST_MS;
/** The first instant after an IST day. */
export const dayEnd = (day: string): number => dayStart(day) + DAY_MS;
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysIn = (r: DateRange): number => Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY_MS) + 1;

export const monthOf = (day: string): string => day.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}
export const monthRange = (month: string): DateRange => ({ from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Nov-2026" */
export const monthLabel = (month: string): string => `${MON[Number(month.slice(5, 7)) - 1]}-${month.slice(0, 4)}`;
export const dayLabel = (day: string): string => `${Number(day.slice(8, 10))} ${MON[Number(day.slice(5, 7)) - 1]}`;
export const rangeLabel = (r: DateRange): string => {
  if (r.from.endsWith("-01") && r.to === monthRange(monthOf(r.from)).to) return monthLabel(monthOf(r.from));
  return `${dayLabel(r.from)} ${r.from.slice(0, 4)} to ${dayLabel(r.to)} ${r.to.slice(0, 4)}`;
};
/** Wednesday that starts the business week containing `day`. */
export const weekStart = (day: string): string => addDays(day, -((weekdayOf(day) - 3 + 7) % 7));

export const lastCompleteMonth = (now: number): string => addMonths(monthOf(istDay(now)), -1);

export function presetRange(id: PresetId, now: number, custom?: DateRange): DateRange {
  const today = istDay(now);
  const lastMonth = lastCompleteMonth(now);
  switch (id) {
    case "this_month": return { from: `${monthOf(today)}-01`, to: today };
    case "last_week": { const s = addDays(weekStart(today), -7); return { from: s, to: addDays(s, 6) }; }
    case "last_30": return { from: addDays(today, -29), to: today };
    case "last_90": return { from: addDays(today, -89), to: today };
    case "last_quarter": {
      const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
      const start = addMonths(`${today.slice(0, 4)}-${pad(q * 3 + 1)}`, -3);
      return { from: `${start}-01`, to: monthRange(addMonths(start, 2)).to };
    }
    case "last_12_months": return { from: `${addMonths(lastMonth, -11)}-01`, to: monthRange(lastMonth).to };
    case "custom": if (custom && custom.from <= custom.to) return custom; return monthRange(lastMonth);
    default: return monthRange(lastMonth);
  }
}

const isWholeMonths = (r: DateRange) => r.from.endsWith("-01") && r.to === monthRange(monthOf(r.to)).to;
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const clampDay = (month: string, dom: number) => { const last = Number(monthRange(month).to.slice(8, 10)); return `${month}-${pad(Math.min(dom, last))}`; };

/** The period to compare with. Whole months compare with whole months; month-to-date with the same days. */
export function compareRange(r: DateRange, id: CompareId): DateRange | null {
  if (id === "none") return null;
  if (id === "last_year") {
    const shift = (d: string) => clampDay(addMonths(monthOf(d), -12), Number(d.slice(8, 10)));
    return isWholeMonths(r) ? { from: `${addMonths(monthOf(r.from), -12)}-01`, to: monthRange(addMonths(monthOf(r.to), -12)).to } : { from: shift(r.from), to: shift(r.to) };
  }
  if (isWholeMonths(r)) {
    const n = monthsBetween(monthOf(r.from), monthOf(r.to)) + 1;
    return { from: `${addMonths(monthOf(r.from), -n)}-01`, to: monthRange(addMonths(monthOf(r.to), -n)).to };
  }
  if (r.from.endsWith("-01") && monthOf(r.from) === monthOf(r.to)) {
    const prev = addMonths(monthOf(r.from), -1);
    return { from: `${prev}-01`, to: clampDay(prev, Number(r.to.slice(8, 10))) };
  }
  const n = daysIn(r);
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
}

export const bucketFor = (r: DateRange): Bucket => (daysIn(r) <= 45 ? "day" : daysIn(r) <= 200 ? "week" : "month");

export function buckets(r: DateRange, b: Bucket): Array<DateRange & { label: string; partial: boolean }> {
  const out: Array<DateRange & { label: string; partial: boolean }> = [];
  let cur = b === "day" ? r.from : b === "week" ? weekStart(r.from) : `${monthOf(r.from)}-01`;
  while (cur <= r.to) {
    const end = b === "day" ? cur : b === "week" ? addDays(cur, 6) : monthRange(monthOf(cur)).to;
    const from = cur < r.from ? r.from : cur, to = end > r.to ? r.to : end;
    out.push({ from, to, label: b === "month" ? monthLabel(monthOf(cur)) : dayLabel(from), partial: from !== cur || to !== end });
    cur = addDays(end, 1);
  }
  return out;
}

/**
 * The 14 months ending at `last`, newest first with the same calendar month of different
 * years side by side: Nov-2025, Nov-2026, Oct-2025, Oct-2026, Sep-2026, Aug-2026 ...
 */
export function monthColumns(last: string, count = 14): string[] {
  const all = Array.from({ length: count }, (_, i) => addMonths(last, -i));
  const out: string[] = [];
  for (const m of all) {
    if (out.includes(m)) continue;
    const same = all.filter((x) => x.slice(5) === m.slice(5)).sort();
    out.push(...same);
  }
  return out;
}
