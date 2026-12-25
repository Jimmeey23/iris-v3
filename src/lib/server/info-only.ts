import type { PoolClient } from "pg";
import { slaTargetsFor } from "./sla-targets";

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
const NO_SHOW_PATTERN = "no[ -]?show|did ?n.?t (show|turn up|come)|never (came|showed)";
const CANCELLED_PATTERN = "class (was |got |had to be )?cancel";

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

/**
 * The reverse of applyInfoOnlyPolicy, for a ticket recategorised OUT of an information-only
 * category: it becomes a normal, live ticket again. Removes the `info-only` tag and the filing
 * note, and (unless the same edit set a status) reopens it with SLA targets counted from now.
 * Decided on the category alone: that is what the person changed.
 * Returns true when the ticket was released. Expects `search_path` to include `iris`.
 */
export async function releaseInfoOnly(c: PoolClient, ticketId: string, { reopen = true }: { reopen?: boolean } = {}): Promise<boolean> {
  const t = (await c.query("select category, subcategory, priority, tags from tickets where id = $1 for update", [ticketId])).rows[0];
  if (!t || !(t.tags ?? []).includes(INFO_ONLY_TAG) || isInfoOnlySubcategory(t.subcategory, t.category)) return false;
  const targets = reopen ? await slaTargetsFor(c, t.priority, new Date()) : null;
  await c.query(
    `update tickets
        set tags = array_remove(tags, $2),
            collected_info = coalesce(collected_info, '{}'::jsonb) - 'infoOnly',
            resolution = nullif(resolution, $3),
            resolution_summary = nullif(resolution_summary, $3),
            status = case when $4 then 'open' else status end,
            resolved_at = case when $4 then null else resolved_at end,
            sla_response_target = coalesce($5::timestamptz, sla_response_target),
            sla_resolution_target = coalesce($6::timestamptz, sla_resolution_target)
      where id = $1`,
    [ticketId, INFO_ONLY_TAG, NOTE, reopen, targets?.slaResponseTarget ?? null, targets?.slaResolutionTarget ?? null],
  );
  await c.query(
    `insert into ticket_activities (ticket_id, activity_type, description, actor_name)
     values ($1, 'status_changed', $2, 'IRIS')`,
    [ticketId, `Recategorised: no longer information only${reopen ? ", reopened with a new SLA" : ""}`],
  );
  return true;
}
