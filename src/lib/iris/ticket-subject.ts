/**
 * What a ticket is about, in one word ("AC", "Bike 8", "Shower"), read from its text.
 * Shared by the "already reported?" check and the pattern alerts so both agree on
 * whether two reports describe the same thing. Pure.
 */
import { matchArea, normalizeText } from "./aliases";

export type Subject = { key: string; label: string; number: number | null };

/** Physical things only: two members reporting the same broken shower are one issue. */
const SUBJECTS: Array<{ key: string; label: string; re: RegExp; numbered?: boolean }> = [
  { key: "bike", label: "Bike", re: /\bbikes?\b(?:\s*(?:no|number|#)?\.?\s*#?(\d{1,2})\b)?/, numbered: true },
  { key: "mic", label: "Mic", re: /\b(?:mic|mike|microphone|headset)s?\b(?:\s*(?:no|number|#)?\.?\s*#?(\d{1,2})\b)?/, numbered: true },
  { key: "ac", label: "AC", re: /\b(?:air conditioning|air conditioner|hvac|ac)\b/ },
  { key: "sound", label: "Sound system", re: /\b(?:sound system|speakers?|amplifier|music system|audio system)\b/ },
  { key: "shower", label: "Shower", re: /\bshowers?\b/ },
  { key: "locker", label: "Locker", re: /\blockers?\b(?!\s*room)/ },
  { key: "wifi", label: "Wi-Fi", re: /\b(?:wifi|wi-fi|internet)\b/ },
  { key: "lights", label: "Lights", re: /\b(?:lights?|lighting|bulbs?|tubelight)\b/ },
  { key: "leak", label: "Water leak", re: /\b(?:leak|leaks|leaking|leakage|seepage)\b/ },
  { key: "flush", label: "Toilet", re: /\b(?:flush|toilet seat|wc)\b/ },
  { key: "water", label: "Water dispenser", re: /\bwater (?:dispenser|cooler|filter|machine)\b/ },
  { key: "door", label: "Door", re: /\b(?:doors?|door lock)\b/ },
  { key: "mirror", label: "Mirror", re: /\bmirrors?\b/ },
  { key: "laptop", label: "Laptop", re: /\b(?:laptop|desktop computer)s?\b/ },
  { key: "printer", label: "Printer", re: /\bprinters?\b/ },
  { key: "hairdryer", label: "Hair dryer", re: /\bhair ?dr[yi]ers?\b/ },
];

/** The first subject named in the title, else in the body. */
export function subjectOf(title: string, body = ""): Subject | null {
  for (const raw of [title, body]) {
    const t = normalizeText(raw);
    if (!t) continue;
    let best: { at: number; s: Subject } | null = null;
    for (const d of SUBJECTS) {
      const m = d.re.exec(t);
      if (!m) continue;
      const number = d.numbered && m[1] ? Number(m[1]) : null;
      if (!best || m.index < best.at) best = { at: m.index, s: { key: d.key, label: number ? `${d.label} ${number}` : d.label, number } };
    }
    if (best) return best.s;
  }
  return null;
}

/** Same thing? A numbered item ("bike 8") only differs from another number, not from "a bike". */
export function sameSubject(a: Subject | null, b: Subject | null): boolean {
  if (!a || !b || a.key !== b.key) return false;
  return a.number === null || b.number === null || a.number === b.number;
}

/** Room the ticket is about: the "Studio: X · Room" line the intake writes, else named in the title. */
export function areaOf(t: { title: string; description?: string; studioCode?: string | null }): string | null {
  const line = /^\W*Studio:\s*[^·\n]+·\s*([^\n]+)$/m.exec(t.description ?? "")?.[1]?.trim();
  return line || matchArea(t.title, t.studioCode);
}
