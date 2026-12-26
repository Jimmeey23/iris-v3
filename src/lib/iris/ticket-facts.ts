/**
 * Everything a ticket knows, from wherever it was captured, as one grouped list: the intake
 * answers, the older form's answers, the "Label: value" lines of the description and the
 * facts IRIS read out of the text. Each fact appears once. Also says which people the
 * report talks about without naming. Pure.
 */
import type { Ticket } from "./sample-tickets";
import { descriptionBlocks, tidy } from "./description-format";
import { FIELDS, UNKNOWN } from "./intake-schema";

export const FACT_GROUPS = ["People", "When and where", "The issue", "Impact", "Done so far", "Membership and payment"] as const;
export type FactGroup = (typeof FACT_GROUPS)[number];
export type FactRow = { label: string; value: string };
/** The gap, and the label a note uses to fill it ("Members affected: Riya, Tara"). */
export type Unnamed = { gap: string; label: string };
const INSTRUCTOR: Unnamed = { gap: "instructor's name", label: "Instructor" };
const MEMBERS: Unnamed = { gap: "which members were affected", label: "Members affected" };
const FILLED = /^(Instructor|Members affected): +(\S.*)$/;

export type TicketFacts = {
  groups: Array<{ title: FactGroup; rows: FactRow[] }>;
  /** The report as it was typed, without the labelled lines. */
  words: string[];
  /** People the report mentions but nobody named. */
  unnamed: Unnamed[];
  /** Questions the reporter answered with "Don't know". */
  notKnown: string[];
};

const KEYS: Record<FactGroup, string> = {
  People:
    "reportedBy raisedByName trainer member affectedMembers affectedClient memberContact clientContact observedBy complaintWho staffInvolved personInvolved witnesses employeeName stakeholders housekeeperOnDuty evaluator clientsInClass companyName partnerName approver",
  "When and where":
    "when occurred sinceWhen recurrence studio area session sessionTime classFormat eventName eventDate eventTime classLocation currentSlot lastSeen lastCleaned lastInspection lastPestControl",
  "The issue": "",
  Impact:
    "memberImpact disruption impact classesAffected membersComplained complaintWhat verbatim sentiment clientAsk requestedOutcome injury injuryDetail medicalHelp riskNow businessImpact operationalImpact affectedUsers membersRequesting severity",
  "Done so far":
    "frontDeskSteps actionsTaken workaround vendorContacted vendorName expectedResolution membersInformed compensationOffered managerInformed managementInformed raisedWithTrainer trainerResponse responseGiven followUpPromised coverArranged firstAid victimSupport cctvChecked police photoTaken screenshot",
  "Membership and payment":
    "membershipType membershipOnAccount membershipId amount paymentAmount paymentMethod paymentReference transactionRef paymentDate refundRequested priceQuoted offerName expiryDate policyInQuestion",
};
const GROUP_OF = new Map(FACT_GROUPS.flatMap((g) => KEYS[g].split(" ").filter(Boolean).map((k) => [k, g] as const)));

/** Shown elsewhere on the page, or bookkeeping rather than an answer. */
const SKIP = new Set([
  "title", "summary", "issue", "description", "category", "subcategory", "priority", "patternKey", "intake", "agentDraft", "infoOnly",
  "sourceRef", "sourceLabel",
]);
const LABELS: Record<string, string> = {
  occurred: "When it happened",
  affectedClient: "Member",
  memberContact: "Member contact",
  clientContact: "Member contact",
  requestedOutcome: "Outcome wanted",
  additionalContext: "Additional context",
  paymentReference: "Payment reference",
  paymentAmount: "Amount (₹)",
  sessionTime: "Class time",
  classFormat: "Class format",
  operationalImpact: "Operational impact",
};
/** Labels that mean the same thing are one fact. */
const SAME: Record<string, string> = {
  client: "member", "affected client": "member", "affected member": "member", instructor: "trainer", "when it happened": "when", class: "session",
  since: "since when", "studio floor": "area", "area room": "area", format: "class format", "nature of the problem": "issue",
};

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const labelFor = (key: string) =>
  LABELS[key] ?? FIELDS[key]?.label.replace(/\?$/, "") ?? tidy(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase());
