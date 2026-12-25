-- ============================================================================
-- Final versions of the functions that more than one migration defines (2026-12-25).
-- KEEP THIS FILE LAST: the zz prefix makes it sort after every other migration.
--
-- The README and CI apply db/migrations-*.sql in file-name order. That order let older
-- files replace newer fixes, so a freshly migrated database had:
--   * calculate_sla / refresh_sla_statuses from sla-trigger-accuracy (oldest): a
--     reopened ticket kept its long-past target and breached at once;
--   * stamp_first_response_on_status from first-response: info-only tickets were
--     given a first response by their own filing;
--   * recurrence_on_status from sla-pause-and-close: a check closed by hand hung
--     at "open" forever. (The other version, from recurrence-7-cleanup, had lost
--     "closing straight from a live status starts a cycle"; both are kept here.)
--
-- To change one of these functions, edit it HERE. scripts/db/check-final-functions.sql
-- tests the behaviour in CI. Re-runnable; changes no ticket data.
-- ============================================================================

create or replace function iris.calculate_sla()
returns trigger language plpgsql as $$
declare d iris.sla_definitions;
declare v_start timestamptz;
declare v_paused interval;
begin
  select * into d from iris.sla_definitions where priority = new.priority;
  if not found then return new; end if;

  if tg_op = 'INSERT' then
    new.sla_response_target := coalesce(new.sla_response_target,
      new.created_at + make_interval(mins => d.response_target_mins));
    new.sla_resolution_target := coalesce(new.sla_resolution_target,
      new.created_at + make_interval(mins => d.resolution_target_mins));
  elsif old.status in ('resolved', 'closed') and new.status not in ('resolved', 'closed') then
    -- Reopened: restart the clock.
    new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object('sla_clock_start', now(), 'reopened_at', now());
    if new.sla_response_target is not distinct from old.sla_response_target then
      new.sla_response_target := now() + coalesce(make_interval(days => d.response_target_days), make_interval(mins => d.response_target_mins));
    end if;
    if new.sla_resolution_target is not distinct from old.sla_resolution_target then
      new.sla_resolution_target := now() + coalesce(make_interval(days => d.resolution_target_days), make_interval(mins => d.resolution_target_mins));
    end if;
    if new.escalation_level is not distinct from old.escalation_level and coalesce(old.escalation_level, 0) > 0 then
      new.escalation_level := 0;
      if new.assignee_id is not distinct from old.assignee_id then
        new.assignee_id := coalesce(
          (select e.id from iris.employees e where e.id = new.collected_info->'_escalation_owners'->>'1' and e.is_active),
          new.assignee_id);
      end if;
    end if;
    if new.sla_status = 'breached' then new.sla_status := 'on_track'; end if;
  elsif new.priority is distinct from old.priority then
    -- Recompute only targets the same statement did not already set, counted from
    -- the current SLA clock start (the reopen, when there was one).
    v_start := iris.sla_clock_start(new.created_at, new.metadata);
    if new.sla_response_target is not distinct from old.sla_response_target then
      new.sla_response_target := v_start + make_interval(mins => d.response_target_mins);
    end if;
    if new.sla_resolution_target is not distinct from old.sla_resolution_target then
      new.sla_resolution_target := v_start + make_interval(mins => d.resolution_target_mins);
    end if;
  end if;

  -- Resolved/closed while paused: credit the paused time before judging the target.
  if tg_op = 'UPDATE' and new.status in ('resolved', 'closed') and old.status not in ('resolved', 'closed')
     and old.sla_status = 'paused' and old.paused_at is not null then
    v_paused := greatest(now() - old.paused_at, interval '0');
    if new.sla_resolution_target is not null and new.sla_resolution_target is not distinct from old.sla_resolution_target then
      new.sla_resolution_target := new.sla_resolution_target + v_paused;
    end if;
    new.paused_at := null;
    new.sla_status := 'on_track';
  end if;

  v_start := iris.sla_clock_start(new.created_at, new.metadata);
  if new.status in ('resolved', 'closed') then
    new.resolved_at := coalesce(new.resolved_at, now());
    if new.sla_status <> 'breached' then
      new.sla_status := case when new.resolved_at > new.sla_resolution_target then 'breached' else 'on_track' end;
    end if;
  elsif new.sla_status <> 'paused' then
    new.sla_status := case
      when now() > new.sla_resolution_target then 'breached'
      when now() >= v_start + (new.sla_resolution_target - v_start) * 0.75 then 'at_risk'
      else 'on_track' end;
  end if;
  return new;
end $$;

