-- ============================================================================
-- Audit fixes (2026-12-14). Re-runnable. Depends on migrations-sla-reopen-clock.sql,
-- migrations-sla-pause-and-close.sql and migrations-first-response.sql.
--
-- 1. A priority change on a reopened ticket counts its new targets from the
--    reopen (sla_clock_start), not from the original creation. Before, it
--    restored a long-past target and the ticket breached at once.
-- 2. Resolving a paused ticket first credits the paused time to its targets, so a
--    ticket that was paused is not marked breached for time the clock was stopped.
--    (sla_pause_clock only fires when sla_status is in the SET list; resolving
--    sets status only.)
-- 3. Information-only tickets (tag 'info-only') never get a first-response stamp:
--    they are filed closed by IRIS, which is not a response.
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

-- Backfill: info-only tickets stamped with a "first response" by their own filing.
update iris.tickets
   set first_response_at = null
 where 'info-only' = any(coalesce(tags, '{}'))
   and first_response_at is not null
   and first_response_at <= coalesce(resolved_at, created_at) + interval '1 minute';
