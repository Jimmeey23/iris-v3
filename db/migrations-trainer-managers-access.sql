-- ============================================================================
-- Trainer Feedback: the managers who own a ticket can open and update it.
--
-- Until now only admins could see Trainer Feedback, but these tickets are owned by the
-- trainer's reporting manager (Mrigakshi, Vivaran or Pushyank) and then Anisha, who are
-- not admins. They may now open the ones they are named on as an owner, unless the ticket
-- is about them (older assessments of a head trainer are filed under that same head
-- trainer): nobody reads feedback on themself this way. Everyone else
-- (including whoever reported it, other training staff and studio teams) still can't.
-- Same rule for comments, activity, files and logs, which go through
-- can_access_ticket_id. Re-runnable; changes no ticket data.
-- ============================================================================

-- Is this ticket about the signed-in person? The trainer stated in the answers, the
-- "Trainer: ..." line or the trainer tag decides; only without any of those does the title.
create or replace function iris.is_ticket_about_me(p_title text, p_description text, p_tags text[], p_info jsonb)
returns boolean language sql stable security definer set search_path = iris, public as $$
  with me as (
    select e.name, split_part(btrim(e.name), ' ', 1) as first_name
      from iris.employees e where e.id = iris.current_employee_id()
  ), stated as (
    select concat_ws(' ',
      p_info->>'trainer', p_info->>'trainerName', p_info->>'instructor',
      p_info#>>'{intake,trainer,name}', p_info#>>'{intake,details,trainer}',
      p_info#>>'{templateValues,trainer}', p_info#>>'{templateValues,trainerName}', p_info#>>'{templateValues,instructor}',
      (select string_agg(m[1], ' ') from regexp_matches(coalesce(p_description, ''), '^\s*(?:trainer|instructor)(?: name)?\s*:\s*(.+)$', 'gin') m),
      (select string_agg(replace(substr(x, 9), '-', ' '), ' ') from unnest(p_tags) x
        where x like 'trainer-%' and x not in ('trainer-feedback', 'trainer-evaluation'))) as names
  )
  select coalesce((
    select case when btrim(stated.names) <> '' then stated.names ~* ('\m' || me.first_name || '\M')
                else coalesce(p_title, '') ~* ('\m' || me.name || '\M') end
      from me, stated), false)
$$;

create or replace function iris.can_see_category(
  p_category text, p_assignee text, p_assignees text[],
  p_title text, p_description text, p_tags text[], p_info jsonb)
returns boolean language sql stable as $$
  select case
    when not iris.is_admin_only_category(p_category) then true
    when iris.is_admin() then true
    when iris.current_employee_id() in ('emp_mrigakshi', 'emp_vivaran', 'emp_pushyank', 'emp_anisha')
     and (p_assignee = iris.current_employee_id()
          or iris.current_employee_id() = any(coalesce(p_assignees, '{}')))
      then not iris.is_ticket_about_me(p_title, p_description, p_tags, p_info)
    else false
  end
$$;

create or replace function iris.can_access_ticket_id(p_ticket_id text)
returns boolean language sql stable security definer set search_path = iris, public as $$
  select exists (
    select 1 from iris.tickets t where t.id = p_ticket_id
      and iris.can_see_category(t.category, t.assignee_id, t.assignee_ids, t.title, t.description, t.tags, t.collected_info)
      and iris.can_access_ticket_multi(t.department_code, t.department_codes, t.studio_code,
                                       t.assignee_id, t.assignee_ids, t.reporter_id))
$$;

drop policy if exists p_read on iris.tickets;
create policy p_read on iris.tickets for select to iris_app
  using (iris.can_see_category(category, assignee_id, assignee_ids, title, description, tags, collected_info)
         and iris.can_access_ticket_multi(department_code, department_codes, studio_code, assignee_id, assignee_ids, reporter_id));
drop policy if exists p_update on iris.tickets;
create policy p_update on iris.tickets for update to iris_app
  using (iris.can_see_category(category, assignee_id, assignee_ids, title, description, tags, collected_info)
         and iris.can_access_ticket_multi(department_code, department_codes, studio_code, assignee_id, assignee_ids, reporter_id))
  with check (iris.can_see_category(category, assignee_id, assignee_ids, title, description, tags, collected_info)
         and iris.can_access_ticket_multi(department_code, department_codes, studio_code, assignee_id, assignee_ids, reporter_id));
