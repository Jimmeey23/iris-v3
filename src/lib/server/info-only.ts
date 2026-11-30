import type { PoolClient } from "pg";

/**
 * Subcategories that are for information only: the owners are told, but there is
 * nothing to resolve, no SLA and no escalation. Physique 57 standing rule.
 */
export const INFO_ONLY_SUBCATEGORIES = ["Hosted Class Feedback"] as const;

export function isInfoOnlySubcategory(subcategory: string | null | undefined): boolean {
  return Boolean(subcategory && (INFO_ONLY_SUBCATEGORIES as readonly string[]).includes(subcategory));
}

const NOTE = "For information only. Shared with the owners to read; no resolution or SLA tracked in IRIS.";

/**
 * Files the ticket as information-only if its subcategory calls for it: adds the
 * `info-only` tag and closes it, so the SLA sweep and automatic escalation skip it.
 * Owners keep it (they still get the creation notice). Returns true when applied.
 * Expects `search_path` to include `iris`.
 */
export async function applyInfoOnlyPolicy(c: PoolClient, ticketId: string): Promise<boolean> {
  const { rowCount } = await c.query(
    `update tickets
        set tags = case when 'info-only' = any(coalesce(tags, '{}')) then tags else array_append(coalesce(tags, '{}'), 'info-only') end,
            status = 'closed',
            resolution = coalesce(resolution, $2),
            resolution_summary = coalesce(resolution_summary, $2),
            resolved_at = coalesce(resolved_at, now()),
            collected_info = coalesce(collected_info, '{}'::jsonb) || '{"infoOnly": true}'::jsonb
      where id = $1
        and subcategory = any($3::text[])
        and status not in ('resolved', 'closed')`,
    [ticketId, NOTE, INFO_ONLY_SUBCATEGORIES],
  );
  if (!rowCount) return false;
  await c.query(
    `insert into ticket_activities (ticket_id, activity_type, description, actor_name)
     values ($1, 'status_changed', 'Filed as information only (Hosted Class Feedback): no resolution or SLA needed', 'IRIS')`,
    [ticketId],
  );
  return true;
}
