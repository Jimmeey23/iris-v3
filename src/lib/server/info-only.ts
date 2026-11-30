import type { PoolClient } from "pg";

/**
 * Subcategories that are for information only: the owners are told, but there is
 * nothing to resolve, no SLA and no escalation. Physique 57 standing rule: hosted class feedback and all trainer feedback.
 */
export const INFO_ONLY_SUBCATEGORIES = ["Hosted Class Feedback"] as const;

/** Whole categories that are for information only. */
export const INFO_ONLY_CATEGORIES = ["Trainer Feedback"] as const;

export function isInfoOnlySubcategory(subcategory: string | null | undefined, category?: string | null): boolean {
  return Boolean(
    (subcategory && (INFO_ONLY_SUBCATEGORIES as readonly string[]).includes(subcategory)) ||
      (category && (INFO_ONLY_CATEGORIES as readonly string[]).includes(category)),
  );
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
        and (subcategory = any($3::text[]) or category = any($4::text[]))
        and status not in ('resolved', 'closed')`,
    [ticketId, NOTE, INFO_ONLY_SUBCATEGORIES, INFO_ONLY_CATEGORIES],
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