create or replace function iris.refresh_sla_statuses()
returns integer language sql security definer set search_path = iris, public as $$
  with u as (
    update iris.tickets t set sla_status = case
        when now() > t.sla_resolution_target then 'breached'
        when now() >= iris.sla_clock_start(t.created_at, t.metadata) + (t.sla_resolution_target - iris.sla_clock_start(t.created_at, t.metadata)) * 0.75 then 'at_risk'
        else 'on_track' end
    where t.status not in ('resolved', 'closed') and t.sla_status <> 'paused'
      and t.sla_resolution_target is not null
      and t.sla_status is distinct from case
        when now() > t.sla_resolution_target then 'breached'
        when now() >= iris.sla_clock_start(t.created_at, t.metadata) + (t.sla_resolution_target - iris.sla_clock_start(t.created_at, t.metadata)) * 0.75 then 'at_risk'
        else 'on_track' end
    returning 1)
  select count(*)::int from u
$$;

create or replace function iris.stamp_first_response_on_status()
returns trigger language plpgsql as $$
begin
  if new.first_response_at is null
     and old.status = 'open' and new.status <> 'open'
     and iris.current_user_id() is not null
     and not ('info-only' = any(coalesce(new.tags, '{}'))) then
    new.first_response_at := now();
  end if;
  return new;
end $$;

create or replace function iris.recurrence_on_status()
returns trigger language plpgsql security definer set search_path = iris, public as $$
declare
  v_kind text;
  v_days int[];
  v_cycle int;
  rc iris.recurrence_checks;
begin
  if current_setting('iris.seeding', true) = 'on' then return new; end if;

  -- A check ticket closed by hand: count it as passed so the cycle doesn't hang.
  -- record_recurrence_outcome marks the check first, so it never lands here; nor
  -- does the reopen branch below (the original is no longer resolved by then).
  if new.status in ('resolved','closed') and old.status not in ('resolved','closed') then
    select rc0.* into rc from iris.recurrence_checks rc0
      join iris.tickets p on p.id = rc0.parent_ticket_id and p.status in ('resolved','closed')
     where rc0.check_ticket_id = new.id and rc0.status = 'open'
     for update of rc0;
    if rc.id is not null then
      update iris.recurrence_checks set status = 'passed', outcome_at = now(),
             outcome_note = coalesce(nullif(btrim(new.resolution), ''), 'Closed without recording an outcome.'),
             outcome_by_user_id = iris.current_user_id()
       where id = rc.id;
      insert into iris.ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
      values (rc.parent_ticket_id, 'recurrence_passed',
              format('Day-%s check %s was %s without an explicit outcome; counted as no recurrence.',
                     rc.day_offset, new.ticket_id, new.status),
              iris.current_user_id(), 'IRIS Automation');
      return new;
    end if;
  end if;

  -- Reopened: whatever was pending for this ticket no longer makes sense.
  if old.status in ('resolved','closed') and new.status not in ('resolved','closed') then
    update iris.tickets t set status = 'closed',
           resolution = coalesce(t.resolution, 'Cancelled: the original ticket ' || new.ticket_id || ' was reopened.')
      from iris.recurrence_checks rc1
     where rc1.parent_ticket_id = new.id and rc1.status = 'open'
       and t.id = rc1.check_ticket_id and t.status not in ('resolved','closed');
    update iris.recurrence_checks set status = 'cancelled', outcome_at = now()
     where parent_ticket_id = new.id and status in ('scheduled','open');
    return new;
  end if;

  -- A move INTO resolved, or straight into closed from a live status, starts a cycle
  -- (closing an already-resolved ticket does not).
  if new.status not in ('resolved','closed') or old.status in ('resolved','closed') then return new; end if;
  if not iris.recurrence_enabled() then return new; end if;
  v_kind := iris.recurrence_kind(new.category, new.subcategory, new.equipment, new.title,
                                 new.description, new.tags, new.metadata);
  if v_kind is null then return new; end if;

  v_days := iris.recurrence_days();
  v_cycle := coalesce((select max(cycle) from iris.recurrence_checks where parent_ticket_id = new.id), 0) + 1;
  -- Every step is scheduled now, each counted from the resolution of the original.
  insert into iris.recurrence_checks (parent_ticket_id, kind, cycle, step, day_offset, due_at)
  select new.id, v_kind, v_cycle, s.i, v_days[s.i],
         coalesce(new.resolved_at, now()) + make_interval(days => v_days[s.i])
    from generate_subscripts(v_days, 1) as s(i)
  on conflict do nothing;
  insert into iris.ticket_activities (ticket_id, activity_type, description, actor_name)
  values (new.id, 'recurrence_scheduled',
          format('Recurrence checks (round %s) scheduled: the %s will be re-checked on %s (days %s after resolution).',
                 v_cycle,
                 case v_kind when 'bike' then 'bike' else 'microphone' end,
                 (select string_agg(to_char((coalesce(new.resolved_at, now()) + make_interval(days => d)) at time zone 'Asia/Kolkata', 'DD Mon'), ' and ')
                    from unnest(v_days) d),
                 array_to_string(v_days, ' and ')),
          'IRIS Automation');
  return new;
end $$;
