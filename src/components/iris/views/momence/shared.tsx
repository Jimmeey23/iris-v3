"use client";


export type RegionFilter = "all" | "mum" | "blr";

export interface MomenceStatusResponse {
  active: boolean;
  integrationEnabled: boolean;
  integrationStatus: string;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  regions: Array<{ code: "mum" | "blr"; label: string; configured: boolean }>;
  configuredRegions: Array<"mum" | "blr">;
  webhook: {
    secretConfigured: boolean;
    endpointPath: string;
    received24h: number;
    received7d: number;
    failed7d: number;
    recentEvents: Array<{
      id: string;
      event_type: string;
      status: string;
      ticket_id: string | null;
      processing_error: string | null;
      received_at: string;
      processed_at: string | null;
    }>;
  };
}

export const REGION_NAME: Record<"mum" | "blr", string> = {
  mum: "Mumbai",
  blr: "Bengaluru",
};

export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "-";

export function MetricBox({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="p-2.5 rounded-lg bg-muted/35 border border-border/60">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">{label}</div>
      <div className="text-[13px] font-semibold mt-0.5 tabular-nums truncate">{value}</div>
    </div>
  );
}
