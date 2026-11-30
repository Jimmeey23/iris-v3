-- ============================================================================
-- Recurrence 8 (2026-11-30): a "fault returned" outcome reopens the original
-- ticket with a fresh SLA (counted from the reopen), escalation level 0 and its
-- pre-escalation owner, instead of keeping the long-past target, which breached
-- and re-escalated it within minutes. Re-runnable.
-- ============================================================================

CREATE OR REPLACE FUNCTION iris.record_recurrence_outcome(p_check_ticket_id text, p_outcome text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'iris', 'public'
AS $function$
declare
  rc iris.recurrence_checks;
  p iris.tickets;
  v_next int;
  v_pending int;
  v_check_no text;
  v_actor text := (select coalesce(e.name, u.email::text) from iris.users u
                     left join iris.employees e on e.id = u.employee_id where u.id = iris.current_user_id());
begin
  if p_outcome not in ('clear','returned') then
    raise exception 'Outcome must be clear or returned' using errcode = 'P0001';
  end if;
  if not iris.can_access_ticket_id(p_check_ticket_id) then
    raise exception 'You don''t have access to this check' using errcode = '42501';
  end if;
  select * into rc from iris.recurrence_checks where check_ticket_id = p_check_ticket_id for update;
  if rc.id is null then raise exception 'This ticket is not a recurrence check' using errcode = 'P0001'; end if;
  if rc.status <> 'open' then raise exception 'This check was already recorded as %', rc.status using errcode = 'P0001'; end if;
  if p_outcome = 'returned' and coalesce(btrim(p_note), '') = '' then
    raise exception 'Describe what came back so the repair owner knows where to start' using errcode = 'P0001';
  end if;
  select * into p from iris.tickets where id = rc.parent_ticket_id for update;
  if p.id is null or p.status not in ('resolved','closed') then
    raise exception 'The original ticket % has been reopened, so this check no longer applies', coalesce(p.ticket_id, '')
      using errcode = 'P0001';
  end if;
  v_check_no := (select ticket_id from iris.tickets where id = p_check_ticket_id);

  update iris.recurrence_checks set
    status = case p_outcome when 'clear' then 'passed' else 'failed' end,
    outcome_note = nullif(btrim(p_note), ''), outcome_by_user_id = iris.current_user_id(), outcome_at = now()
  where id = rc.id;

  update iris.tickets set status = 'resolved',
    resolution = case p_outcome
      when 'clear' then 'No recurrence: ' || coalesce(nullif(btrim(p_note), ''), 'confirmed working.')
      else 'Fault returned: ' || btrim(p_note) || ' — ' || p.ticket_id || ' reopened.' end
  where id = p_check_ticket_id;

  if p_outcome = 'clear' then
    -- What is still to come in this cycle (every step was scheduled at resolution).
    select min(day_offset) filter (where step > rc.step), count(*)
      into v_next, v_pending
      from iris.recurrence_checks
     where parent_ticket_id = rc.parent_ticket_id and cycle = rc.cycle and status in ('scheduled','open');
    insert into iris.ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
    values (p.id, 'recurrence_passed', format('Day-%s check (%s): no recurrence.%s', rc.day_offset, v_check_no,
            case when v_next is not null then format(' Next check on day %s.', v_next)
                 when v_pending > 0 then ' Waiting on the earlier check.'
                 else ' All checks passed.' end),
            iris.current_user_id(), v_actor);
  else
    -- Reopening fires recurrence_on_status, which cancels anything left in this cycle.
    -- Fresh start: a new SLA counted from now, escalation back to level 0, and
    -- back to the owner it had before its first escalation (if remembered).
    update iris.tickets t set status = 'open', resolved_at = null,
           escalation_level = 0,
           assignee_id = coalesce((select e.id from iris.employees e
                                    where e.id = t.collected_info->'_escalation_owners'->>'1' and e.is_active), t.assignee_id),
           sla_response_target = now() + coalesce(make_interval(days => d.response_target_days), make_interval(mins => d.response_target_mins)),
           sla_resolution_target = now() + coalesce(make_interval(days => d.resolution_target_days), make_interval(mins => d.resolution_target_mins)),
           sla_status = 'on_track'
      from iris.sla_definitions d
     where t.id = p.id and d.priority = t.priority;
    -- No SLA definition for this priority: still reopen it.
    update iris.tickets set status = 'open', resolved_at = null, escalation_level = 0
     where id = p.id and status <> 'open';
    insert into iris.ticket_comments (ticket_id, author_user_id, author_name, content, is_internal)
    values (p.id, iris.current_user_id(), coalesce(v_actor, 'IRIS Automation'),
            format('Fault returned (day-%s check %s): %s', rc.day_offset, v_check_no, btrim(p_note)), true);
    insert into iris.ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
    values (p.id, 'recurrence_failed', format('Day-%s check (%s): fault returned — %s. Ticket reopened.', rc.day_offset, v_check_no, btrim(p_note)),
            iris.current_user_id(), v_actor);
  end if;

  return jsonb_build_object('outcome', p_outcome, 'parent_ticket', p.ticket_id, 'parent_ticket_id', p.id,
    'next_day', v_next, 'pending', coalesce(v_pending, 0));
end $function$;
