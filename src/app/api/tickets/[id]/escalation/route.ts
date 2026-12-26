import { NextResponse, type NextRequest } from "next/server";
import { pool, withUser } from "@/lib/server/db";
import { loadStaff } from "@/lib/server/trainer-owners";
import { isAboutTrainer, trainerRouteFor } from "@/lib/iris/trainer-routing";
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
                t.assignee_id, a.name as assignee_name,
                m.id as manager_id, m.name as manager_name,
                l2.id as policy_l2_id, l2.name as policy_l2_name,
                l3.id as policy_l3_id, l3.name as policy_l3_name,
                h.id as dept_head_id, h.name as dept_head_name,
                (select jsonb_object_agg(o.key, e.name) from jsonb_each_text(t.collected_info->'_escalation_owners') o
                   join iris.employees e on e.id = o.value) as held_by
           from iris.tickets t
           left join iris.employees a on a.id = t.assignee_id
           left join iris.employees l2 on l2.id = t.collected_info->>'_escalation_l2' and l2.is_active
           left join iris.employees l3 on l3.id = t.collected_info->>'_escalation_l3' and l3.is_active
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
          where key in ('ops.escalate_after_breach_hours','ops.escalation_max_level')`,
      ),
    ]);

    const t = ticketRes.rows[0];
    if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // About a trainer: the next rungs are Anisha, then Mitali, whatever the ticket stored.
    if (isAboutTrainer({ category: t.category, collectedInfo: t.collected_info })) {
      const staff = await loadStaff();
      const { chain } = trainerRouteFor({ title: t.title, description: t.description, studioCode: t.studio_code, collectedInfo: t.collected_info }, staff);
      const name = (x?: string) => staff.find((e) => e.id === x)?.name ?? null;
      t.policy_l2_name = name(chain[0]);
      t.policy_l3_name = name(chain[1]);
      t.manager_name = null;
      t.dept_head_name = null;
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
    let nextEscalationAt: string | null = null;
    if (open && t.sla_resolution_target && level < maxLevel && t.sla_status !== "paused") {
      const lastEscalatedAt = (logRes.rows as { escalated_at?: string }[])[0]?.escalated_at ?? null;
      nextEscalationAt =
        nextEscalationDue({ status: t.status, slaStatus: t.sla_status, slaResolutionTarget: t.sla_resolution_target, escalationLevel: level, lastEscalatedAt }, { afterBreachHours, maxLevel })?.toISOString() ?? null;
    }

    return NextResponse.json({
      level,
      maxLevel,
      afterBreachHours,
      slaStatus: t.sla_status,
      slaResolutionTarget: t.sla_resolution_target,
      nextEscalationAt,
      // Who holds each rung: levels already passed show the person who actually held
      // them (remembered in _escalation_owners: key N = owner just before reaching level N),
      // the current level shows the current assignee, levels ahead show the policy target.
      // The reporting manager / dept head are looked up from the CURRENT assignee, so they
      // are only meaningful for levels the ticket hasn't reached yet.
      ladder: [
        { level: 0, role: "owner", planned: null as string | null },
        { level: 1, role: t.policy_l2_name ? "escalation owner" : "reporting manager", planned: t.policy_l2_name ?? t.manager_name ?? null },
        { level: 2, role: t.policy_l3_name ? "escalation owner" : "department head", planned: t.policy_l3_name ?? t.dept_head_name ?? null },
        { level: 3, role: "admin", planned: null },
      ]
        .slice(0, Math.max(maxLevel, 3) + 1)
        .map((r) => {
          const held: Record<string, string> = t.held_by ?? {};
          const name =
            r.level === level ? (t.assignee_name ?? null)
            : r.level < level ? (held[String(r.level + 1)] ?? null)
            : r.planned;
          return { level: r.level, role: r.role, name };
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
