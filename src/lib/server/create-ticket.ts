import "server-only";
import type { PoolClient } from "pg";
import type { IntakeRouting } from "@/lib/iris/store";
import { fileHostedClassFeedback } from "./info-only";
import { slaTargetsFor } from "./sla-targets";
import { evaluateRoutingRules, selectBestAssignee, type AssignableEmployee, type RoutingRuleRow } from "@/lib/iris/routing-engine";
import { decideOwnership, policyCollectedInfo, type AiRouting, type PolicyDecision } from "@/lib/iris/ownership-policy";
import { planReroute, type RerouteResult } from "@/lib/iris/reroute";
import { isAboutTrainer, statedTrainer, trainerRouteFor } from "@/lib/iris/trainer-routing";
import { accountableOwner, isPastDue, ownersOf, storedOverseers } from "@/lib/iris/accountability";
import { readStaff } from "./trainer-owners";

/**
 * The one way a new ticket is routed and filed. The app, the assistant and email intake all
 * come through here, so department, owner, escalation chain and SLA cannot
 * differ by how a ticket arrived. A ticket about a trainer only ever goes to that trainer's
 * managers or an admin (lib/iris/trainer-routing.ts).
 *
 * Every function expects `search_path` to include `iris`.
 */

export type TicketPriority = "P0" | "P1" | "P2" | "P3";

export type NewTicket = {
  title: string;
  description: string;
  category: string;
  subcategory: string | null;
  priority: TicketPriority;
  source: string;
  studioCode: string | null;
  /** City to route by when no studio is known. */
  cityHint?: string | null;
  /** Department suggested by the form, the assistant or the classifier. */
  departmentCode: string | null;
  tags: string[];
  reporterEmployeeId: string | null;
  createdByUserId?: string | null;
  idempotencyKey?: string | null;

  /** The filer picked department and owner by hand: their choice stands. */
  manualRouting?: boolean;
  manualPriority?: boolean;
  /** Skip the rulebook and use the given owners (admins only; the caller checks). */
  overrideOwners?: boolean;
  /** false: ignore Settings > Routing rules. */
  applyRoutingRules?: boolean;
  assigneeId?: string | null;
  assigneeIds?: string[];
  departmentCodes?: string[];
  /** The rulebook entry the AI picked; keywords decide when it is missing. */
  aiRouting?: AiRouting | null;
  /** The trainer it is about, when known before the answers are saved (previews). */
  trainerName?: string | null;
  /** Used only when no rule names an owner, and only inside the ticket's department. */
  suggestedOwnerId?: string | null;

  affectedClient?: string | null;
  clientMomenceId?: string | null;
  membershipId?: string | null;
  bookingId?: string | null;
  businessImpact?: string | null;
  operationalImpact?: string | null;
  severity?: string | null;
  recommendedResolution?: string | null;
  collectedInfo?: Record<string, unknown>;
};

export type RoutedTicket = {
  priority: TicketPriority;
  departmentCode: string | null;
  departmentCodes: string[];
  assigneeId: string | null;
  assigneeIds: string[];
  /** Private routing facts merged into collected_info. */
  info: Record<string, unknown>;
  /** Why this owner, for the preview shown while reporting. */
  ownerSource: OwnerSource | null;
  policy: PolicyDecision | null;
  routedByRule: string | null;
};
type OwnerSource = "policy" | "ai" | "workload" | "head";

async function routingSettings(c: PoolClient) {
  const { rows } = await c.query<{ key: string; value: unknown }>(
    `select key, value from app_settings
      where key in ('routing.auto_assign', 'routing.load_balance', 'routing.studio_affinity',
                    'routing.round_robin_fallback', 'routing.require_acknowledgment', 'ai.auto_investigate')`,
  );
  const v = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    flags: {
      autoAssign: v["routing.auto_assign"] !== false,
      loadBalance: v["routing.load_balance"] !== false,
      studioAffinity: v["routing.studio_affinity"] !== false,
      roundRobinFallback: v["routing.round_robin_fallback"] !== false,
      requireAcknowledgment: v["routing.require_acknowledgment"] === true,
    },
    autoInvestigate: v["ai.auto_investigate"] === true,
  };
}
type RoutingSettings = Awaited<ReturnType<typeof routingSettings>>;

