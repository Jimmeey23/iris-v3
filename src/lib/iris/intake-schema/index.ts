import { FIELDS, UNKNOWN, isSpecial, type FieldDef } from "./fields";
import { DISRUPTION, MEMBERS_AFFECTED, isVague, memberDetailGaps, membersImpacted, severalMembers } from "./member-detail";
import { specFor } from "./specs";

export { FIELDS, UNKNOWN, isSpecial, SPECIAL_KEYS } from "./fields";
export type { FieldDef, FieldKind, SpecialKey } from "./fields";
export { memberDetailGaps, isVague } from "./member-detail";
export { SPECS, specFor, resolveSpec, normName, type SpecSource } from "./specs";

export type SpecField = FieldDef & { required: boolean };

/** Minimal view of intake state the schema needs (keeps this module UI-free). */
export type SchemaState = {
  category: string | null;
  subcategory: string | null;
  studioCode?: string | null;
  area?: string | null;
  member?: unknown;
  trainer?: unknown;
  session?: unknown;
  when?: string | null;
  details?: Record<string, string | undefined>;
  /** Fields the AI picked for a report whose subcategory has no spec; only used for that exact pick. */
  aiFields?: AiFields | null;
};

export type AiFields = { category: string; subcategory: string | null; keys: string[] };

/** The AI's field picks apply only while the reporter keeps the AI's category. */
export const aiKeysFor = (s: Pick<SchemaState, "category" | "subcategory" | "aiFields">) =>
  s.aiFields && s.aiFields.category === s.category && s.aiFields.subcategory === s.subcategory ? s.aiFields.keys : null;

/** Max fields the AI may add, so an AI-built form stays short. */
export const MAX_AI_FIELDS = 5;

/** Keep AI-picked keys that exist in the library and aren't pickers. */
export function cleanAiFields(keys: string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const k of keys ?? []) {
    if (FIELDS[k] && !isSpecial(k) && !out.includes(k)) out.push(k);
    if (out.length >= MAX_AI_FIELDS) break;
  }
  return out;
}

const specialValue = (s: SchemaState, key: string): string => {
  switch (key) {
    case "studio": return s.studioCode ?? "";
    case "area": return s.area ?? "";
    case "member": return s.member ? "set" : s.details?.member ?? "";
    case "trainer": return s.trainer ? "set" : s.details?.trainer ?? "";
    case "session": return s.session ? "set" : s.details?.session ?? "";
    case "when": return s.when ?? "";
    default: return "";
  }
};

export const answerOf = (s: SchemaState, key: string): string =>
  (isSpecial(key) ? specialValue(s, key) : s.details?.[key] ?? "").trim();

const bare = (raw: string) => raw.replace(/^\?/, "");
/** Any spec that asks about impact also asks who was affected, and how badly. */
function withMemberDetail(spec: string[]): string[] {
  const out: string[] = [];
  const push = (raw: string) => { if (!out.some((x) => bare(x) === bare(raw))) out.push(raw); };
  for (const raw of spec) {
    push(raw);
    if (bare(raw) === "impact" || bare(raw) === "memberImpact") push("affectedMembers");
    if (bare(raw) === "memberImpact") push("disruption");
    if (bare(raw) === "membersComplained") push("complaintWho");
  }
  return out;
}