const KEY_BY_LABEL = new Map([
  ...Object.keys(LABELS).map((k) => [words(LABELS[k]), k] as const),
  ...Object.keys(FIELDS).map((k) => [words(FIELDS[k].label), k] as const),
]);

function groupFor(label: string, key?: string): FactGroup {
  const known = GROUP_OF.get(key ?? KEY_BY_LABEL.get(words(label)) ?? "");
  if (known) return known;
  if (/\b(member|client|trainer|instructor|staff|person|people|guest|sister|friend|contact|phone|email|reported by|raised by)\b/i.test(label) && !/\b(said|mood|wants|told|ship)\b/i.test(label)) return "People";
  if (/\b(amount|price|payment|paid|refund|package|pack|plan|membership|credits?|valid|expiry|invoice)\b/i.test(label)) return "Membership and payment";
  if (/\b(date|time|when|since|class|session|location|room|studio)\b/i.test(label)) return "When and where";
  if (/\b(impact|affect|complain)/i.test(label)) return "Impact";
  if (/\b(action|steps|workaround|resolution|informed|contacted|vendor)\b/i.test(label)) return "Done so far";
  return "The issue";
}

const EMPTY = /^(n\/?a|none given|not applicable|not specified|not provided|unknown|null|undefined|-+|–|—)?$/i;
function show(v: unknown): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.map(show).filter(Boolean).join(", ");
  if (v == null || typeof v === "object") return "";
  const s = tidy(String(v));
  if (EMPTY.test(s)) return "";
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return day ? new Date(Date.UTC(+day[1], +day[2] - 1, +day[3])).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : s;
}

const ROLE_THEN_NAME = /\b(?:[Ii]nstructor|[Tt]rainer|[Cc]oach) +([A-Z][a-z]{2,}(?: +[A-Z][a-z]{2,})?)/g;
const NOT_A_NAME = /^(Feedback|Behaviou?r|Conduct|Assessment|Substitution|Response|Name|Said|Was|Has|Had|And|The|Late|Punctuality|Hygiene|Availability|Focus|Forgot|Encouragement|Preferences?|Energy|Class|Studio|Barre|Issue|Complaint|Reported|Did|Not|Who|For|With|From|At|In|Is)\b/;

type Intake = {
  details?: Record<string, unknown>;
  when?: unknown;
  area?: unknown;
  classFormat?: unknown;
  trainer?: { name?: string } | null;
  session?: { name?: string; subtitle?: string } | null;
  member?: { name?: string } | null;
};

