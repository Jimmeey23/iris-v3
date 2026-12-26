import type { PoolClient } from "pg";
import { slaTargetsFor } from "./sla-targets";
import { INFO_ONLY_TAG, isFormAssessment } from "@/lib/iris/info-only";

export { ASSESSMENT_TAG, INFO_ONLY_TAG, SAFETY_IGNORE, SAFETY_PATTERN, SYSTEM_TAGS, isFormAssessment, isSafetyReport } from "@/lib/iris/info-only";

/**
 * Words that mark a hosted-class ticket as a real problem to resolve (payment, booking,
 * access...), not feedback. Such tickets are never moved into Hosted Class Feedback.
 */
const PROBLEM_PATTERN =
  "pay|refund|charge|invoice|book(ing)?|cancel|fail|error|not work|broken|can.?t|unable|access|login|complain|injur";

/** The note IRIS wrote on feedback it used to file as information only. */
const NOTE = "For information only. Shared with the owners to read; no resolution or SLA tracked in IRIS.";

/**
 * The classifier sometimes files hosted class feedback under Class Experience (e.g.
 * "Attendance for Workshops"). A title naming a hosted class is the stronger signal, so a new
 * ticket is moved to Brand Feedback > Hosted Class Feedback. Only feedback-like categories are
 * moved, and never when the text describes a problem to resolve. The ticket stays open with
 * its owner and SLA. Run at creation only, so a category picked later by a person is kept.
 * Expects `search_path` to include `iris`.
 */
export async function fileHostedClassFeedback(c: PoolClient, ticketId: string): Promise<boolean> {
  const { rowCount } = await c.query(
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
  return Boolean(rowCount);
}

/**
 * Hosted class and trainer feedback used to be filed closed, as information only. When one of
 * those older tickets is recategorised it becomes a normal, live ticket: this removes the
 * `info-only` tag and the filing note, and (unless the same edit set a status) reopens it with
 * SLA targets counted from now. Trainer assessments from the forms always stay as they are.
 * Returns true when the ticket was released. Expects `search_path` to include `iris`.
 */
export async function releaseInfoOnly(c: PoolClient, ticketId: string, { reopen = true }: { reopen?: boolean } = {}): Promise<boolean> {
  const t = (await c.query("select category, priority, tags from tickets where id = $1 for update", [ticketId])).rows[0];
  if (!t || !(t.tags ?? []).includes(INFO_ONLY_TAG) || isFormAssessment(t.tags)) return false;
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