async function studioCity(c: PoolClient, code: string | null): Promise<string | null> {
  if (!code) return null;
  return (await c.query<{ city: string }>("select city from studios where code = $1 limit 1", [code])).rows[0]?.city ?? null;
}

/** The least busy suitable person in a department, or its head when nobody fits. */
async function ownerInDepartment(
  c: PoolClient,
  i: { departmentCode: string; studioCode: string | null; suggestedOwnerId?: string | null },
  flags: RoutingSettings["flags"],
): Promise<{ id: string; source: OwnerSource } | null> {
  const employees = (
    await c.query<AssignableEmployee>(
      `select id, name, department_code, studio_codes, availability, workload, max_workload, escalation_order, is_active
         from employees where is_active = true`,
    )
  ).rows;
  if (i.suggestedOwnerId && employees.some((e) => e.id === i.suggestedOwnerId && e.department_code === i.departmentCode)) {
    return { id: i.suggestedOwnerId, source: "ai" };
  }
  if (!flags.autoAssign) return null;
  const best = selectBestAssignee(employees, { departmentCode: i.departmentCode, studioCode: i.studioCode, flags });
  if (best) return { id: best, source: "workload" };
  const head = (
    await c.query<{ id: string }>(
      "select h.id from departments d join employees h on h.id = d.head_employee_id and h.is_active where d.code = $1",
      [i.departmentCode],
    )
  ).rows[0]?.id;
  return head ? { id: head, source: "head" } : null;
}

/** The named trainer in the shape statedTrainer() reads. */
const trainerFacts = (name: string | null) => (name ? { intake: { trainer: { name } } } : null);

