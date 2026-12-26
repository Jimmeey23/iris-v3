/** Which tickets are for information only. Pure, so the intake card and the server apply the same rule. */

/**
 * Subcategories that are for information only: the owners are told, but there is
 * nothing to resolve, no SLA and no escalation. Physique 57 standing rule: hosted class feedback and all trainer feedback, except a
 * trainer no-show that cancelled a class.
 */
export const INFO_ONLY_SUBCATEGORIES = ["Hosted Class Feedback"] as const;

/** Marks a ticket as information only. Set and removed by IRIS, never by hand. */
export const INFO_ONLY_TAG = "info-only";

/** Whole categories that are for information only. */
export const INFO_ONLY_CATEGORIES = ["Trainer Feedback"] as const;

/**
 * The one exception: a trainer no-show that led to a cancelled class needs resolving
 * (members to inform, credits to give). Matched in subcategory/title/description and in
 * the intake answers (e.g. "Cover arranged?: Class cancelled").
 */
export const NO_SHOW_PATTERN = "no[ -]?show|did ?n.?t (show|turn up|come)|never (came|showed)";
export const CANCELLED_PATTERN = "class (was |got |had to be )?cancel";

/**
 * Safety always wins over the information-only rule: a P0, or a report that describes an
 * injury, harassment or unsafe contact, stays open with an SLA and escalation however it is
 * filed. Answers and names that only mention the topic ("Injury: No injury", the subcategory
 * "Injury Prevention and Safety") are removed before matching, and so is an old injury that
 * is only mentioned ("handled my old knee injury well") unless it was made worse.
 *
 * Used by both JavaScript and Postgres, whose word-boundary escapes differ (\b / \y), so
 * near-misses are excluded with lookaheads, which both understand. When in doubt this errs
 * towards "safety": a false alarm costs a look, a miss leaves an injury untracked.
 */
export const SAFETY_PATTERN =
  "injur|bleed|fractur|sprain|unconscious|faint(ed|ing)|collaps(?!(e|ed|es|ing) (the|her|his|their|our|both) (whole |entire |last |first )?(routine|sequence|choreo|set|section|flow|warm|series|format|block|combo))|ambulance|hospital(?!ity)|harass|molest|assault|grop|abus(e|ed|ive)|inappropriate(ly)? (touch|contact|comment|behaviou?r)|touched (me|her|him|them) inappropriately|unsafe|aggravat|flar(e|ed|ing) up|made [a-z ]{0,40}worse|felt violated|threaten(ed|ing) (me|her|him|them|staff|a member)";
export const SAFETY_IGNORE =
  "injury prevention( and safety)?|injury[ -]?friendly|(old|past|previous|prior|existing|pre-?existing|chronic|long[ -]?term) ((knee|back|shoulder|ankle|hip|neck|wrist|elbow|foot|spine|spinal|hamstring|sports?) )?injur(y|ies)|(no|not|without|nobody|never|wasn.?t|isn.?t|none)( one| any| been| was| were)? (injur[a-z]*|hurt)|injury: *(no injury|none|don.?t know)|threatening to leave";

export function isSafetyReport(text: string, priority?: string | null): boolean {
  if (priority === "P0") return true;
  return new RegExp(SAFETY_PATTERN, "i").test(text.replace(new RegExp(SAFETY_IGNORE, "gi"), " "));
}

export function isInfoOnlySubcategory(subcategory: string | null | undefined, category?: string | null, text = "", priority?: string | null): boolean {
  if (isSafetyReport(text, priority)) return false;
  if (subcategory && (INFO_ONLY_SUBCATEGORIES as readonly string[]).includes(subcategory)) return true;
  if (!category || !(INFO_ONLY_CATEGORIES as readonly string[]).includes(category)) return false;
  const all = `${subcategory ?? ""} ${text}`;
  return !(new RegExp(NO_SHOW_PATTERN, "i").test(all) && new RegExp(CANCELLED_PATTERN, "i").test(all));
}
