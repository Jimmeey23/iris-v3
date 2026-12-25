-- Behaviour checks for the SLA and recurrence triggers, run by CI after every migration
-- has been applied (and again after re-applying them). Everything is rolled back.
--   psql "$URL" -v ON_ERROR_STOP=1 -f scripts/db/check-final-functions.sql
-- Never run it against production: it is meant for a throwaway database.
begin;
set local search_path = iris, public;

do $$
declare
  v_id text;
  v_check text;
  t iris.tickets;
  v_user uuid := (select id from iris.users limit 1);
begin
  -- 1. Reopening an old ticket restarts its clock.
  insert into tickets (title, description, category, priority, created_at)
  values ('check: reopen', 'x', 'Scheduling', 'P2', now() - interval '20 days') returning id into v_id;
  update tickets set status = 'resolved', resolution_summary = 'x' where id = v_id;
  update tickets set status = 'open', escalation_level = 0 where id = v_id;
  select * into t from tickets where id = v_id;
  if t.sla_status <> 'on_track' or t.sla_resolution_target <= now() then
    raise exception 'Reopened ticket is % with target %', t.sla_status, t.sla_resolution_target;
  end if;
  if iris.sla_clock_start(t.created_at, t.metadata) < now() - interval '1 minute' then
    raise exception 'Reopen did not restart the SLA clock';
  end if;
  perform iris.refresh_sla_statuses();
  select * into t from tickets where id = v_id;
  if t.sla_status <> 'on_track' then raise exception 'refresh_sla_statuses ignored the reopen: %', t.sla_status; end if;

  -- 2. Resolving while paused credits the paused time.
  insert into tickets (title, description, category, priority)
  values ('check: paused', 'x', 'Scheduling', 'P2') returning id into v_id;
  update tickets set sla_status = 'paused' where id = v_id;
  update tickets set paused_at = now() - interval '10 days', sla_resolution_target = now() - interval '5 days' where id = v_id;
  update tickets set status = 'resolved', resolution_summary = 'x' where id = v_id;
  select * into t from tickets where id = v_id;
  if t.sla_status <> 'on_track' then raise exception 'Paused time was not credited: %', t.sla_status; end if;

  -- 3. Filing a ticket as information only is not a first response; acting on one is.
  perform set_config('app.current_user_id', v_user::text, true);
  insert into tickets (title, description, category, priority)
  values ('check: fyi', 'x', 'Trainer Feedback', 'P3') returning id into v_id;
  update tickets set tags = array['info-only'], status = 'closed' where id = v_id;
  if (select first_response_at from tickets where id = v_id) is not null then
    raise exception 'An info-only ticket was given a first response';
  end if;
  insert into tickets (title, description, category, priority)
  values ('check: response', 'x', 'Scheduling', 'P3') returning id into v_id;
  update tickets set status = 'in_progress' where id = v_id;
  if (select first_response_at from tickets where id = v_id) is null then
    raise exception 'Starting work did not count as a first response';
  end if;

  -- 4. A bike repair closed straight from open schedules re-checks, and a re-check closed
  --    by hand counts as passed instead of hanging.
  insert into tickets (title, description, category, subcategory, priority)
  values ('PowerCycle bike 4 pedal broken', 'Bike 4 pedal broken', 'Repair and Maintenance',
          'PowerCycle Bike Malfunction & Repairs', 'P2') returning id into v_id;
  update tickets set status = 'closed', resolution_summary = 'x' where id = v_id;
  if not exists (select 1 from recurrence_checks where parent_ticket_id = v_id and status = 'scheduled') then
    raise exception 'Closing a bike repair directly did not schedule re-checks';
  end if;
  insert into tickets (title, description, category, priority)
  values ('check: re-check', 'x', 'Repair and Maintenance', 'P3') returning id into v_check;
  update recurrence_checks set status = 'open', check_ticket_id = v_check where parent_ticket_id = v_id and step = 1;
  update tickets set status = 'resolved', resolution_summary = 'fine' where id = v_check;
  if (select status from recurrence_checks where check_ticket_id = v_check) <> 'passed' then
    raise exception 'A re-check closed by hand did not count as passed';
  end if;

  raise notice 'Final trigger functions behave as expected';
end $$;

rollback;
