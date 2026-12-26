import "server-only";
import type { PoolClient } from "pg";
import { ownersOf, storedOverseers, type Overseer } from "@/lib/iris/accountability";
import { DEFAULT_ADMINS, isAboutTrainer, trainerRouteFor, type StaffMember } from "@/lib/iris/trainer-routing";

/**
 * Bringing somebody in above the owner. The owner keeps the ticket: an overseer is added
 * beside them (assignee_ids, so they can open it) and recorded in `_overseers`.
 */

export type EscalationSubject = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  studio_code: string | null;
  tags: string[] | null;
  escalation_level: number;
  assignee_id: string | null;
  assignee_ids: string[] | null;
  collected_info: Record<string, unknown> | null;
  manager_id: string | null;
  dept_head_id: string | null;
};

/** Columns and joins for EscalationSubject; `t` is tickets. */
export const SUBJECT_COLUMNS = `t.id, t.title, t.description, t.category, t.studio_code, t.tags, t.escalation_level,
       t.assignee_id, t.assignee_ids, t.collected_info, m.id as manager_id, h.id as dept_head_id`;
export const SUBJECT_JOINS = `
  left join iris.employees m on m.name = (select e.reporting_manager from iris.employees e where e.id = t.assignee_id)
                            and m.is_active and not m.exclude_from_escalation
  left join iris.departments d on d.code = t.department_code
  left join iris.employees h on h.id = d.head_employee_id and h.is_active and not h.exclude_from_escalation`;

/** SQL: is employee $1 overseeing ticket `t` now? Same rule as overseersOf(). */
export const OVERSEES = `(t.assignee_id is distinct from $1::text and exists (
  select 1 from jsonb_array_elements(case when jsonb_typeof(t.collected_info->'_overseers') = 'array' then t.collected_info->'_overseers' else '[]'::jsonb end) o
   where o->>'id' = $1::text and (o->>'level')::int <= t.escalation_level))`;

export type Raised = { owner: string | null; ids: string[]; overseers: Overseer[]; added: { id: string; name: string } | null; role: string };

/**
 * Who comes in at `level`, and the ticket's people afterwards.
 * Order: the routing rulebook's chain, then the owner's manager, the department head, and
 * an admin. About a trainer it is only Anisha, then Mitali; any other staff still on it
 * come off (safety, refund and payment tickets keep their own order, all admins).
 */
export function raise(t: EscalationSubject, level: number, staff: readonly StaffMember[]): Raised {
  const info = t.collected_info ?? {};
  const known = new Set(staff.map((e) => e.id));
  const held = { assigneeId: t.assignee_id ?? undefined, assigneeIds: t.assignee_ids ?? [], escalationLevel: t.escalation_level, collectedInfo: info };
  let owners = ownersOf(held);
  const kept = storedOverseers(info).filter((o) => o.level < level && o.id !== t.assignee_id);
  const stored = Array.isArray(info._escalation_chain) ? (info._escalation_chain as string[]) : [];
  const str = (v: unknown) => (typeof v === "string" ? v : null);

  let order: (string | null)[];
  let rule = false;
  const own = str((info._routing as { rule?: string } | undefined)?.rule);
  if (isAboutTrainer({ category: t.category, collectedInfo: info })) {
    const route = trainerRouteFor({ title: t.title, description: t.description, studioCode: t.studio_code, collectedInfo: info }, staff);
    const own_order = ["safety_legal", "refunds", "accounts"].includes(own ?? "");
    order = (own_order ? [...stored.slice(level - 1), ...route.chain] : route.chain).filter((id) => route.allowed.includes(id));
    owners = owners.filter((id) => route.allowed.includes(id));
    if (!owners.length) owners = route.owners.slice(0, 1);
    rule = true;
  } else {
    order = [
      ...stored.slice(level - 1),
      ...(level === 1 ? [str(info._escalation_l2), t.manager_id] : []),
      ...(level <= 2 ? [str(info._escalation_l3), t.dept_head_id] : []),
      ...(t.tags?.includes("recurrence-check") ? [] : DEFAULT_ADMINS.slice(0, 2)),
    ];
    rule = stored.length > level - 1;
  }
  const owner = (t.assignee_id && owners.includes(t.assignee_id) ? t.assignee_id : owners[0]) ?? null;
  const id = order.find((x): x is string => Boolean(x) && known.has(x!) && x !== owner && !kept.some((o) => o.id === x)) ?? null;
  const overseers = id ? [...kept, { id, level }] : kept;
  const watching = overseers.map((o) => o.id);
  return {
    owner,
    ids: [...new Set([...(owner ? [owner] : []), ...owners.filter((x) => !watching.includes(x)), ...watching])],
    overseers,
    added: id ? { id, name: staff.find((e) => e.id === id)!.name } : null,
    role: rule ? "policy" : id && id === t.manager_id ? "manager" : id && id === t.dept_head_id ? "department_head" : "admin",
  };
}

/** What the ticket's history says when somebody is brought in. */
export function raisedNote(r: Raised, ownerName: string | null): string {
  const still = ownerName ? ` ${ownerName} is still the owner.` : "";
  return r.added ? `${r.added.name} is now overseeing.${still}` : `Nobody new to bring in.${still}`;
}

/** Saves the people. The trigger's "Owners: ..." line would call an overseer an owner, so it goes. */
export async function savePeople(c: PoolClient, id: string, r: Pick<Raised, "owner" | "ids" | "overseers">): Promise<void> {
  await c.query(
    `update iris.tickets set assignee_id = $2, assignee_ids = $3::text[],
            collected_info = coalesce(collected_info, '{}'::jsonb) || jsonb_build_object('_overseers', $4::jsonb)
      where id = $1`,
    [id, r.owner, r.ids, JSON.stringify(r.overseers)],
  );
  await c.query("delete from iris.ticket_activities where ticket_id = $1 and activity_type = 'reassigned' and description like 'Owners: %' and created_at = now()", [id]);
}

export async function loadSubject(c: PoolClient, id: string): Promise<EscalationSubject | null> {
  return (await c.query<EscalationSubject>(`select ${SUBJECT_COLUMNS} from iris.tickets t ${SUBJECT_JOINS} where t.id = $1 for update of t`, [id])).rows[0] ?? null;
}

/**
 * After a change by hand: brings people in when the level went up, and lets them go when it
 * came down or the ticket was reopened. Runs inside the caller's transaction.
 */
export async function syncOverseers(c: PoolClient, id: string, from: number, staff: readonly StaffMember[]): Promise<Raised | null> {
  let t = await loadSubject(c, id);
  if (!t) return null;
  const now = t.escalation_level;
  let r: Raised | null = null;
  for (let level = from + 1; level <= now; level++) {
    r = raise(t, level, staff);
    t = { ...t, assignee_id: r.owner, assignee_ids: r.ids, collected_info: { ...t.collected_info, _overseers: r.overseers } };
  }
  if (r) {
    await savePeople(c, id, r);
    return r;
  }
  const all = storedOverseers(t.collected_info);
  const keep = all.filter((o) => o.level <= now && o.id !== t!.assignee_id);
  if (keep.length === all.length) return null;
  const gone = all.filter((o) => !keep.includes(o) && o.id !== t!.assignee_id).map((o) => o.id);
  await savePeople(c, id, { owner: t.assignee_id, ids: (t.assignee_ids ?? []).filter((x) => !gone.includes(x)), overseers: keep });
  return null;
}
