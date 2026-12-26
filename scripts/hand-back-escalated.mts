/**
 * Give escalated tickets back to the owners they were taken from.
 * Escalation used to replace the owner; now it adds an overseer beside them. For open
 * tickets escalated the old way: the original owner leads again and whoever held the
 * ticket at each level since is recorded as overseeing it.
 *   npx tsx scripts/hand-back-escalated.mts          # dry run: prints the changes
 *   npx tsx scripts/hand-back-escalated.mts --apply  # writes them
 * Leaves out anyone who may not hold a ticket about a trainer. Safe to run twice.
 */
import pg from "pg";
import { isAboutTrainer, trainerRouteFor } from "../src/lib/iris/trainer-routing.ts";

const apply = process.argv.includes("--apply");
const url = process.env.NEON_DATABASE_URL;
if (!url) throw new Error("Set NEON_DATABASE_URL");
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });

const staff = (
  await pool.query(`select e.id, e.name, e.department_code, e.reporting_manager,
                           exists (select 1 from iris.users u where u.employee_id = e.id and u.is_active and u.role = 'admin') as is_admin
                      from iris.employees e where e.is_active`)
).rows.map((r) => ({ id: r.id as string, name: r.name as string, departmentCode: r.department_code as string, reportingManager: r.reporting_manager as string | null, isAdmin: r.is_admin as boolean }));
const name = (id: string) => staff.find((e) => e.id === id)?.name ?? id;

const { rows } = await pool.query(`
  select id, ticket_id, title, description, category, studio_code, assignee_id, assignee_ids, escalation_level, collected_info
    from iris.tickets
   where status not in ('resolved','closed') and escalation_level > 0
     and collected_info->'_escalation_owners' ? '1' and not (collected_info ? '_overseers')
   order by created_at`);

let changed = 0;
for (const t of rows) {
  // Key N is who held it just before level N, so N+1 (or today's owner) is who level N brought in.
  const held = t.collected_info._escalation_owners as Record<string, string>;
  const allowed = isAboutTrainer({ category: t.category, collectedInfo: t.collected_info })
    ? trainerRouteFor({ title: t.title, description: t.description, studioCode: t.studio_code, collectedInfo: t.collected_info }, staff).allowed
    : staff.map((e) => e.id);
  const owner = held["1"];
  if (!allowed.includes(owner)) {
    console.log(`${t.ticket_id}  skipped: ${name(owner)} can't hold it any more`);
    continue;
  }
  const overseers: { id: string; level: number }[] = [];
  for (let level = 1; level <= t.escalation_level; level++) {
    const id = level === t.escalation_level ? t.assignee_id : held[String(level + 1)];
    if (id && id !== owner && allowed.includes(id) && !overseers.some((o) => o.id === id)) overseers.push({ id, level });
  }
  const watching = overseers.map((o) => o.id);
  const ids = [...new Set([owner, ...(t.assignee_ids ?? []).filter((x: string) => allowed.includes(x) && !watching.includes(x)), ...watching])];
  changed++;
  console.log(`${t.ticket_id}  ${t.title.slice(0, 60)}\n    owner ${name(t.assignee_id)} -> ${name(owner)}; overseeing: ${watching.map(name).join(", ") || "nobody"}`);
  if (!apply) continue;
  const c = await pool.connect();
  try {
    await c.query("begin");
    const { rowCount } = await c.query(
      `update iris.tickets set assignee_id = $2, assignee_ids = $3::text[], collected_info = collected_info || jsonb_build_object('_overseers', $4::jsonb)
        where id = $1 and assignee_id = $5 and escalation_level = $6 and not (collected_info ? '_overseers')`,
      [t.id, owner, ids, JSON.stringify(overseers), t.assignee_id, t.escalation_level],
    );
    if (rowCount) {
      await c.query("insert into iris.ticket_activities (ticket_id, activity_type, description, actor_name) values ($1, 'escalated', $2, 'IRIS')", [
        t.id, `${name(owner)} is the owner again.${watching.length ? ` ${watching.map(name).join(" and ")} ${watching.length > 1 ? "are" : "is"} overseeing.` : ""}`,
      ]);
    } else console.log("    changed meanwhile, left alone");
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
console.log(`${changed} ticket(s) ${apply ? "handed back" : "would be handed back (dry run)"}.`);
await pool.end();
