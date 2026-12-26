-- Who has read each piece of feedback, and whether it is done with.
--
-- Trainer assessments from the forms, and older hosted class and trainer feedback, are filed for
-- people to read: there is no owner action, deadline or escalation. Each piece moves from shared, to read, to done. A piece is
-- "read" once anyone has a row here, and "done" once someone sets done_at.
--
-- Additive and safe to run again. The app works without it (feedback shows as not yet read).

create table if not exists iris.feedback_receipts (
  ticket_id text not null references iris.tickets(id) on delete cascade,
  user_id uuid not null references iris.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (ticket_id, user_id)
);
create index if not exists idx_feedback_receipts_user on iris.feedback_receipts(user_id);

alter table iris.feedback_receipts enable row level security;

-- (feedback_receipts.ticket_id is spelled out: iris.tickets has a ticket_id column of its own.)
-- Whoever can see the feedback can see who has read it. The subquery runs under the ticket's own
-- row security, so trainer feedback stays with the people allowed to see it.
drop policy if exists p_read on iris.feedback_receipts;
create policy p_read on iris.feedback_receipts for select to iris_app
  using (exists (select 1 from iris.tickets t where t.id = feedback_receipts.ticket_id));
-- People write only their own row, and only for information-only tickets they can see.
drop policy if exists p_insert on iris.feedback_receipts;
create policy p_insert on iris.feedback_receipts for insert to iris_app
  with check (user_id = iris.current_user_id()
              and exists (select 1 from iris.tickets t where t.id = feedback_receipts.ticket_id and 'info-only' = any(t.tags)));
-- Anyone who can see it may reopen it, which clears done_at on another person's row.
drop policy if exists p_update on iris.feedback_receipts;
create policy p_update on iris.feedback_receipts for update to iris_app
  using (exists (select 1 from iris.tickets t where t.id = feedback_receipts.ticket_id))
  with check (exists (select 1 from iris.tickets t where t.id = feedback_receipts.ticket_id));

revoke all on iris.feedback_receipts from iris_app;
grant select, insert on iris.feedback_receipts to iris_app;
grant update (done_at) on iris.feedback_receipts to iris_app;
