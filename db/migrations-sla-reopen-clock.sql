-- ============================================================================
-- SLA restart on reopen (2026-11-30). Re-runnable.
--
-- Any move from resolved/closed back to a live status (manual reopen, a
-- recurrence "fault returned", a script) now:
--   * sets fresh response/resolution targets counted from the reopen (unless the
--     same statement set its own targets),
--   * resets escalation to level 0 and hands the ticket back to the owner it had
--     before its first escalation (collected_info._escalation_owners."1"),
--   * records metadata.sla_clock_start so the at-risk threshold (75% of the
--     window) is measured from the reopen, not from the original creation.
-- Before this a reopened ticket kept its long-past target, breached at once and
-- re-escalated within minutes. The SLA sweep (sweeps.ts) uses the same clock.
-- ============================================================================

create or replace function iris.sla_clock_start(created timestamptz, meta jsonb)
returns timestamptz language sql immutable as $$
  select greatest(created, coalesce(nullif(meta->>'sla_clock_start', '')::timestamptz, created))
$$;

create or replace function iris.calculate_sla()
returns trigger language plpgsql as $$
declare d iris.sla_definitions;
declare v_start timestamptz;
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
    -- Recompute only targets the same statement did not already set.
    if new.sla_response_target is not distinct from old.sla_response_target then
      new.sla_response_target := new.created_at + make_interval(mins => d.response_target_mins);
    end if;
    if new.sla_resolution_target is not distinct from old.sla_resolution_target then
      new.sla_resolution_target := new.created_at + make_interval(mins => d.resolution_target_mins);
    end if;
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
