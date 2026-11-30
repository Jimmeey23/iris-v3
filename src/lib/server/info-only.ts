import type { PoolClient } from "pg";

/**
 * Subcategories that are for information only: the owners are told, but there is
 * nothing to resolve, no SLA and no escalation. Physique 57 standing rule: hosted class feedback and trainer lateness.
 */
export const INFO_ONLY_SUBCATEGORIES = ["Hosted Class Feedback", "Trainer Punctuality Issues"] as const;

/**
 * Info-only only when the ticket is about lateness, not a no-show: a no-show means a
 * cancelled class and members to look after, which does need resolving.
 */
export const LATE_ONLY_SUBCATEGORY = "Trainer No-Show / Late Arrival";
const NO_SHOW_PATTERN = "no[ -]?show|did ?n.?t (show|turn up|come)|never (came|showed)|absent|cancel";

export function isInfoOnlySubcategory(subcategory: string | null | undefined, text = ""): boolean {
  if (!subcategory) return false;
  if ((INFO_ONLY_SUBCATEGORIES as readonly string[]).includes(subcategory)) return true;
  return subcategory === LATE_ONLY_SUBCATEGORY && !new RegExp(NO_SHOW_PATTERN, "i").test(text);
}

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
  // signal: move it to Brand Feedback > Hosted Class Feedback first. Internal ops
  // (Hosted Class / Event Lead Capture) is left alone.
  const moved = await c.query(
    `update tickets
        set category = 'Brand Feedback', subcategory = 'Hosted Class Feedback'
      where id = $1
        and title ilike '%hosted class%'
        and coalesce(category, '') <> 'Internal Operations & Admin'
        and subcategory is distinct from 'Hosted Class Feedback'
        and status not in ('resolved', 'closed')
      returning id`,
    [ticketId],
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
             or (subcategory = $4 and coalesce(title, '') || ' ' || coalesce(description, '') !~* $5))
        and status not in ('resolved', 'closed')`,
    [ticketId, NOTE, INFO_ONLY_SUBCATEGORIES, LATE_ONLY_SUBCATEGORY, NO_SHOW_PATTERN],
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