/** Department, priority, owners and escalation chain for a new ticket. Writes nothing. */
export async function routeTicket(c: PoolClient, t: NewTicket, given?: RoutingSettings): Promise<RoutedTicket> {
  const settings = given ?? (await routingSettings(c));
  const city = (await studioCity(c, t.studioCode)) ?? t.cityHint ?? null;
  const rules = (
    await c.query<RoutingRuleRow>(
      "select id, name, condition, department_code, priority, sort_order, is_active from routing_rules where is_active = true order by sort_order, name",
    )
  ).rows;

  // 1. Settings > Routing rules.
  const routed = evaluateRoutingRules(rules, {
    category: t.category,
    subcategory: t.subcategory,
    priority: t.priority,
    studioCode: t.studioCode,
    studioCity: city,
    departmentCode: t.departmentCode,
    source: t.source,
    tags: t.tags,
    title: t.title,
    description: t.description,
  });
  const useRules = t.applyRoutingRules !== false;
  const ruleDepartment = routed.matchedRule?.department_code && routed.matchedRule.department_code !== "Any" ? routed.matchedRule.department_code : null;
  let departmentCode = t.departmentCode ? (!useRules || t.manualRouting ? t.departmentCode : (ruleDepartment ?? t.departmentCode)) : routed.departmentCode;
  // A rule never changes a P0 or a priority picked by hand.
  const priority = !useRules || t.manualPriority || t.priority === "P0" || !routed.matchedRule ? t.priority : (routed.priority as TicketPriority);

  // 2. The ownership rulebook wins over suggestions, unless someone chose by hand.
  let assigneeId = t.assigneeId ?? null;
  let assigneeIds = t.assigneeIds ?? [];
  let departmentCodes = t.departmentCodes ?? [];
  const info: Record<string, unknown> = {};
  let ownerSource: OwnerSource | null = null;
  let policy: PolicyDecision | null = null;
  const staff = await withFullAccess(c, () => readStaff(c));
  const trainerName = t.trainerName ?? statedTrainer(t.collectedInfo);
  const ruled = decideOwnership(
    {
      category: t.category, subcategory: t.subcategory, title: t.title, description: t.description,
      studioCode: t.studioCode, studioCity: city, reporterEmployeeId: t.reporterEmployeeId, departmentCode, trainerName, staff,
    },
    undefined,
    t.aiRouting,
  );
  // About a trainer: a hand-picked owner stands only if it is one of their managers or an
  // admin. Anyone else (the trainer, another trainer, other staff) falls back to the rulebook.
  let handPicked = Boolean(t.manualRouting || t.overrideOwners);
  const aboutTrainer = isAboutTrainer({ category: t.category, collectedInfo: { _routing: { rule: ruled?.rule } } });
  if (aboutTrainer && handPicked) {
    const { allowed } = trainerRouteFor(
      { title: t.title, description: t.description, studioCode: t.studioCode, studioCity: city, collectedInfo: trainerFacts(trainerName) },
      staff,
    );
    if (assigneeId && !allowed.includes(assigneeId)) assigneeId = null;
    assigneeIds = assigneeIds.filter((id) => allowed.includes(id));
    assigneeId ??= assigneeIds[0] ?? null;
    handPicked = Boolean(assigneeId);
  }
  if (handPicked && t.manualRouting) {
    assigneeId ??= assigneeIds[0] ?? null;
    if (aboutTrainer && ruled) Object.assign(info, policyCollectedInfo(ruled));
    info._routing = { ...(aboutTrainer ? { rule: ruled?.rule } : {}), decided_by: "manual", department: departmentCode, owner: assigneeId };
    if (departmentCode) departmentCodes = [...new Set([departmentCode, ...departmentCodes])];
  } else if (!handPicked) {
    policy = ruled;
    if (policy) {
      ownerSource = "policy";
      assigneeId = policy.assigneeId;
      assigneeIds = policy.ownerIds;
      departmentCodes = [...new Set([...policy.departmentCodes, ...departmentCodes])];
      departmentCode = policy.departmentCodes[0];
      Object.assign(info, policyCollectedInfo(policy));
    }
  }

  // 3. No rule named anyone: someone in the department.
  if (!assigneeId && !assigneeIds.length && departmentCode) {
    const picked = await ownerInDepartment(c, { departmentCode, studioCode: t.studioCode, suggestedOwnerId: t.suggestedOwnerId }, settings.flags);
    assigneeId = picked?.id ?? null;
    ownerSource = picked?.source ?? null;
  }

  if (routed.matchedRule) info._routed_by_rule = routed.matchedRule.name;
  if (settings.flags.requireAcknowledgment && (assigneeId || assigneeIds.length)) info._requires_acknowledgment = true;
  return { priority, departmentCode, departmentCodes, assigneeId, assigneeIds, info, ownerSource, policy, routedByRule: routed.matchedRule?.name ?? null };
}

/**
 * Who a report would go to and when it would be due, worked out exactly as filing it would.
 * Shown to the reporter before they file.
 */
export async function previewRouting(c: PoolClient, t: NewTicket): Promise<IntakeRouting & { priority: TicketPriority }> {
  const r = await routeTicket(c, t);
  const owner = r.assigneeId ?? r.assigneeIds[0] ?? null;
  const names = (
    await c.query<{ department: string | null; owner: string | null }>(
      "select (select name from departments where code = $1) as department, (select name from employees where id = $2) as owner",
      [r.departmentCode, owner],
    )
  ).rows[0];
  const targets = await slaTargetsFor(c, r.priority, new Date());
  return {
    priority: r.priority,
    departmentCode: r.departmentCode,
    departmentName: names?.department ?? r.departmentCode,
    owner: owner ? { id: owner, name: names?.owner ?? owner, source: r.ownerSource ?? "workload" } : null,
    sla: targets
      ? {
          priority: r.priority,
          slaResponseTarget: new Date(targets.slaResponseTarget).toISOString(),
          slaResolutionTarget: new Date(targets.slaResolutionTarget).toISOString(),
        }
      : null,
    routedByRule: r.routedByRule,
    ownershipRule: r.policy?.label ?? null,
    ruleId: r.policy?.rule ?? null,
    alsoRuleIds: r.policy?.alsoRules ?? [],
    departmentCodes: r.departmentCodes.length ? r.departmentCodes : r.departmentCode ? [r.departmentCode] : [],
    decidedBy: r.policy?.decidedBy ?? null,
  };
}

