import "server-only";
import { after } from "next/server";
import { mainPool as pool, runAsRealWorkspace } from "./db";
import { loadStaff } from "./trainer-owners";
import { isAboutTrainer, trainerRouteFor } from "@/lib/iris/trainer-routing";
import { notifyTicketEventNow } from "./notify";
import { deliverPending } from "./outbox";
import { sendWeeklyDigests } from "./weekly-digest";
import {
  SWEEP_LOCAL_GATE_MS,
  SWEEP_WINDOWS,
  escalationDecision,
  escalationGapHours,
  MIN_ESCALATION_GAP_HOURS,
  escalationReason,
  sweepClaimKey,
  type SweepJob,
} from "@/lib/iris/ops-policy";

/**
 * The work nobody asks for: SLA transitions, escalation, the outbox drain.
 * Ported from iris-ai-v2's lib/sweeps.
 *
 * The daily cron is the backstop for a day when nobody signs in. But a once-a-day
 * sweep is not good enough for an outbox holding somebody's escalation email, so the
 * work is *also* driven opportunistically by ordinary requests: the polled routes
 * (tickets, notifications - the bell every open tab hits) invoke runDueWorkThrottled()
 * through next/server `after()`.
 *
 * Two things make that safe rather than wasteful:
 *
 *  - **One claim per window.** Each job records its last run in `app_settings` and is
 *    claimed with a conditional upsert, so of a hundred requests arriving together
 *    exactly one does the work and the other ninety-nine do a single cheap write that
 *    changes nothing. The claim is a database row, so it arbitrates between instances.
 *  - **Never in front of the response.** Every caller invokes this from `after()`, so a
 *    person waiting for the board never waits for an email to be delivered.
 *
 * Runs as the database owner (no RLS) for the same reason notify.ts does: the sweep
 * touches tickets and recipients other than the signed-in user, and it must work from
 * the cron route where there is no session at all.
 */

/** Takes the claim for `job` when its window has elapsed. False when somebody else holds it. */
async function claim(job: SweepJob): Promise<boolean> {
  const seconds = SWEEP_WINDOWS[job];
  const { rowCount } = await pool.query(
    `insert into iris.app_settings (key, value, category)
       values ($1, jsonb_build_object('at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), 'ops')
     on conflict (key) do update
       set value = jsonb_build_object('at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
           updated_at = now()
     where app_settings.updated_at < now() - interval '1 second' * $2`,
    [sweepClaimKey(job), seconds],
  );
  return (rowCount ?? 0) > 0;
}

/** Gives a claim back after failed work: backdated so the job is retried in ~5 minutes
 *  rather than waiting out its whole window. Best effort. */
async function releaseClaim(job: SweepJob): Promise<void> {
  const seconds = SWEEP_WINDOWS[job];
  await pool
    .query(
      `update iris.app_settings set updated_at = now() - interval '1 second' * greatest($2::int - 300, 0) where key = $1`,
      [sweepClaimKey(job), seconds],
    )
    .catch(() => {});
}

/** Runs `work` if the claim is free. Failures are logged and swallowed: background work
 *  hanging off somebody else's request must never turn their 200 into a 500. */
async function run(job: SweepJob, work: () => Promise<unknown>): Promise<boolean> {
  try {
    if (!(await claim(job))) return false;
    try {
      await work();
    } catch (error) {
      await releaseClaim(job);
      throw error;
    }
    return true;
  } catch (error) {
    console.error(`[sweep] ${job}:`, error);
    void pool
      .query("select iris.log_app_event('error', 'sweep', $1, $2::jsonb)", [
        `Sweep ${job} failed: ${error instanceof Error ? error.message : String(error)}`,
        { job },
      ])
      .catch(() => {});
    return false;
  }
}

/** When this process last asked the database for a claim. See runDueWorkThrottled. */
let lastAttempt = 0;

/**
 * runDueWork for the polled routes. Every open tab hits those every minute or so, and
 * each call would otherwise cost conditional upserts that almost always change nothing.
 * A warm instance asks at most once a minute; the database claim still arbitrates
 * between instances. The crons call runDueWork directly and are never gated.
 */
export async function runDueWorkThrottled(): Promise<{ ran: SweepJob[] }> {
  const now = Date.now();
  if (now - lastAttempt < SWEEP_LOCAL_GATE_MS) return { ran: [] };
  lastAttempt = now;
  return runDueWork();
}

/** Hook for polled routes: schedule the sweep after the response is written. */
export function sweepAfterResponse(): void {
  try {
    after(() => runDueWorkThrottled().catch(() => {}));
  } catch {
    // Outside a request scope (script, test) - nothing to sweep.
  }
}

