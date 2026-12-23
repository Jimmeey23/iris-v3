-- ============================================================================
-- Data fixes that go with the December 2026 intake audit. Additive, re-runnable.
--
-- 1. Members and classes typed by hand were stored with the id "manual", so every one of
--    them looked like the same person and unrelated tickets were auto-linked as "same member".
--    Clears those ids and removes only the links they caused.
-- 2. The seeded AI limit (50,000 tokens a day for the whole team) ran out after about seven
--    reports. Raised only where it is still the untouched default.
-- 3. Indexes for GET /api/tickets?since=, which open tabs call every minute.
--
-- Run this in the IRIS database on Neon (console.neon.tech, SQL Editor). It stops before
-- changing anything if it is run somewhere else.
-- ============================================================================

begin;

do $$
begin
  if to_regclass('iris.tickets') is null or to_regclass('iris.app_settings') is null then
    raise exception 'Wrong database: this one has no IRIS tables. Nothing was changed. Run this in the IRIS database on Neon.';
  end if;
end $$;

set local search_path = iris;

alter table tickets disable trigger user;

with bad as (
  select t.id, t.ticket_id, k.key as other
    from tickets t
    cross join lateral jsonb_each_text(coalesce(t.collected_info->'_auto_links', '{}'::jsonb)) k
    join tickets o on o.ticket_id = k.key
   where (k.value = 'same member' and t.client_momence_id = 'manual' and o.client_momence_id = 'manual')
      or (k.value = 'same class'  and t.booking_id = 'manual' and o.booking_id = 'manual')
), grouped as (select id, array_agg(other) as others from bad group by id)
update tickets t
   set related_ticket_ids = array(select x from unnest(t.related_ticket_ids) x where x <> all (g.others)),
       collected_info = jsonb_set(t.collected_info, '{_auto_links}', (t.collected_info->'_auto_links') - g.others)
  from grouped g
 where g.id = t.id;

update tickets set client_momence_id = null where client_momence_id = 'manual';
update tickets set booking_id = null where booking_id = 'manual';

alter table tickets enable trigger user;

update app_settings set value = '500000'::jsonb, updated_at = now()
 where key = 'ai.daily_token_limit' and value = '50000'::jsonb;

create index if not exists idx_tickets_updated_at on tickets (updated_at desc);
create index if not exists idx_activities_created on ticket_activities (created_at desc);
create index if not exists idx_comments_created on ticket_comments (created_at desc);

commit;