/** Routes and files a ticket. Returns its id; the caller sends notices once the transaction commits. */
export async function createTicket(c: PoolClient, t: NewTicket): Promise<string> {
  const settings = await routingSettings(c);
  const r = await routeTicket(c, t, settings);
  const notes = settings.autoInvestigate
    ? `[Auto-Investigation Enabled]\n• Category: ${t.category}${t.subcategory ? ` › ${t.subcategory}` : ""}\n• Routed Department: ${r.departmentCode ?? "Unassigned"} (${r.priority})\n• Next Step: Verify studio/member details and confirm initial response before SLA target.`
    : null;

  const { rows } = await c.query<{ id: string; created_at: Date }>(
    `insert into tickets (title, description, category, subcategory, priority, studio_code, department_code,
       assignee_id, reporter_id, affected_client, client_momence_id, membership_id, booking_id,
       business_impact, operational_impact, severity, recommended_resolution, investigation_notes, tags, source,
       collected_info, created_by_user_id, department_codes, assignee_ids, idempotency_key)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22,$23,$24,$25)
     returning id, created_at`,
    [
      t.title, t.description, t.category, t.subcategory, r.priority, t.studioCode, r.departmentCode,
      r.assigneeId, t.reporterEmployeeId, t.affectedClient ?? null, t.clientMomenceId ?? null, t.membershipId ?? null, t.bookingId ?? null,
      t.businessImpact ?? null, t.operationalImpact ?? null, t.severity ?? null, t.recommendedResolution ?? null, notes, t.tags, t.source,
      JSON.stringify({ ...(t.collectedInfo ?? {}), ...r.info }), t.createdByUserId ?? null, r.departmentCodes, r.assigneeIds, t.idempotencyKey ?? null,
    ],
  );
  const { id, created_at } = rows[0];

  const targets = await slaTargetsFor(c, r.priority, created_at ? new Date(created_at) : new Date());
  if (targets) {
    await c.query("update tickets set sla_response_target = $2, sla_resolution_target = $3 where id = $1", [
      id, targets.slaResponseTarget, targets.slaResolutionTarget,
    ]);
  }
  await fileHostedClassFeedback(c, id);
  return id;
}

/**
 * Moving a ticket to another team can take it out of sight of the person who made the change
 * (a manager handing it to another department), and row security refuses such an update. The
 * change itself was already checked, so IRIS's own follow-up runs with full access.
 */
export async function withFullAccess<T>(c: PoolClient, fn: () => Promise<T>): Promise<T> {
  const role = (await c.query<{ role: string }>("select current_setting('role') as role")).rows[0].role;
  if (role !== "iris_app") return fn();
  await c.query("reset role");
  // On an error the transaction is lost and rolled back, which restores the role too.
  const result = await fn();
  await c.query("set local role iris_app");
  return result;
}

type RoutingRow = {
  category: string; subcategory: string | null; studio_code: string | null; title: string; description: string | null;
  department_code: string | null; assignee_id: string | null; assignee_ids: string[] | null; escalation_level: number; status: string;
  tags: string[] | null; collected_info: Record<string, any> | null; metadata: Record<string, any> | null;
  sla_status: string | null; sla_resolution_target: Date | null;
};
const ROUTING_COLUMNS = "category, subcategory, studio_code, title, description, department_code, assignee_id, assignee_ids, escalation_level, status, tags, collected_info, metadata, sla_status, sla_resolution_target";

const heldBy = (t: RoutingRow) => ({
  assigneeId: t.assignee_id ?? undefined, assigneeIds: t.assignee_ids ?? [], escalationLevel: t.escalation_level,
  collectedInfo: t.collected_info ?? undefined, slaResolutionTarget: t.sla_resolution_target ?? undefined,
}) as Parameters<typeof accountableOwner>[0];