/**
 * Everything that is due, as far as its own window allows. Safe to call from any request.
 * `ops.sweeps_enabled` (app_settings) turns the whole thing off for emergencies.
 */
export function runDueWork(): Promise<{ ran: SweepJob[] }> {
  // The request this rides on may be a sandbox one; the work never is.
  return runAsRealWorkspace(dueWork);
}

async function dueWork(): Promise<{ ran: SweepJob[] }> {
  const ran: SweepJob[] = [];
  const enabled = (await pool.query<{ value: unknown }>("select value from iris.app_settings where key = 'ops.sweeps_enabled'")).rows[0];
  if (enabled && enabled.value === false) return { ran };

  if (
    await run("sla", async () => {
      await runSlaSweep();
      // Ordered so anything the sweep queues is already in the outbox before the drain.
      await applyEscalations();
    })
  )
    ran.push("sla");
  if (
    await run("recurrence", async () => {
      // Raises the bike/mic re-check tickets whose day has come (iris.recurrence_checks).
      await pool.query("select iris.materialize_recurrence_checks()");
    })
  )
    ran.push("recurrence");
  if (
    await run("enrich", async () => {
      const { enrichOpenBacklog } = await import("./ai-enrich");
      await enrichOpenBacklog(5);
    })
  )
    ran.push("enrich");
  if (
    await run("digest", async () => {
      await sendWeeklyDigests();
    })
  )
    ran.push("digest");
  if (
    await run("outbox", async () => {
      // A small batch: this is riding on a user's request. The cron route clears a
      // genuine backlog with a larger limit.
      await deliverPending({ limit: 10 });
    })
  )
    ran.push("outbox");
  return { ran };
}

// -----------------------------------------------------------------------------------------
// SLA transitions (shared with /api/cron/sla)
// -----------------------------------------------------------------------------------------

export type SlaSweepResult = { breached: { id: string; target: string }[]; atRisk: { id: string; target: string }[]; dry: boolean };

/**
 * Marks open tickets at_risk (75% of the resolution window elapsed) or breached (target
 * passed) and notifies once per transition; the notification dedupe key includes the SLA
 * target, so a re-run never re-sends. Same SQL as the pre-port cron route - moved here so
 * the request-driven sweep and the cron share one implementation.
 */
