/**
 * Dates staff type in an update ("part arrives Friday", "calling her tomorrow"), as a
 * calendar day in studio time (yyyy-mm-dd). Pure.
 */
import { istDate } from "./when";

const DAY = 86_400_000;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const MAX_FOLLOW_UP_DAYS = 180;

const plus = (now: Date, days: number) => istDate(new Date(now.getTime() + days * DAY));

/** A real calendar day from today up to six months out, or null. */
export function validFollowUp(v: unknown, now: Date = new Date()): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  return v >= istDate(now) && v <= plus(now, MAX_FOLLOW_UP_DAYS) ? v : null;
}

/** The next date mentioned in the text, or null. Past mentions ("came on Monday") are ignored. */
export function parseFollowUp(text: string, now: Date = new Date()): string | null {
  const t = text.toLowerCase();
  if (/\bday after tomorrow\b/.test(t)) return plus(now, 2);
  if (/\b(tomorrow|tmrw|tmr|tomo)\b/.test(t)) return plus(now, 1);
  const inN = /\b(?:in|within|after|another|next)\s+(\d{1,2}|a|one|two|three|four|five)\s*(day|week)s?\b/.exec(t);
  if (inN) {
    const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    const n = words[inN[1]] ?? Number(inN[1]);
    return validFollowUp(plus(now, n * (inN[2] === "week" ? 7 : 1)), now);
  }
  const month = `(${MONTHS.join("|")})[a-z]*`;
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}\\b`).exec(t);
  const md = dm ? null : new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t);
  const dayN = dm ? Number(dm[1]) : md ? Number(md[2]) : 0;
  const mon = dm ? dm[2] : md ? md[1] : null;
  if (mon && dayN) {
    const year = Number(istDate(now).slice(0, 4));
    for (const y of [year, year + 1]) {
      const v = validFollowUp(`${y}-${String(MONTHS.indexOf(mon) + 1).padStart(2, "0")}-${String(dayN).padStart(2, "0")}`, now);
      if (v) return v;
    }
    return null;
  }
  const today = new Date(`${istDate(now)}T00:00:00Z`).getUTCDay();
  const re = /\b(?:(last|since|came|visited|was here|done|fixed|called)\s+(?:on\s+)?)?(?:(?:on|by|this|next|coming)\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    if (m[1]) continue;
    const ahead = (DAYS.indexOf(m[2].slice(0, 3)) - today + 7) % 7;
    return plus(now, ahead === 0 ? 7 : ahead);
  }
  if (/\bnext week\b/.test(t)) return plus(now, 7);
  if (/\b(tonight|later today|by (?:today|evening|eod)|end of (?:the )?day)\b/.test(t)) return plus(now, 0);
  return null;
}

/** "today", "tomorrow", "Fri 2 Jan". */
export function followUpLabel(day: string, now: Date = new Date()): string {
  const today = istDate(now);
  if (day === today) return "today";
  if (day === plus(now, 1)) return "tomorrow";
  if (day === plus(now, -1)) return "yesterday";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
