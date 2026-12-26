-- ============================================================================
-- Trainer Feedback: the managers who own a ticket can open and update it.
--
-- Until now only admins could see Trainer Feedback, but these tickets are owned by the
-- trainer's reporting manager (Mrigakshi, Vivaran or Pushyank) and then Anisha, who are
-- not admins. They may now open the ones they are named on as an owner. Everyone else
-- (including whoever reported it, other training staff and studio teams) still can't.
-- Same rule for comments, activity, files and logs, which go through
-- can_access_ticket_id. Re-runnable; changes no ticket data.
-- ============================================================================

create or replace function iris.can_see_category(p_category text, p_assignee text, p_assignees text[])
returns boolean language sql stable as $$
  select coalesce(
       not iris.is_admin_only_category(p_category)
    or iris.is_admin()
    or (iris.current_employee_id() in ('emp_mrigakshi', 'emp_vivaran', 'emp_pushyank', 'emp_anisha')
        and (p_assignee = iris.current_employee_id()
             or iris.current_employee_id() = any(coalesce(p_assignees, '{}')))), false)
$$;

create or replace function iris.can_access_ticket_id(p_ticket_id text)
returns boolean language sql stable security definer set search_path = iris, public as $$
  select exists (
    select 1 from iris.tickets t where t.id = p_ticket_id
      and iris.can_see_category(t.category, t.assignee_id, t.assignee_ids)
      and iris.can_access_ticket_multi(t.department_code, t.department_codes, t.studio_code,
                                       t.assignee_id, t.assignee_ids, t.reporter_id))
$$;

drop policy if exists p_read on iris.tickets;
create policy p_read on iris.tickets for select to iris_app
  using (iris.can_see_category(category, assignee_id, assignee_ids)
         and iris.can_access_ticket_multi(department_code, department_codes, studio_code, assignee_id, assignee_ids, reporter_id));
drop policy if exists p_update on iris.tickets;
create policy p_update on iris.tickets for update to iris_app
  using (iris.can_see_category(category, assignee_id, assignee_ids)
         and iris.can_access_ticket_multi(department_code, department_codes, studio_code, assignee_id, assignee_ids, reporter_id))
  with check (iris.can_see_category(category, assignee_id, assignee_ids)
         and iris.can_access_ticket_multi(department_code, department_codes, studio_code, assignee_id, assignee_ids, reporter_id));