export async function runSlaSweep({ dry = false }: { dry?: boolean } = {}): Promise<SlaSweepResult> {
  const client = await pool.connect();
  try {
    await client.query("set search_path = iris, public");
    const open = "status not in ('resolved','closed') and sla_status <> 'paused' and sla_resolution_target is not null";
    const breachedWhere = `${open} and sla_status in ('on_track','at_risk') and sla_resolution_target < now()`;
    const riskWhere = `${open} and sla_status = 'on_track' and sla_resolution_target >= now()
       and now() >= iris.sla_clock_start(created_at, metadata) + (sla_resolution_target - iris.sla_clock_start(created_at, metadata)) * 0.75`;

    let breached: { id: string; target: string }[];
    let atRisk: { id: string; target: string }[];
    if (dry) {
      breached = (await client.query(`select id, sla_resolution_target as target from tickets where ${breachedWhere}`)).rows;
      atRisk = (await client.query(`select id, sla_resolution_target as target from tickets where ${riskWhere}`)).rows;
      return { breached, atRisk, dry };
    }

    await client.query("begin");
    breached = (
      await client.query(`update tickets set sla_status = 'breached' where ${breachedWhere} returning id, sla_resolution_target as target`)
    ).rows;
    atRisk = (
      await client.query(`update tickets set sla_status = 'at_risk' where ${riskWhere} returning id, sla_resolution_target as target`)
    ).rows;
    await client.query("commit");

    // The status flip above is already committed, so a notification that fails (or a process
    // that dies right here) must not be lost: also pick up recently breached / at-risk tickets
    // that have no notification row for their current SLA target and send those now.
    const recoveryQuery = (status: "breached" | "at_risk", event: string) =>
      client.query<{ id: string; target: string }>(
        `select t.id, t.sla_resolution_target as target
           from tickets t
          where ${open} and t.sla_status = '${status}'
            and t.sla_resolution_target > now() - interval '7 days'
            and not exists (
              select 1 from email_log l
               where l.ticket_id = t.id and l.event = '${event}'
                 and l.dedupe_key like '%:sla:' || to_char(t.sla_resolution_target at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || ':%')
          limit 50`,
      );
    const pending = new Map<string, { event: "sla_breached" | "sla_at_risk"; id: string; target: string }>();
    for (const [event, status, list] of [
      ["sla_breached", "breached", breached],
      ["sla_at_risk", "at_risk", atRisk],
    ] as const) {
      for (const r of list) pending.set(`${event}:${r.id}`, { event, id: r.id, target: r.target });
      try {
        for (const r of (await recoveryQuery(status, event)).rows) pending.set(`${event}:${r.id}`, { event, id: r.id, target: r.target });
      } catch (e) {
        console.error("[sweep] sla recovery query failed:", e);
      }
    }
    for (const r of pending.values()) {
      await notifyTicketEventNow(r.event, { id: r.id, title: "" }, null, {
        dedupe: `sla:${new Date(r.target).toISOString()}`,
        background: true,
      });
    }
    return { breached, atRisk, dry };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// -----------------------------------------------------------------------------------------
// Escalation
// -----------------------------------------------------------------------------------------

type EscalationRow = {
  id: string;
  title: string;
  status: string;
  escalation_level: number;
  sla_resolution_target: Date;
  last_escalated_at: Date | null;
  assignee_id: string | null;
  manager_id: string | null;
  manager_name: string | null;
  dept_head_id: string | null;
  policy_l2_id: string | null;
  policy_l3_id: string | null;
  policy_next_id: string | null;
  policy_next_name: string | null;
  description: string | null;
  category: string | null;
  studio_code: string | null;
  collected_info: Record<string, unknown> | null;
  assignee_ids: string[] | null;
};

/** What the ticket activity says, naming the tier the ticket actually went to. */
function targetLabel(level: number, managerName: string | null): string {
  if (level === 1) return managerName ? `Reassigned to the reporting manager (${managerName}).` : "No reporting manager resolved - needs an admin.";
  if (level === 2) return "Reassigned to the department head.";
  return "No automatic owner left - needs an admin.";
}

/**
 * Escalate breached, unresolved tickets up the line. Ported from v2's applyEscalations:
 *
 *  - `ops.escalate_after_breach_hours` (default 4) after the SLA target with no resolution,
 *  - level 1 → the owner's reporting manager (employees.reporting_manager, matched by name),
 *    level 2 → the department head, level 3 → nobody left automatic (logged for an admin),
 *  - each step reassigns the ticket, bumps escalation_level, writes an escalation_log row
 *    and a ticket activity, and notifies the new owner ('escalated' event),
 *  - idempotent by construction: the reassignment is a conditional update on the exact
 *    level, so two concurrent sweeps cannot both win, and a ticket never skips a level.
 */
export async function applyEscalations({ dry = false }: { dry?: boolean } = {}): Promise<number> {
  const settings = await pool.query<{ key: string; value: unknown }>(
    `select key, value from iris.app_settings where key in ('ops.escalate_after_breach_hours','ops.escalation_max_level')`,
  );
  const get = (key: string, fallback: number) => {
    const row = settings.rows.find((r) => r.key === key);
    const n = Number(row?.value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const s = { afterBreachHours: escalationGapHours(get("ops.escalate_after_breach_hours", MIN_ESCALATION_GAP_HOURS)), maxLevel: get("ops.escalation_max_level", 3) };

  const client = await pool.connect();
  let escalated = 0;
  try {
    await client.query("set search_path = iris, public");
    // Candidate tickets: breached, unresolved, still under the level cap, past the window.
    // The level-specific clock (target + afterHours * level) spreads consecutive levels out.
    const candidates = (
      await client.query<EscalationRow>(
        `select t.id, t.title, t.status, t.escalation_level, t.sla_resolution_target, t.assignee_id,
                t.description, t.category, t.studio_code, t.collected_info, t.assignee_ids,
                (select max(el.escalated_at) from escalation_log el where el.ticket_id = t.id) as last_escalated_at,
                m.id  as manager_id, m.name as manager_name,
                h.id as dept_head_id,
                l2.id as policy_l2_id,
                l3.id as policy_l3_id,
                nx.id as policy_next_id, nx.name as policy_next_name
           from tickets t
           left join employees nx on nx.id = t.collected_info->'_escalation_chain'->>t.escalation_level and nx.is_active
           left join employees l2 on l2.id = t.collected_info->>'_escalation_l2' and l2.is_active
           left join employees l3 on l3.id = t.collected_info->>'_escalation_l3' and l3.is_active
           left join employees m on m.name = (select e.reporting_manager from employees e where e.id = t.assignee_id)
                                and m.is_active and not m.exclude_from_escalation
           left join departments d on d.code = t.department_code
           left join employees h on h.id = d.head_employee_id and h.is_active and not h.exclude_from_escalation
          where t.status not in ('resolved','closed')
            and t.sla_status = 'breached'
            and t.sla_resolution_target is not null
            and t.escalation_level < $1
            -- Recurrence checks are a confirmation step: one level (the reporter's
            -- manager) at most, never up to the department head or admin.
            and not ('recurrence-check' = any(coalesce(t.tags, '{}')) and t.escalation_level >= 1)
            and t.sla_resolution_target < now() - interval '1 hour' * $2 * (t.escalation_level + 1)`,
        [s.maxLevel, s.afterBreachHours],
      )
    ).rows;

    const staff = candidates.some((t) => isAboutTrainer({ category: t.category, collectedInfo: t.collected_info })) ? await loadStaff() : [];
    for (const t of candidates) {
      const decision = escalationDecision(
        {
          status: t.status,
          slaStatus: "breached",
          slaResolutionTarget: t.sla_resolution_target,
          escalationLevel: t.escalation_level,
          lastEscalatedAt: t.last_escalated_at,
        },
        s,
        new Date(),
      );
      if (!decision.escalate) continue;
      if (dry) {
        escalated++;
        continue;
      }

      const nextLevel = decision.nextLevel;
      // Ownership policy can name the level-1 escalation (e.g. facilities: Zahur → Saachi).
      // The routing rulebook's chain (collected_info._escalation_chain) names every level;
      // older tickets fall back to _escalation_l2/_l3, then manager / department head.
      let targetId =
        t.policy_next_id ??
        (nextLevel === 1 ? (t.policy_l2_id ?? t.manager_id) : nextLevel === 2 ? (t.policy_l3_id ?? t.dept_head_id) : null);
      // About a trainer: Anisha, then Mitali, and any other staff still on it come off. Safety,
      // refund and payment tickets keep their own order, whose people are all admins.
      let keepOwners = t.assignee_ids ?? [];
      if (isAboutTrainer({ category: t.category, collectedInfo: t.collected_info })) {
        const route = trainerRouteFor({ title: t.title, description: t.description, studioCode: t.studio_code, collectedInfo: t.collected_info }, staff);
        if (!targetId || !route.allowed.includes(targetId) || !["safety_legal", "refunds", "accounts"].includes(String((t.collected_info?._routing as { rule?: string } | undefined)?.rule))) {
          targetId = route.chain[t.escalation_level] ?? null;
        }
        keepOwners = keepOwners.filter((x) => route.allowed.includes(x));
        t.policy_next_id = targetId;
        t.policy_next_name = staff.find((e) => e.id === targetId)?.name ?? null;
      }
      const targetRole = t.policy_next_id ? "policy" : nextLevel === 1 ? "manager" : nextLevel === 2 ? "department_head" : "admin";
      const reason = escalationReason(nextLevel, s.afterBreachHours);

      // Claim with a conditional update on the exact current level - the idempotency lock.
      // One transaction per ticket: the level bump, log row and activity land together.
      await client.query("begin");
      let claimedRow = false;
      try {
        const claimed = await client.query<{ id: string }>(
          `update tickets
              set escalation_level = $2,
                  assignee_id = coalesce($3, assignee_id),
                  assignee_ids = case when $3::text is null then assignee_ids
                                      else array_prepend($3::text, array_remove($5::text[], $3::text)) end,
                  status = case when status in ('open','in_progress','awaiting_response') then 'escalated' else status end,
                  updated_at = now()
            where id = $1 and escalation_level = $4
              -- Re-check eligibility: it may have been resolved, paused or extended since selection.
              and status not in ('resolved','closed')
              and sla_status = 'breached'
              and not ('info-only' = any(coalesce(tags, '{}')))
            returning id`,
          [t.id, nextLevel, targetId, t.escalation_level, keepOwners],
        );
        claimedRow = (claimed.rowCount ?? 0) > 0;
        if (claimedRow) {
          await client.query(
            `insert into escalation_log (ticket_id, escalation_level, escalated_to_role, escalated_to_employee_id, reason, automatic)
             values ($1, $2, $3, $4, $5, true)`,
            [t.id, nextLevel, targetRole, targetId, reason],
          );
          await client.query(
            `insert into ticket_activities (ticket_id, activity_type, description, actor_name)
             values ($1, 'escalated', $2, 'IRIS')`,
            [t.id, `${reason} ${t.policy_next_name ? `Reassigned to ${t.policy_next_name} (routing rulebook level ${nextLevel}).` : targetLabel(nextLevel, t.manager_name)}`],
          );
        }
        await client.query("commit");
      } catch (err) {
        await client.query("rollback").catch(() => {});
        throw err;
      }
      if (!claimedRow) continue;
      escalated++;
      // The SLA target is part of the key: after a reopen the ticket can reach the same
      // level again in a new cycle, and that notice must not be swallowed as a duplicate.
      await notifyTicketEventNow("escalated", { id: t.id, title: t.title, escalationLevel: nextLevel }, null, {
        dedupe: `escalation:${nextLevel}:${t.sla_resolution_target ? new Date(t.sla_resolution_target).toISOString() : ""}`,
        background: true,
      });
    }
    return escalated;
  } finally {
    client.release();
  }
}
