import type { PoolClient } from "pg";

/**
 * Subcategories that are for information only: the owners are told, but there is
 * nothing to resolve, no SLA and no escalation. Physique 57 standing rule: hosted class feedback and all trainer feedback, except a
 * trainer no-show that cancelled a class.
 */
export const INFO_ONLY_SUBCATEGORIES = ["Hosted Class Feedback"] as const;

/** Whole categories that are for information only. */
export const INFO_ONLY_CATEGORIES = ["Trainer Feedback"] as const;

/**
 * The one exception: a trainer no-show that led to a cancelled class needs resolving
 * (members to inform, credits to give). Matched in subcategory/title/description and in
 * the intake answers (e.g. "Cover arranged?: Class cancelled").
 */
const NO_SHOW_PATTERN = "no[ -]?show|did ?n.?t (show|turn up|come)|never (came|showed)";
const CANCELLED_PATTERN = "class (was |got |had to be )?cancel";

/**
 * Safety always wins over the information-only rule: a P0, or a report that describes an
 * injury, harassment or unsafe contact, stays open with an SLA and escalation however it is
 * filed. Answers and names that only mention the topic ("Injury: No injury", the subcategory
 * "Injury Prevention and Safety") are removed before matching.
 */
export const SAFETY_PATTERN =
  "injur|bleed|fractur|sprain|unconscious|faint(ed|ing)|collaps|ambulance|hospital|harass|molest|assault|grop|abus(e|ed|ive)|inappropriate(ly)? (touch|contact|comment|behaviou?r)|touched (me|her|him|them) inappropriately|unsafe|felt violated|threaten(ed|ing) (me|her|him|them|staff|a member)";
export const SAFETY_IGNORE =
  "injury prevention( and safety)?|injury[ -]?friendly|(no|not|without|nobody|never|wasn.?t|isn.?t|none)( one| any| been| was| were)? (injur[a-z]*|hurt)|injury: *(no injury|none|don.?t know)|threatening to leave";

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

/**
 * Words that mark a hosted-class ticket as a real problem to resolve (payment, booking,
 * access...), not feedback. Such tickets are never moved into Hosted Class Feedback.
 */
const PROBLEM_PATTERN =
  "pay|refund|charge|invoice|book(ing)?|cancel|fail|error|not work|broken|can.?t|unable|access|login|complain|injur";

const NOTE = "For information only. Shared with the owners to read; no resolution or SLA tracked in IRIS.";

/**
 * Files the ticket as information-only if its subcategory calls for it: adds the
 * `info-only` tag and closes it, so the SLA sweep and automatic escalation skip it.
 * Owners keep it (they still get the creation notice). Returns true when applied.
 * Expects `search_path` to include `iris`.
 */
export async function applyInfoOnlyPolicy(c: PoolClient, ticketId: string): Promise<boolean> {
  // The classifier sometimes files hosted class feedback under Class Experience
  // (e.g. "Attendance for Workshops"). A title naming a hosted class is the stronger
  // signal: move it to Brand Feedback > Hosted Class Feedback first. Only feedback-like
  // categories are moved, and never when the text describes a problem to resolve.
  const moved = await c.query(
    `update tickets
        set category = 'Brand Feedback', subcategory = 'Hosted Class Feedback'
      where id = $1
        and title ilike '%hosted class%'
        and (category = 'Class Experience' or category ilike '%feedback%')
        and concat_ws(' ', title, description) !~* $2
        and subcategory is distinct from 'Hosted Class Feedback'
        and status not in ('resolved', 'closed')
      returning id`,
    [ticketId, PROBLEM_PATTERN],
  );
  const { rowCount } = await c.query(
    `update tickets
        set tags = case when 'info-only' = any(coalesce(tags, '{}')) then tags else array_append(coalesce(tags, '{}'), 'info-only') end,
            status = 'closed',
            resolution = coalesce(resolution, $2),
            resolution_summary = coalesce(resolution_summary, $2),
            resolved_at = coalesce(resolved_at, now()),
            collected_info = coalesce(collected_info, '{}'::jsonb) || '{"infoOnly": true}'::jsonb
      where id = $1
        and (subcategory = any($3::text[])
             or (category = any($4::text[])
                 and not (concat_ws(' ', subcategory, title, description, collected_info::text) ~* $5
                          and concat_ws(' ', subcategory, title, description, collected_info::text) ~* $6)))
        and priority is distinct from 'P0'
        and not (regexp_replace(concat_ws(' ', title, description), $7, ' ', 'gi') ~* $8)
        and status not in ('resolved', 'closed')`,
    [ticketId, NOTE, INFO_ONLY_SUBCATEGORIES, INFO_ONLY_CATEGORIES, NO_SHOW_PATTERN, CANCELLED_PATTERN, SAFETY_IGNORE, SAFETY_PATTERN],
  );
  if (!rowCount) return false;
  await c.query(
    `insert into ticket_activities (ticket_id, activity_type, description, actor_name)
     values ($1, 'status_changed', $2, 'IRIS')`,
    [
      ticketId,
      `${moved.rowCount ? "Recategorised to Brand Feedback › Hosted Class Feedback and filed" : "Filed"} as information only: no resolution or SLA needed`,
    ],
  );
  return true;
}
