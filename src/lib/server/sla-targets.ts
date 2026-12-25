import type { PoolClient } from "pg";
import { computeSlaTargets, type BusinessHoursMap } from "@/lib/iris/sla-calculator";

/**
 * SLA targets for a priority counted from `from`, using the live definitions and studio hours.
 * Null when the priority has no definition. Expects `search_path` to include `iris`.
 */
export async function slaTargetsFor(c: PoolClient, priority: string, from: Date) {
  const def = (
    await c.query<{
      response_target_mins: number;
      resolution_target_mins: number;
      response_target_days: number | null;
      resolution_target_days: number | null;
      business_hours_only: boolean;
    }>(
      "select response_target_mins, resolution_target_mins, response_target_days, resolution_target_days, business_hours_only from sla_definitions where priority = $1 limit 1",
      [priority],
    )
  ).rows[0];
  if (!def) return null;
  const hours = (await c.query("select value from app_settings where key = 'sla.business_hours'")).rows[0]?.value ?? null;
  return computeSlaTargets({
    createdAt: from,
    responseTargetMins: Number(def.response_target_mins),
    resolutionTargetMins: Number(def.resolution_target_mins),
    responseTargetDays: def.response_target_days,
    resolutionTargetDays: def.resolution_target_days,
    // Any day-based target runs on studio hours, as when a ticket is created.
    businessHoursOnly: Boolean(def.business_hours_only || def.response_target_days || def.resolution_target_days),
    businessHours: hours as BusinessHoursMap | null,
  });
}