export function ticketFacts(
  t: Pick<Ticket, "description" | "collectedInfo" | "affectedClient" | "businessImpact" | "operationalImpact" | "title"> & { comments?: Array<{ content: string }> },
): TicketFacts {
  const info = (t.collectedInfo ?? {}) as Record<string, unknown>;
  const intake = (info.intake && typeof info.intake === "object" ? info.intake : {}) as Intake;
  const byGroup = new Map<FactGroup, FactRow[]>(FACT_GROUPS.map((g) => [g, []]));
  const labels = new Set<string>();
  const values = new Set<string>();
  const notKnown: string[] = [];

  const add = (label: string, raw: unknown, key?: string, onlyIfNew = false) => {
    const value = show(raw);
    const clean = label.replace(/\?$/, "").trim();
    if (!value || !clean) return;
    const id = SAME[words(clean)] ?? words(clean);
    if (labels.has(id)) return;
    if (value === UNKNOWN) {
      labels.add(id);
      notKnown.push(clean);
      return;
    }
    // Facts read out of the text often repeat an answer under another name.
    if (onlyIfNew && values.has(words(value))) return;
    labels.add(id);
    if (words(value).length > 3) values.add(words(value));
    byGroup.get(groupFor(clean, key))!.push({ label: clean, value });
  };

  // Names filled in later, straight from the details card. The newest one wins.
  for (const c of [...(t.comments ?? [])].reverse()) {
    const m = FILLED.exec(c.content.trim());
    if (m) add(m[1], m[2], m[1] === "Instructor" ? "trainer" : "affectedMembers");
  }
  add("Member", t.affectedClient ?? intake.member?.name, "member");
  add("Trainer", intake.trainer?.name, "trainer");
  add("Class", [intake.session?.name, intake.session?.subtitle].filter(Boolean).join(" · "), "session");
  add("When", intake.when, "when");
  add("Area", intake.area, "area");
  add("Class format", intake.classFormat, "classFormat");
  for (const [k, v] of Object.entries(intake.details ?? {})) add(labelFor(k), v, k);
  for (const [k, v] of Object.entries(info)) if (!k.startsWith("_") && !SKIP.has(k)) add(labelFor(k), v, k);
  add("Business impact", t.businessImpact, "businessImpact");
  add("Operational impact", t.operationalImpact, "operationalImpact");

  const said: string[] = [];
  for (const b of descriptionBlocks(t.description)) {
    if (b.kind === "text") said.push(...b.paragraphs);
    else if (b.kind === "chips") notKnown.push(...b.items.filter((x) => !notKnown.includes(x)));
    else if (b.heading === "Related open tickets") continue; // the Linked tickets card lists these
    else if (b.heading === "Member profile") {
      b.fields.forEach((f, i) => (f.label ? add(f.label, f.value) : byGroup.get("People")!.push({ label: i ? "Member profile" : "Member record", value: f.value })));
    } else for (const f of b.fields) add(f.label ?? "Note", f.value);
  }
  const ai = info._ai as { facts?: Array<{ label: string; value: string }> } | undefined;
  for (const f of ai?.facts ?? []) add(f.label, f.value, undefined, true);

  // Names that sit inside a sentence ("Instructor Meera got her own speaker") become a fact.
  const everything = [t.title, ...said, ...[...byGroup.values()].flat().map((r) => r.value)].join("\n");
  if (!labels.has("trainer")) {
    const names = [...new Set([...everything.matchAll(ROLE_THEN_NAME)].map((m) => m[1]).filter((n) => !NOT_A_NAME.test(n)))];
    if (names.length) {
      labels.add("trainer");
      byGroup.get("People")!.unshift({ label: "Instructor mentioned", value: names.join(", ") });
    }
  }

  const unnamed: Unnamed[] = [];
  if (!labels.has("trainer") && !labels.has("name of who raised it") && /\b(trainer|instructor|coach)\b/i.test(everything)) unnamed.push(INSTRUCTOR);
  const hit = [...byGroup.values()].flat().some((r) => /^(Affecting member experience|Have members complained)$/.test(r.label) && /^Yes/.test(r.value));
  const memberNamed = ["member", "who complained", "members affected", "member record"].some((l) => labels.has(l));
  if (!memberNamed && (hit || /\b(a|the|one|two|three|some|few|several) (members?|clients?)\b|\b(members?|clients?) (reported|complained|said|left|asked|was|were|is|has|had)\b/i.test(everything))) unnamed.push(MEMBERS);

  return {
    groups: FACT_GROUPS.map((title) => ({ title, rows: byGroup.get(title)! })).filter((g) => g.rows.length),
    words: said,
    unnamed,
    notKnown: notKnown.filter((x) => !(x === "Members affected" && unnamed.includes(MEMBERS))),
  };
}

/** "1. Check X\n2. Check Y" as steps; null when the text isn't a list. */
export function parseSteps(text: string | null | undefined): Array<{ lead: string | null; text: string }> | null {
  const lines = (text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const item = /^(?:\d+[.)]|[-*•–])\s+/;
  if (lines.length < 2 || lines.filter((l) => item.test(l)).length < lines.length * 0.6) return null;
  const steps: string[] = [];
  for (const l of lines) {
    if (item.test(l) || !steps.length) steps.push(l.replace(item, ""));
    else steps[steps.length - 1] += ` ${l}`; // a wrapped line belongs to the step above
  }
  return steps.map((s) => {
    const m = /^([^:.]{3,40}):\s+(\S.*)$/.exec(s);
    return m ? { lead: tidy(m[1]), text: tidy(m[2]) } : { lead: null, text: tidy(s) };
  });
}