/** Handed on after its deadline: the delay stays on the record of whoever had it then. */
function lateOwner(t: RoutingRow, nextOwner: string | null): Record<string, unknown> {
  if (!t.assignee_id || !t.sla_resolution_target || nextOwner === t.assignee_id) return {};
  if (!isPastDue({ slaResolutionTarget: t.sla_resolution_target, slaStatus: t.sla_status, status: t.status } as unknown as Parameters<typeof isPastDue>[0])) return {};
  return { _late_owner: { id: accountableOwner(heldBy(t)), target: new Date(t.sla_resolution_target).toISOString() } };
}

/** Read before an edit and hand to rerouteTicket after it. */
export async function routingFacts(c: PoolClient, id: string): Promise<RoutingRow | null> {
  return (await c.query<RoutingRow>(`select ${ROUTING_COLUMNS} from tickets where id = $1`, [id])).rows[0] ?? null;
}

/**
 * Re-applies the rulebook after a ticket's category, sub-category or studio changed: new
 * owners, departments and escalation chain. Leaves finished tickets, owners picked by hand,
 * re-check tickets and locked imports alone. Escalation starts again at the new first owner.
 */
export function rerouteTicket(c: PoolClient, id: string, before: RoutingRow): Promise<RerouteResult> {
  return withFullAccess(c, async () => {
    const result = await reroute(c, id, before);
    await keepToTrainerManagers(c, id, before);
    return result;
  });
}

/**
 * A ticket that has just become about a trainer, or moved studio, keeps only owners who may
 * have it (that trainer's managers and admins), even when they were picked by hand. One that
 * is no longer about a trainer loses the rule that limited it.
 */
export function holdToTrainerManagers(c: PoolClient, id: string, before: RoutingRow): Promise<void> {
  return withFullAccess(c, () => keepToTrainerManagers(c, id, before));
}

async function keepToTrainerManagers(c: PoolClient, id: string, before: RoutingRow): Promise<void> {
  const now = await routingFacts(c, id);
  if (!now) return;
  const recategorised = now.category !== before.category || (now.subcategory ?? "") !== (before.subcategory ?? "");
  if (!recategorised && now.studio_code === before.studio_code) return;
  if (!isAboutTrainer({ category: now.category, collectedInfo: now.collected_info })) return;
  const staff = await readStaff(c);
  const city = await studioCity(c, now.studio_code);
  const policy = decideOwnership({
    category: now.category, subcategory: now.subcategory, title: now.title, description: now.description ?? "",
    studioCode: now.studio_code, studioCity: city, reporterEmployeeId: null, departmentCode: now.department_code,
    trainerName: statedTrainer(now.collected_info), staff,
  });
  if (recategorised && !isAboutTrainer({ category: now.category, collectedInfo: { _routing: { rule: policy?.rule } } })) {
    await c.query("update tickets set collected_info = collected_info #- '{_routing,rule}' where id = $1", [id]);
    return;
  }
  const route = trainerRouteFor({ title: now.title, description: now.description, studioCode: now.studio_code, studioCity: city, collectedInfo: now.collected_info }, staff);
  const had = [...new Set([now.assignee_id, ...(now.assignee_ids ?? [])].filter((x): x is string => Boolean(x)))];
  const kept = had.filter((x) => route.allowed.includes(x));
  if (kept.length && kept.length === had.length) return;
  // Someone overseeing it stays an overseer; losing the owner doesn't make them the owner.
  const keptOwners = ownersOf(heldBy(now)).filter((x) => route.allowed.includes(x));
  const owners = keptOwners.length ? keptOwners : route.owners;
  const overseers = storedOverseers(now.collected_info).filter((o) => route.allowed.includes(o.id) && !owners.includes(o.id));
  const watching = overseers.filter((o) => o.level <= now.escalation_level).map((o) => o.id);
  await c.query(
    `update tickets set assignee_id = $2, assignee_ids = $3, collected_info = coalesce(collected_info, '{}'::jsonb) || $4::jsonb where id = $1`,
    [
      id, owners[0], [...new Set([...owners, ...watching])],
      JSON.stringify({ ...(policy ? policyCollectedInfo(policy) : {}), ...(now.collected_info?._overseers ? { _overseers: overseers } : {}), ...lateOwner(now, owners[0]) }),
    ],
  );
  await c.query(
    `insert into ticket_activities (ticket_id, activity_type, description, actor_name) values ($1, 'reassigned', $2, 'IRIS')`,
    [id, "This is about a trainer, so it is now only with their managers"],
  );
}

