-- ============================================================================
-- Relaxed SLA targets (2026-11-23). Supersedes the values set by
-- migrations-sla-business-days.sql, which proved too tight for most tickets
-- to resolve in time. Run after it. Applies to tickets raised from now on;
-- existing tickets keep their targets. Re-runnable.
--
--   P0  Safety / studio can't run    1 h response    24 h resolution        24x7
--   P1  Class or many members        4 business h    2 business days        studio hours
--   P2  One member's issue           1 business day  5 business days        studio hours
--   P3  Minor / admin                2 business days 10 business days       studio hours
-- ============================================================================

-- Each row changes only while it still holds the previous version's values, so running this
-- file again never overwrites targets edited in Settings.
update iris.sla_definitions set response_target_mins = 60, resolution_target_mins = 1440,
  response_target_days = null, resolution_target_days = null, business_hours_only = false where priority = 'P0'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (15, 240, false)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from null;
update iris.sla_definitions set response_target_mins = 240,
  response_target_days = null, resolution_target_days = 2, business_hours_only = true where priority = 'P1'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (60, 720, false)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from null;
update iris.sla_definitions set
  response_target_days = 1, resolution_target_days = 5, business_hours_only = true where priority = 'P2'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (240, 2880, true)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from 2;
update iris.sla_definitions set
  response_target_days = 2, resolution_target_days = 10, business_hours_only = true where priority = 'P3'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (720, 10080, true)
  and response_target_days is not distinct from 1 and resolution_target_days is not distinct from 5;
