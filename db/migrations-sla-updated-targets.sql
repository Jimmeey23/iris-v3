-- ============================================================================
-- More time to finish (2026-12-26). Supersedes migrations-sla-tightened-targets.sql.
-- First-reply times don't change.
--
--   P0  Safety / studio can't run    2 days to fix (made safe within 8 hours)   24x7
--   P1  Class or many members        3 business days                            studio hours
--   P2  One member's issue           5 business days                            studio hours
--   P3  Minor / admin                7 business days                            studio hours
--
-- The 8-hour "made safe" limit is SAFE_WITHIN_HOURS in src/lib/iris/accountability.ts.
-- The *_mins columns stay consistent with the days (14 open hours = 1 business day).
-- New tickets pick these up at once; open tickets keep the deadline they were given.
-- Also lists the new reminders under Settings > Notifications. Re-runnable: each row only
-- changes while it still holds the previous version's values.
-- ============================================================================

update iris.sla_definitions set resolution_target_mins = 2880 where priority = 'P0'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (30, 480, false)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from null;
update iris.sla_definitions set resolution_target_mins = 2520, resolution_target_days = 3 where priority = 'P1'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (120, 840, true)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from 1;
update iris.sla_definitions set resolution_target_mins = 4200, resolution_target_days = 5 where priority = 'P2'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (240, 2520, true)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from 3;
update iris.sla_definitions set resolution_target_mins = 5880, resolution_target_days = 7 where priority = 'P3'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (840, 4200, true)
  and response_target_days is not distinct from 1 and resolution_target_days is not distinct from 5;

insert into iris.notification_rules (event, in_app, email)
values ('Update due', true, true), ('Update missed', true, true), ('Not made safe', true, true), ('Late ticket review', true, true)
on conflict (event) do nothing;
