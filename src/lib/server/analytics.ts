import "server-only";
import { withUser } from "./db";
import { SAFETY_IGNORE, SAFETY_PATTERN } from "./info-only";
import { computeAnalytics, drill, earliest } from "@/lib/analytics/compute";
import { PRESETS, compareRange, presetRange, type CompareId, type DateRange, type PresetId } from "@/lib/analytics/period";
import type { Dim, Fact, Filters, Names, Query, Reopen, Slice } from "@/lib/analytics/types";

/**
 * Loads the tickets Analytics works from. One slim read under the caller's row-level security
 * (so managers and executives only ever see numbers for tickets they can open), then every
 * figure is computed by lib/analytics/compute.
 */
const MAX_ROWS = 100_000;
const D = (k: string) => `nullif(trim(t.collected_info#>>'{intake,details,${k}}'), '')`;
const ms = (c: string) => `(extract(epoch from ${c}) * 1000)::float8`;

const SQL = `
  select t.id, t.ticket_id as ref, t.title, t.category, t.subcategory, t.priority, t.status,
         t.studio_code as studio, t.department_code as department, t.assignee_id as owner, t.source,
         ${ms("t.created_at")} as "createdAt",
         case when t.status in ('resolved', 'closed') then ${ms("coalesce(t.resolved_at, t.updated_at)")} end as "doneAt",
         ${ms("t.first_response_at")} as "respondedAt",
         ${ms("t.sla_response_target")} as "responseDue",
         ${ms("t.sla_resolution_target")} as "resolutionDue",
         t.sla_status = 'paused' and t.status not in ('resolved', 'closed') as "slaPaused",
         coalesce(t.escalation_level, 0) as escalation,
         'info-only' = any(coalesce(t.tags, '{}')) as "infoOnly",
         coalesce(t.metadata->>'legacy_import', '') = 'true' as legacy,
         t.affected_client as member,
         nullif(nullif(trim(t.client_momence_id), ''), 'manual') as "memberId",
         coalesce(nullif(trim(t.equipment), ''),
                  case when ${D("bikeNumber")} ~ '^\\d+$' then 'Bike #' || ${D("bikeNumber")} end,
                  ${D("equipmentItem")}, ${D("acUnit")}) as asset,
         ${D("sentiment")} as sentiment,
         coalesce(nullif(trim(t.resolution_summary), ''), nullif(trim(t.resolution), '')) is not null as "hasResolution",
         ('info-only' = any(coalesce(t.tags, '{}'))
           and regexp_replace(concat_ws(' ', t.title, t.description), $2, ' ', 'gi') ~* $3) as "safetyWords"
    from tickets t
   where t.created_at >= to_timestamp($1::float8 / 1000)
      or t.status not in ('resolved', 'closed')
      or coalesce(t.resolved_at, t.updated_at) >= to_timestamp($1::float8 / 1000)
   order by t.created_at desc
   limit ${MAX_ROWS}`;

async function load(userId: string, q: Query): Promise<{ facts: Fact[]; reopens: Reopen[]; names: Names }> {
  const since = earliest(q);
  return withUser(userId, async (c) => {
    const facts = (await c.query<Fact>(SQL, [since, SAFETY_IGNORE, SAFETY_PATTERN])).rows;
    const reopens = (
      await c.query<Reopen>(
        `select a.ticket_id as id, ${ms("a.created_at")} as at from ticket_activities a
          where a.activity_type = 'reopened' and a.created_at >= to_timestamp($1::float8 / 1000)`,
        [since],
      )
    ).rows;
    const studios = (await c.query<{ code: string; name: string }>("select code, name from studios")).rows;
    const departments = (await c.query<{ code: string; name: string }>("select code, name from departments")).rows;
    const people = (await c.query<{ id: string; name: string; max_workload: number }>("select id, name, max_workload from employees")).rows;
    return {
      facts, reopens,
      names: {
        studios: Object.fromEntries(studios.map((s) => [s.code, s.name])),
        departments: Object.fromEntries(departments.map((d) => [d.code, d.name])),
        owners: Object.fromEntries(people.map((p) => [p.id, p.name])),
        capacity: Object.fromEntries(people.map((p) => [p.id, Number(p.max_workload) || 0])),
      },
    };
  });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const list = (sp: URLSearchParams, k: string) => (sp.get(k) ?? "").split("|").map((x) => x.trim()).filter(Boolean).slice(0, 60);

/** Reads ?preset&from&to&compare&studio&department&priority&category&source&owner. Lists are "|" separated. */
export function parseQuery(sp: URLSearchParams, now = Date.now()): Query {
  const p = sp.get("preset") as PresetId | null;
  const preset: PresetId = p && PRESETS.some((x) => x.id === p) ? p : "last_month";
  const from = sp.get("from") ?? "", to = sp.get("to") ?? "";
  const custom: DateRange | undefined = DAY.test(from) && DAY.test(to) && !Number.isNaN(Date.parse(from)) && !Number.isNaN(Date.parse(to)) ? { from, to } : undefined;
  const range = presetRange(preset, now, custom);
  const cp = sp.get("compare");
  const compareId: CompareId = cp === "last_year" || cp === "none" ? cp : "previous";
  const filters: Filters = { studios: list(sp, "studio"), departments: list(sp, "department"), priorities: list(sp, "priority"), categories: list(sp, "category"), sources: list(sp, "source"), owners: list(sp, "owner") };
  return { preset, range, compareId, compare: compareRange(range, compareId), filters, now };
}

export async function runAnalytics(userId: string, q: Query) {
  const { facts, reopens, names } = await load(userId, q);
  return { result: computeAnalytics(facts, reopens, q, names), facts, names, truncated: facts.length >= MAX_ROWS };
}

export async function runDrill(userId: string, q: Query, slice: Slice, where: Partial<Record<Dim, string>>, on?: DateRange) {
  const { facts, reopens, names } = await load(userId, q);
  return { rows: drill(facts, reopens, q, slice, where, on), names };
}
