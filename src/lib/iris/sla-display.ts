import type { Priority } from "./types";
import { computeSlaTargets, type BusinessHoursMap } from "./sla-calculator";

/**
 * The one place the client gets SLA wording from. It reads the live targets (Settings > SLA)
 * and uses the same calculator as POST /api/tickets, so the due date shown before filing is
 * the due date the ticket gets.
 */
export type SlaRule = {
  responseMins: number;
  resolutionMins: number;
  responseDays: number | null;
  resolutionDays: number | null;
  businessHoursOnly: boolean;
};

/** Defaults match db/migrations-sla-updated-targets.sql; replaced by live values at sign-in. */
const RULES: Record<Priority, SlaRule> = {
  P0: { responseMins: 30, resolutionMins: 2880, responseDays: null, resolutionDays: null, businessHoursOnly: false },
  P1: { responseMins: 120, resolutionMins: 2520, responseDays: null, resolutionDays: 3, businessHoursOnly: true },
  P2: { responseMins: 240, resolutionMins: 4200, responseDays: null, resolutionDays: 5, businessHoursOnly: true },
  P3: { responseMins: 840, resolutionMins: 5880, responseDays: 1, resolutionDays: 7, businessHoursOnly: true },
};
let hours: BusinessHoursMap | null = null;

export function setSlaRules(rows: Array<Record<string, any>>, businessHours?: unknown) {
  for (const r of rows) {
    if (!(r.priority in RULES)) continue;
    RULES[r.priority as Priority] = {
      responseMins: Number(r.response_target_mins),
      resolutionMins: Number(r.resolution_target_mins),
      responseDays: r.response_target_days ? Number(r.response_target_days) : null,
      resolutionDays: r.resolution_target_days ? Number(r.resolution_target_days) : null,
      businessHoursOnly: Boolean(r.business_hours_only),
    };
  }
  if (businessHours && typeof businessHours === "object") hours = businessHours as BusinessHoursMap;
}

/** Studio opening hours as set in Settings, for counting working days on screen. */
export const studioHours = () => hours;

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function slaLabel(mins: number, days: number | null, businessHoursOnly: boolean): string {
  if (days) return plural(days, "business day");
  const unit = businessHoursOnly ? "business " : "";
  if (mins < 60) return `${mins} ${unit}min`;
  return plural(Math.round((mins / 60) * 10) / 10, `${unit}hour`);
}

export type SlaPreview = { response: string; resolution: string; responseBy: Date; resolveBy: Date; resolveByLabel: string };

export function slaPreview(priority: Priority, at: Date = new Date()): SlaPreview {
  const r = RULES[priority] ?? RULES.P2;
  const t = computeSlaTargets({
    createdAt: at,
    responseTargetMins: r.responseMins,
    resolutionTargetMins: r.resolutionMins,
    responseTargetDays: r.responseDays,
    resolutionTargetDays: r.resolutionDays,
    // Same condition as the server: any day-based target runs on studio hours.
    businessHoursOnly: r.businessHoursOnly || Boolean(r.responseDays || r.resolutionDays),
    businessHours: hours,
  });
  const resolveBy = new Date(t.slaResolutionTarget);
  return {
    response: slaLabel(r.responseMins, r.responseDays, r.businessHoursOnly),
    resolution: slaLabel(r.resolutionMins, r.resolutionDays, r.businessHoursOnly),
    responseBy: new Date(t.slaResponseTarget),
    resolveBy,
    resolveByLabel: resolveBy.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
  };
}
