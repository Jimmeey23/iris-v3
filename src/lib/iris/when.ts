/**
 * "Today" is only true on the day it is typed. These helpers pin relative dates to a real one
 * when a ticket is filed: "Today" becomes "Today (23 Dec 2026)".
 */
const TZ = "Asia/Kolkata";
const DAY = 86_400_000;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const fmt = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
/** yyyy-mm-dd in studio time (toISOString() is UTC, which is yesterday until 5:30am IST). */
export const istDate = (d: Date = new Date()) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const istWeekday = (d: Date) => WEEKDAYS.indexOf(d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }).toLowerCase());

export function pinWhen(when: string | null | undefined, now: Date = new Date()): string {
  const w = (when ?? "").trim();
  if (!w || /\d{4}/.test(w) || /\b\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(w)) return w;
  const t = w.toLowerCase();
  const on = (daysAgo: number) => `${w} (${fmt(new Date(now.getTime() - daysAgo * DAY))})`;
  if (/\bday before yesterday\b/.test(t)) return on(2);
  if (/\b(yesterday|last (night|evening))\b/.test(t)) return on(1);
  if (/\btomorrow\b/.test(t)) return on(-1);
  if (/\b(today|tonight|just now|this (morning|afternoon|evening))\b/.test(t)) return on(0);
  if (/\blast week\b/.test(t)) return `${w} (week before ${fmt(now)})`;
  if (/\b(this week|ongoing|recurring)\b/.test(t)) return `${w} (as of ${fmt(now)})`;
  const m = t.match(/\b(sun|mon|tue|wed|thu|fri|sat)(day|sday|nesday|rsday|urday)?\b/);
  if (m) return on((istWeekday(now) - WEEKDAYS.indexOf(m[1]) + 7) % 7);
  return w;
}
