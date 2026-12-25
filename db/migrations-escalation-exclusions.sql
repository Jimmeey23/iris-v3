-- People who must never receive an escalated ticket (e.g. the Owner).
-- The default exclusion is set only when the column is first added, so running this again
-- keeps whatever was chosen in Settings.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'iris' and table_name = 'employees' and column_name = 'exclude_from_escalation') then
    alter table iris.employees add column exclude_from_escalation boolean not null default false;
    update iris.employees set exclude_from_escalation = true where id = 'emp_mallika';
  end if;
end $$;
