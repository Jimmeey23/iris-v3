import "server-only";
import type { PoolClient } from "pg";

/**
 * Auto-links a ticket to others about the same thing, raised within 30 days of it:
 * the same equipment, area or class at the same studio, the same trainer, the same
 * member, or the same hosted-class partner. Links go both ways (related_ticket_ids)
 * and the reason is kept in collected_info._auto_links and the activity log.
 *
 * Run as the system (it reads and updates tickets the filer may not see).
 * Expects `search_path` to include `iris`. Never throws.
 */

const WINDOW_DAYS = 30;
const MAX_LINKS = 8;
const D = (a: string, k: string) => `nullif(lower(trim(${a}.collected_info#>>'{intake,details,${k}}')), '')`;

/** Normalised "what is this about" keys for a ticket alias. Null when not known. */
const sig = (a: string) => ({
  equipment: `coalesce(nullif(lower(trim(${a}.equipment)), ''),
                       case when ${D(a, "bikeNumber")} ~ '^\\d+$' then 'bike #' || ${D(a, "bikeNumber")} end,
                       ${D(a, "equipmentItem")}, ${D(a, "acUnit")}, ${D(a, "fireItem")})`,
  area: `coalesce(${D(a, "area")}, ${D(a, "fixtureLocation")})`,
  // Only where the ticket is about the trainer or the class (older tickets carry a
  // trainer name on unrelated issues, e.g. bike repairs).
  trainer: `(case when ${a}.category in ('Trainer Feedback', 'Class Experience')
              then nullif(coalesce(nullif(lower(trim(${a}.collected_info->>'trainer')), ''), ${D(a, "trainer")}), 'not named') end)`,
  klass: `coalesce(${D(a, "session")}, ${D(a, "sessionName")}, nullif(nullif(lower(trim(${a}.booking_id)), ''), 'manual'))`,
  member: `nullif(nullif(trim(${a}.client_momence_id), ''), 'manual')`,
  partner: `(case when length(coalesce(${D(a, "partnerName")}, ${D(a, "eventName")}, '')) > 5
                   and coalesce(${D(a, "partnerName")}, ${D(a, "eventName")}) <> 'event'
              then coalesce(${D(a, "partnerName")}, ${D(a, "eventName")}) end)`,
});

export async function autoLinkTicket(c: PoolClient, ticketId: string): Promise<string[]> {
  try {
    const s = sig("s"), t = sig("t");
    const { rows } = await c.query<{ id: string; ticket_id: string; reason: string; self_ticket: string }>(
      `with s as (select * from tickets where id = $1)
       select t.id, t.ticket_id, s.ticket_id as self_ticket,
              concat_ws('; ',
                case when ${s.equipment} is not null and ${t.equipment} = ${s.equipment} and t.studio_code = s.studio_code then 'same equipment (' || ${s.equipment} || ')' end,
                case when ${s.area} is not null and ${t.area} = ${s.area} and t.studio_code = s.studio_code then 'same area (' || ${s.area} || ')' end,
                case when ${s.trainer} is not null and ${t.trainer} = ${s.trainer} then 'same trainer (' || initcap(${s.trainer}) || ')' end,
                case when ${s.klass} is not null and ${t.klass} = ${s.klass} and t.studio_code is not distinct from s.studio_code then 'same class' end,
                case when ${s.member} is not null and ${t.member} = ${s.member} then 'same member' end,
                case when ${s.partner} is not null and ${t.partner} = ${s.partner} then 'same partner (' || initcap(${s.partner}) || ')' end
              ) as reason
         from tickets t, s
        where t.id <> s.id
          and t.created_at between s.created_at - make_interval(days => ${WINDOW_DAYS}) and s.created_at + make_interval(days => ${WINDOW_DAYS})
          and not (t.ticket_id = any(coalesce(s.related_ticket_ids, '{}')))
          and not ('trainer-assessment' = any(coalesce(t.tags, '{}')))
          -- Trainer Feedback is admin-only: never link it to a ticket others can see.
          and (coalesce(t.category, '') = 'Trainer Feedback') = (coalesce(s.category, '') = 'Trainer Feedback')
          and (
               (${s.equipment} is not null and ${t.equipment} = ${s.equipment} and t.studio_code = s.studio_code)
            or (${s.area} is not null and ${t.area} = ${s.area} and t.studio_code = s.studio_code)
            or (${s.trainer} is not null and ${t.trainer} = ${s.trainer})
            or (${s.klass} is not null and ${t.klass} = ${s.klass} and t.studio_code is not distinct from s.studio_code)
            or (${s.member} is not null and ${t.member} = ${s.member})
            or (${s.partner} is not null and ${t.partner} = ${s.partner})
          )
        order by abs(extract(epoch from (t.created_at - s.created_at)))
        limit ${MAX_LINKS}`,
      [ticketId],
    );
    if (!rows.length) return [];
    const self = rows[0].self_ticket;
    const links = Object.fromEntries(rows.map((r) => [r.ticket_id, r.reason]));
    await c.query(
      `update tickets set
         related_ticket_ids = array(select distinct x from unnest(coalesce(related_ticket_ids, '{}') || $2::text[]) x),
         collected_info = coalesce(collected_info, '{}'::jsonb) || jsonb_build_object('_auto_links', coalesce(collected_info->'_auto_links', '{}'::jsonb) || $3::jsonb)
       where id = $1`,
      [ticketId, rows.map((r) => r.ticket_id), JSON.stringify(links)],
    );
    for (const r of rows) {
      await c.query(
        `update tickets set
           related_ticket_ids = array(select distinct x from unnest(coalesce(related_ticket_ids, '{}') || array[$2::text]) x),
           collected_info = coalesce(collected_info, '{}'::jsonb) || jsonb_build_object('_auto_links', coalesce(collected_info->'_auto_links', '{}'::jsonb) || jsonb_build_object($2::text, $3::text))
         where id = $1`,
        [r.id, self, r.reason],
      );
    }
    await c.query(
      `insert into ticket_activities (ticket_id, activity_type, description, actor_name) values ($1, 'linked', $2, 'IRIS')`,
      [ticketId, `Auto-linked ${rows.map((r) => `${r.ticket_id} (${r.reason})`).join(", ")}`],
    );
    return rows.map((r) => r.ticket_id);
  } catch (e) {
    console.error("[auto-link]", ticketId, e instanceof Error ? e.message : e);
    return [];
  }
}
