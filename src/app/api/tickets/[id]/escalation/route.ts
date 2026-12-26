import { NextResponse, type NextRequest } from "next/server";
import { pool, withUser } from "@/lib/server/db";
import { loadStaff } from "@/lib/server/trainer-owners";
import { raise, type EscalationSubject } from "@/lib/server/oversight";
import { latePlan } from "@/lib/iris/accountability";
import type { BusinessHoursMap } from "@/lib/iris/sla-calculator";
import { dbError, requireSession } from "@/lib/server/auth";
import { escalationGapHours, nextEscalationDue, MIN_ESCALATION_GAP_HOURS } from "@/lib/iris/ops-policy";

/**
 * The escalation ladder for one ticket: where it stands, who each level goes
 * to, the full escalation history, and when the next automatic escalation
 * fires. Read-only; level changes go through PATCH /api/tickets/[id].
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/tickets/[id]/escalation">) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { id: rawId } = await ctx.params;

  try {
    // Visibility check through RLS first: the queries below run as the owner role,
    // so without this any signed-in user could read any ticket's escalation chain.
    const id: string | undefined = await withUser(auth.session.user_id, async (c) =>
      (await c.query("select id from iris.tickets where id = $1 or ticket_id = $1", [rawId])).rows[0]?.id,
    );
    if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const [ticketRes, logRes, settingsRes] = await Promise.all([
      pool.query(
        `select t.id, t.status, t.sla_status, t.sla_resolution_target, t.escalation_level, t.tags,
                t.title, t.description, t.category, t.studio_code, t.collected_info,
                t.assignee_id, t.assignee_ids, t.priority, a.name as assignee_name,
                (select jsonb_object_agg(o->>'level', e.name) from jsonb_array_elements(case when jsonb_typeof(t.collected_info->'_overseers') = 'array' then t.collected_info->'_overseers' else '[]'::jsonb end) o
                   join iris.employees e on e.id = o->>'id') as overseers,
                m.id as manager_id,
                h.id as dept_head_id,
                (select jsonb_object_agg(o.key, e.name) from jsonb_each_text(t.collected_info->'_escalation_owners') o
                   join iris.employees e on e.id = o.value) as held_by
           from iris.tickets t
           left join iris.employees a on a.id = t.assignee_id
           left join iris.employees m on m.name = (select e.reporting_manager from iris.employees e where e.id = t.assignee_id)
                                      and m.is_active and not m.exclude_from_escalation
           left join iris.departments d on d.code = t.department_code
           left join iris.employees h on h.id = d.head_employee_id and h.is_active and not h.exclude_from_escalation
          where t.id = $1`,
        [id],
      ),
      pool.query(
        `select l.escalation_level, l.escalated_to_role, l.reason, l.automatic, l.escalated_at,
                e.name as escalated_to_name, coalesce(emp.name, u.email::text) as escalated_by_name
           from iris.escalation_log l
           left join iris.employees e on e.id = l.escalated_to_employee_id
           left join iris.users u on u.id = l.escalated_by_user_id
           left join iris.employees emp on emp.id = u.employee_id
          where l.ticket_id = $1
          order by l.escalated_at desc
          limit 50`,
        [id],
      ),
      pool.query(
        `select key, value from iris.app_settings
          where key in ('ops.escalate_after_breach_hours','ops.escalation_max_level','sla.business_hours')`,
      ),
    ]);

    const t = ticketRes.rows[0];
    if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const staff = await loadStaff();
    // The same rule as the sweep, one level at a time, so the page never promises someone else.
    const planned: Record<number, string | null> = {};
    let subject = t as EscalationSubject;
    for (let l = (t.escalation_level ?? 0) + 1; l <= 3; l++) {
      const r = raise(subject, l, staff);
      planned[l] = r.added?.name ?? null;
      subject = { ...subject, assignee_id: r.owner, assignee_ids: r.ids, escalation_level: l, collected_info: { ...subject.collected_info, _overseers: r.overseers } };
    }

    const num = (key: string, fallback: number) => {
      const n = Number(settingsRes.rows.find((r) => r.key === key)?.value);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    const afterBreachHours = escalationGapHours(num("ops.escalate_after_breach_hours", MIN_ESCALATION_GAP_HOURS));
    // Recurrence checks stop at level 1 (same rule as the sweep in sweeps.ts).
    const maxLevel = (t.tags as string[] | null)?.includes("recurrence-check") ? 1 : num("ops.escalation_max_level", 3);

    // Same rule as escalationDecision (ops-policy.ts): gap after the target, and gap after the last level.
    const level: number = t.escalation_level ?? 0;
    const open = !["resolved", "closed"].includes(t.status);
    const plan = latePlan({ collectedInfo: t.collected_info, slaResolutionTarget: t.sla_resolution_target });
    const hours = settingsRes.rows.find((r) => r.key === "sla.business_hours")?.value ?? null;
    let nextEscalationAt: string | null = null;
    if (open && t.sla_resolution_target && level < maxLevel && t.sla_status !== "paused") {
      const lastEscalatedAt = (logRes.rows as { escalated_at?: string }[])[0]?.escalated_at ?? null;
      nextEscalationAt =
        nextEscalationDue({ status: t.status, slaStatus: t.sla_status, slaResolutionTarget: t.sla_resolution_target, escalationLevel: level, lastEscalatedAt, priority: t.priority, holdUntil: plan?.holdUntil }, { afterBreachHours, maxLevel, hours: hours as BusinessHoursMap | null })?.toISOString() ?? null;
    }

    return NextResponse.json({
      level,
      maxLevel,
      afterBreachHours,
      slaStatus: t.sla_status,
      slaResolutionTarget: t.sla_resolution_target,
      nextEscalationAt,
      heldUntil: plan?.holdUntil && +new Date(plan.holdUntil) > Date.now() ? plan.holdUntil : null,
      // Level 0 is always the owner. Levels reached show who was brought in; levels ahead,
      // who would be. Tickets escalated before owners stayed on have no overseers recorded:
      // there `_escalation_owners` (key N = owner just before level N) says who had it.
      ladder: [0, 1, 2, 3].slice(0, Math.max(maxLevel, 3) + 1).map((l) => {
        const held: Record<string, string> = t.held_by ?? {};
        const seen: Record<string, string> = t.overseers ?? {};
        const old = level > 0 && !t.overseers;
        const name =
          l > level ? planned[l]
          : old ? (l === level ? t.assignee_name : held[String(l + 1)] ?? null)
          : l === 0 ? t.assignee_name
          : seen[String(l)] ?? null;
        return { level: l, role: l === 0 ? "owner" : "overseer", name: name ?? null };
      }),
      history: logRes.rows.map((r) => ({
        level: r.escalation_level,
        toRole: r.escalated_to_role,
        toName: r.escalated_to_name ?? null,
        byName: r.escalated_by_name ?? null,
        reason: r.reason,
        automatic: r.automatic,
        at: r.escalated_at,
      })),
    });
  } catch (err) {
    return dbError(err);
  }
}
