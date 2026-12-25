-- ============================================================================
-- Tightened SLA targets (2026-11-23). Supersedes migrations-sla-relaxed-targets.sql,
-- whose P2/P3 windows (5 and 10 business days) left open tickets showing
-- "due in 8+ days". Run after it. Re-runnable.
--
--   P0  Safety / studio can't run    30 min response   8 h resolution       24x7
--   P1  Class or many members        2 business h      1 business day       studio hours
--   P2  One member's issue           4 business h      3 business days      studio hours
--   P3  Minor / admin                1 business day    5 business days      studio hours
--
-- The studio is open 7 days a week, so the longest window (P3) is ~5 calendar days.
-- The *_mins columns are kept consistent (14 open hours = 1 business day) for the
-- tickets raised straight from SQL (recurrence checks), which the DB trigger
-- times in clock minutes.
--
-- New tickets pick these up immediately. To re-time tickets that are already
-- open, run:  npx tsx scripts/retime-open-sla.mts           (dry run)
--             npx tsx scripts/retime-open-sla.mts --apply
-- ============================================================================

-- Each row changes only while it still holds the previous version's values, so running this
-- file again never overwrites targets edited in Settings.
update iris.sla_definitions set response_target_mins = 30,  resolution_target_mins = 480,
  response_target_days = null, resolution_target_days = null, business_hours_only = false where priority = 'P0'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (60, 1440, false)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from null;
update iris.sla_definitions set response_target_mins = 120, resolution_target_mins = 840,
  response_target_days = null, resolution_target_days = 1, business_hours_only = true where priority = 'P1'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (240, 720, true)
  and response_target_days is not distinct from null and resolution_target_days is not distinct from 2;
update iris.sla_definitions set response_target_mins = 240, resolution_target_mins = 2520,
  response_target_days = null, resolution_target_days = 3, business_hours_only = true where priority = 'P2'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (240, 2880, true)
  and response_target_days is not distinct from 1 and resolution_target_days is not distinct from 5;
update iris.sla_definitions set response_target_mins = 840, resolution_target_mins = 4200,
  response_target_days = 1, resolution_target_days = 5, business_hours_only = true where priority = 'P3'
  and (response_target_mins, resolution_target_mins, business_hours_only) = (720, 10080, true)
  and response_target_days is not distinct from 2 and resolution_target_days is not distinct from 10;