async function reroute(c: PoolClient, id: string, before: RoutingRow): Promise<RerouteResult> {
  const now = await routingFacts(c, id);
  if (!now || ["resolved", "closed"].includes(now.status)) return { change: false, reason: "same" };
  const staff = await readStaff(c);
  const facts = async (r: RoutingRow) => ({
    category: r.category, subcategory: r.subcategory, title: r.title, description: r.description ?? "",
    studioCode: r.studio_code, studioCity: await studioCity(c, r.studio_code), departmentCode: r.department_code,
    trainerName: statedTrainer(r.collected_info), staff,
  });
  const plan = planReroute({
    before: await facts(before),
    after: await facts(now),
    assigneeId: now.assignee_id,
    escalationLevel: now.escalation_level,
    tags: now.tags,
    routing: now.collected_info?._routing ?? null,
    locked: Boolean(now.metadata?.lock_assignment),
  });
  if (!plan.change) return plan;
  const p = plan.decision;
  await c.query(
    `update tickets
        set assignee_id = $2, assignee_ids = $3, department_code = $4, department_codes = $5,
            escalation_level = 0,
            status = case when status = 'escalated' then 'open' else status end,
            collected_info = (coalesce(collected_info, '{}'::jsonb)
              - '_escalation_l2' - '_escalation_l3' - '_escalation_chain' - '_escalation_owners' - '_overseers' - '_routed_by_rule') || $6::jsonb
      where id = $1`,
    [id, p.assigneeId, p.ownerIds, p.departmentCodes[0], p.departmentCodes, JSON.stringify({ ...policyCollectedInfo(p), ...lateOwner(now, p.assigneeId) })],
  );
  await c.query(
    `insert into ticket_activities (ticket_id, activity_type, description, actor_name) values ($1, 'reassigned', $2, 'IRIS')`,
    [id, `Routed again after the change: ${p.label}`],
  );
  return plan;
}

/**
 * A ticket handed to a department it wasn't in gets an owner from that department, and
 * escalates through that owner's manager and department head from then on.
 */
export async function ownerForDepartment(c: PoolClient, id: string, departmentCode: string, previousDepartments: string[]): Promise<void> {
  if (previousDepartments.includes(departmentCode)) return;
  await withFullAccess(c, () => handToDepartment(c, id, departmentCode));
}

async function handToDepartment(c: PoolClient, id: string, departmentCode: string): Promise<void> {
  const t = (
    await c.query(
      `select t.status, t.studio_code, t.metadata, t.category, t.collected_info, e.department_code as owner_department
         from tickets t left join employees e on e.id = t.assignee_id where t.id = $1`,
      [id],
    )
  ).rows[0];
  if (!t || ["resolved", "closed"].includes(t.status) || t.metadata?.lock_assignment || t.owner_department === departmentCode) return;
  // About a trainer: the department may change, but it stays with that trainer's managers.
  if (isAboutTrainer({ category: t.category, collectedInfo: t.collected_info })) return;
  const settings = await routingSettings(c);
  const owner = (await ownerInDepartment(c, { departmentCode, studioCode: t.studio_code }, settings.flags))?.id;
  if (!owner) return;
  const facts = await routingFacts(c, id);
  await c.query(
    `update tickets
        set assignee_id = $2, assignee_ids = array[$2]::text[], escalation_level = 0,
            status = case when status = 'escalated' then 'open' else status end,
            collected_info = (coalesce(collected_info, '{}'::jsonb)
              - '_escalation_l2' - '_escalation_l3' - '_escalation_chain' - '_escalation_owners' - '_overseers' - '_ownership_rule' - '_routed_by_rule')
              || jsonb_build_object('_routing', jsonb_build_object('decided_by', 'manual', 'department', $3::text, 'owner', $2::text)) || $4::jsonb
      where id = $1`,
    [id, owner, departmentCode, JSON.stringify(facts ? lateOwner(facts, owner) : {})],
  );
}
