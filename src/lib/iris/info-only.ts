/**
 * Which tickets are for information only: trainer assessments submitted through the Fillout
 * and Zite forms, and nothing else. They are filed by createAssessmentTicket, already closed,
 * with no owner, SLA or escalation. Every other report, including hosted class feedback and
 * all other trainer feedback, is a regular ticket. Pure.
 */

/** Marks a ticket as information only. Set and removed by IRIS, never by hand. */
export const INFO_ONLY_TAG = "info-only";

/** Marks a trainer assessment that came in through a form. Set by IRIS, never by hand. */
export const ASSESSMENT_TAG = "trainer-assessment";

/** Tags that carry a rule, so people can't add or remove them. */
export const SYSTEM_TAGS: readonly string[] = [INFO_ONLY_TAG, ASSESSMENT_TAG];

export const isFormAssessment = (tags: readonly string[] | null | undefined) => Boolean(tags?.includes(ASSESSMENT_TAG));

/**
 * Words that mean a report describes an injury, harassment or unsafe contact. Used to spot
 * safety reports that were closed without an owner. Answers and names that only mention the
 * topic ("Injury: No injury", the subcategory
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