/** The fields to show for this report, in order, with conditionals resolved. */
export function fieldsFor(s: SchemaState): SpecField[] {
  const spec = withMemberDetail(specFor(s.category, s.subcategory, aiKeysFor(s)));
  const asks = (key: string) => spec.some((raw) => bare(raw) === key);
  // Only answers this report still asks for count, not ones left over from another category.
  const d = { memberImpact: asks("memberImpact") ? answerOf(s, "memberImpact") : "", impact: asks("impact") ? answerOf(s, "impact") : "" };
  const oneClient = d.impact === "One client";
  const needMembers = membersImpacted(d) || severalMembers(d) || (oneClient && (!asks("member") || (!s.member && Boolean(answerOf(s, "member")))));
  return spec
    .map((raw) => {
      const key = bare(raw);
      const def = FIELDS[key];
      if (!def) return null;
      // One client affected means a named client; a picked member already answers "who".
      const required = key === "member" ? !raw.startsWith("?") || oneClient : key === "affectedMembers" ? !(s.member && !severalMembers(d)) : !raw.startsWith("?");
      return { ...def, required };
    })
    .filter((f): f is SpecField => !!f)
    .filter((f) => f.key !== "affectedMembers" || needMembers)
    .filter((d) => !d.showIf || d.showIf.in.includes(answerOf(s, d.showIf.key)));
}

/** "Don't know" counts as answered, except for the questions a ticket can't do without. */
const answered = (s: SchemaState, f: SpecField) => {
  const a = answerOf(s, f.key);
  return Boolean(a) && !(f.mustKnow && isVague(a));
};

/** Required fields still unanswered. */
export function missingFields(s: SchemaState): SpecField[] {
  if (!s.category) return [];
  return fieldsFor(s).filter((f) => f.required && !answered(s, f));
}

/**
 * The few answers a report cannot be filed without. Everything else the spec asks for helps
 * the owner but never blocks filing: gaps are listed on the ticket as "Still unknown".
 * Once members are affected, who and how badly are essential too (the server refuses without).
 */
const ESSENTIAL_KEYS = new Set<string>(["studio", "when", "member", "trainer"]);
export const isEssential = (f: SpecField) => f.required && (ESSENTIAL_KEYS.has(f.key) || Boolean(f.mustKnow));
const GAP_KEYS: Record<string, string> = { [MEMBERS_AFFECTED]: "affectedMembers", [DISRUPTION]: "disruption", "Who complained": "complaintWho" };
export function essentialMissing(s: SchemaState): SpecField[] {
  const out = missingFields(s).filter(isEssential);
  const fields = s.category ? fieldsFor(s) : [];
  const d = Object.fromEntries(fields.map((f) => [f.key, answerOf(s, f.key)]));
  for (const gap of memberDetailGaps(d, Boolean(s.member))) {
    const f = fields.find((x) => x.key === GAP_KEYS[gap]);
    if (f && !out.some((x) => x.key === f.key)) out.push({ ...f, required: true });
  }
  return out;
}

export function progress(s: SchemaState) {
  const req = fieldsFor(s).filter((f) => f.required);
  const done = req.filter((f) => answered(s, f)).length;
  return { done, total: req.length };
}

export const isUnknown = (v: string | undefined) => v === UNKNOWN;

/**
 * Compact catalogue for the AI prompt: every non-picker field with its allowed
 * options. Stable order so the cached prompt never changes between calls.
 */
export function fieldCatalogue(): string {
  return Object.values(FIELDS)
    .filter((d) => !isSpecial(d.key))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map((d) => `${d.key}: ${d.label}${d.options ? ` [${d.options.join(" / ")}]` : d.kind === "yesno" ? " [Yes / No]" : ""}`)
    .join("\n");
}

/** Keep only answers that belong to this report's spec and match the field's options. */
export function cleanAnswers(
  category: string | null,
  subcategory: string | null,
  answers: Array<{ key: string; value: string }>,
  aiKeys?: string[] | null,
) {
  const allowed = new Set(withMemberDetail(specFor(category, subcategory, aiKeys)).map(bare));
  const out: Record<string, string> = {};
  for (const a of answers) {
    const def = FIELDS[a.key];
    const v = (a.value ?? "").trim().slice(0, 600);
    if (!def || isSpecial(a.key) || !allowed.has(a.key) || !v || v === UNKNOWN) continue;
    if (def.kind === "chips" && !def.options!.includes(v)) continue;
    if (def.kind === "yesno" && v !== "Yes" && v !== "No") continue;
    out[a.key] = v;
  }
  return out;
}
