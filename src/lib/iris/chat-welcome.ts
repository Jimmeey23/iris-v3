import { ALL_TICKETS } from "./sample-tickets";
import { STUDIO_MAP } from "./types";
import { matchArea, matchFormat, matchStudio, matchTrainer, matchWhen } from "./aliases";
import { EMPLOYEES, DEPT_MAP } from "./types";
import { detailsFromText } from "./intake-details";

// ── Live context: fields recognised while the user types ─────────────────────

const CATEGORY_KEYWORDS: Array<[string, RegExp]> = [
  ["Facilities", /\b(ac|a\/c|aircon|air ?con|leak|water|light|power|electric|toilet|washroom|clean|smell|mirror|floor|barre)\b/i],
  ["Equipment", /\b(bike|pedal|saddle|cycle|powercycle|mic|microphone|speaker|sound|amp|machine|equipment|band|mat)\b/i],
  ["Billing & Payments", /\b(payment|paid|charged|refund|deducted|invoice|card|upi|pos|billing|price)\b/i],
  ["Membership & Credits", /\b(credit|credits|membership|freeze|renew|package|pack|expiry|expire)\b/i],
  ["Bookings & Classes", /\b(booking|booked|class|waitlist|cancel|cancellation|schedule|late|capacity)\b/i],
  ["Trainer", /\b(trainer|instructor|coach|teacher)\b/i],
  ["Technology", /\b(momence|app|wifi|wi-fi|internet|login|website|system|sync)\b/i],
  ["Health & Safety", /\b(injury|injured|hurt|fell|faint|collapsed|bleeding|first aid|ambulance|unsafe)\b/i],
  ["Client Experience", /\b(complain|complaint|rude|unhappy|feedback|review|angry)\b/i],
];

export type LiveField = { key: string; label: string; value: string };

const CATEGORY_DEPT: Record<string, string> = {
  Facilities: "FAC", Equipment: "OPS", "Billing & Payments": "PAY", "Membership & Credits": "MEM",
  "Bookings & Classes": "SCH", Trainer: "TRN", Technology: "ITS", "Health & Safety": "OPS", "Client Experience": "SCS",
};
/** Known sub-categories from ticket history, longest first (cached per data load). */
let subcatCache: { n: number; list: Array<{ name: string; dept: string | null }> } | null = null;
function SUBCATS() {
  if (subcatCache && subcatCache.n === ALL_TICKETS.length) return subcatCache.list;
  const m = new Map<string, string | null>();
  for (const t of ALL_TICKETS) if (t.subcategory && !m.has(t.subcategory)) m.set(t.subcategory, t.departmentCode ?? null);
  const list = [...m.entries()].map(([name, dept]) => ({ name, dept })).sort((a, b) => b.name.length - a.name.length);
  subcatCache = { n: ALL_TICKETS.length, list };
  return list;
}

export function detectLiveContext(text: string): LiveField[] {
  const raw = text.trim();
  if (raw.length < 3) return [];
  const out: LiveField[] = [];
  const studio = matchStudio(raw);
  if (studio) out.push({ key: "studio", label: "Studio", value: STUDIO_MAP[studio]?.name?.split(",")[0] ?? studio });
  const area = matchArea(raw, studio);
  if (area) out.push({ key: "location", label: "Location", value: area });
  const cat = CATEGORY_KEYWORDS.find(([, re]) => re.test(raw));
  if (cat) out.push({ key: "category", label: "Category", value: cat[0] });
  if (/\b(urgent|asap|emergency|immediately|injur|bleed|collapsed|fire|smoke|flood)/i.test(raw)) {
    out.push({ key: "priority", label: "Priority", value: "Urgent" });
  }
  const client = /\b(?:client|member|customer)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/.exec(raw)?.[1];
  if (client) out.push({ key: "affectedClient", label: "Client", value: client });
  if (/\b(again|recurring|keeps|every time|still|repeatedly)\b/i.test(raw)) out.push({ key: "recurrence", label: "Pattern", value: "Recurring" });

  const trainer = matchTrainer(raw, EMPLOYEES.filter((e) => e.departmentCode === "TRN").map((e) => e.name));
  if (trainer) out.push({ key: "trainer", label: "Trainer", value: trainer });
  const format = matchFormat(raw);
  if (format) out.push({ key: "class", label: "Class", value: format });
  const when = matchWhen(raw);
  if (when) out.push({ key: "date", label: "Date", value: when.replace(/^\w/, (c) => c.toUpperCase()) });
  const membership = /\b(\d+\s*-?\s*class(es)?\s*pack|annual|monthly|quarterly|unlimited|newcomer|intro offer|membership|package|credits?)\b/i.exec(raw)?.[0];
  if (membership) out.push({ key: "membership", label: "Membership", value: membership.toLowerCase() });
  // Sub-category: the longest known sub-category name the text mentions.
  const lower = raw.toLowerCase();
  const sub = SUBCATS().find((x) => x.name.length > 4 && lower.includes(x.name.toLowerCase()));
  if (sub) {
    out.push({ key: "subcategory", label: "Sub-category", value: sub.name });
    if (sub.dept && DEPT_MAP[sub.dept]) out.push({ key: "department", label: "Department", value: DEPT_MAP[sub.dept].name });
  } else if (cat) {
    const dept = CATEGORY_DEPT[cat[0]];
    if (dept && DEPT_MAP[dept]) out.push({ key: "department", label: "Department", value: DEPT_MAP[dept].name });
  }
  const time = /\b(\d{1,2}(?::\d{2})?\s?(?:am|pm)|\d{1,2}:\d{2}|morning|afternoon|evening|night)\b/i.exec(raw)?.[1];
  if (time) out.push({ key: "time", label: "Time", value: time.toLowerCase() });
  const equipment = /\b(bike\s?#?\d+|bike|mic(?:rophone)?|speaker|ac|a\/c|aircon|reformer|mat|barre|locker|shower|projector|tv|screen|wifi|pos|card machine)\b/i.exec(raw)?.[1];
  if (equipment) out.push({ key: "equipment", label: "Equipment", value: equipment.replace(/^\w/, (c) => c.toUpperCase()) });
  const contact = /(\+?\d[\d\s-]{8,}\d)|([\w.+-]+@[\w-]+\.[\w.]+)/.exec(raw)?.[0];
  if (contact) out.push({ key: "contact", label: "Contact", value: contact.trim() });
  const amount = /(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d+)?)|\b([\d,]+)\s?(?:rs|rupees|inr)\b/i.exec(raw);
  if (amount) out.push({ key: "amount", label: "Amount", value: `₹${amount[1] ?? amount[2]}` });
  if (/\b(injur|hurt|sprain|bleed|fell|fainted|pain)/i.test(raw)) out.push({ key: "injury", label: "Injury", value: "Reported" });
  const ask = /\b(wants?|asking for|requested|requests|would like)\s+(?:a\s+|an\s+|the\s+)?(refund|credit|replacement|call ?back|extension|freeze|apology|transfer|cancellation)\b/i.exec(raw)?.[2];
  if (ask) out.push({ key: "clientAsk", label: "Client ask", value: ask.toLowerCase() });
  const mood = detailsFromText(raw).sentiment;
  if (mood) out.push({ key: "mood", label: "Mood", value: mood });
  return out;
}
