import type { PoolClient } from "pg";
import { slaTargetsFor } from "./sla-targets";
import { INFO_ONLY_SUBCATEGORIES, INFO_ONLY_TAG, INFO_ONLY_CATEGORIES, SAFETY_PATTERN, SAFETY_IGNORE, isInfoOnlySubcategory, NO_SHOW_PATTERN, CANCELLED_PATTERN } from "@/lib/iris/info-only";

export { INFO_ONLY_CATEGORIES, INFO_ONLY_SUBCATEGORIES, INFO_ONLY_TAG, SAFETY_IGNORE, SAFETY_PATTERN, isInfoOnlySubcategory, isSafetyReport } from "@/lib/iris/info-only";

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
