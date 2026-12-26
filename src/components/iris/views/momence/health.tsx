"use client";

import { absUrl } from "@/lib/iris/utils";
import { readJson } from "@/lib/iris/live-data";
import * as React from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { RefreshCw, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { type MomenceStatusResponse, REGION_NAME, fmtDateTime } from "@/components/iris/views/momence/shared";

export function LiveWebhooksAndHealthSection({
  status,
  onRefresh,
}: {
  status: MomenceStatusResponse | null;
  onRefresh: () => void;
}) {
  const [probing, setProbing] = React.useState(false);
  const [caps, setCaps] = React.useState<Record<string, Record<string, number>> | null>(null);

  const runCapabilityProbe = async () => {
    setProbing(true);
    try {
      const r = await fetch(absUrl("/api/momence/meta?what=capabilities"), { cache: "no-store" });
      const j = await readJson(r);
      if (j.data) {
        setCaps(j.data);
        toast.success("Momence endpoint capability check complete");
      } else {
        toast.error(j.error || "Probe unavailable");
      }
    } catch {
      toast.error("Probe failed");
    } finally {
      setProbing(false);
    }
  };

  const endpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${status?.webhook.endpointPath ?? "/api/momence/webhook"}`
      : "/api/momence/webhook";

  return (
    <div className="space-y-4">
      <div className="iris-card p-4 flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold">Incoming Momence Webhook Receiver</span>
            <Badge
              variant="outline"
              className={cn(
                "text-[10px]",
                status?.webhook.secretConfigured
                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-600 border-amber-500/20",
              )}
            >
              {status?.webhook.secretConfigured ? "Secret Configured" : "MOMENCE_WEBHOOK_SECRET Not Set"}
            </Badge>
          </div>
          <div className="text-[11.5px] text-muted-foreground mt-1">
            POST <code className="font-mono text-foreground">{endpointUrl}</code> · Header{" "}
            <code className="font-mono">x-iris-webhook-secret</code>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {status && status.configuredRegions.length > 0 && (
            <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={runCapabilityProbe} disabled={probing}>
              <Activity className={cn("w-3.5 h-3.5 mr-1.5", probing && "animate-spin")} />
              {probing ? "Probing API…" : "Probe Host Endpoints"}
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={onRefresh}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Refresh Log
          </Button>
        </div>
      </div>

      {caps && (
        <div className="iris-card p-4 space-y-2">
          <div className="text-[12px] font-semibold">Live Endpoint Capability Matrix (HTTP Status)</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Object.entries(caps).map(([reg, endpoints]) => (
              <div key={reg} className="p-3 rounded-lg border border-border space-y-1.5">
                <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                  {REGION_NAME[reg as "mum" | "blr"] ?? reg}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(endpoints).map(([ep, code]) => (
                    <span
                      key={ep}
                      className={cn(
                        "text-[10px] font-mono px-2 py-0.5 rounded",
                        code === 200
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
                      )}
                    >
                      {ep}: {code}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="iris-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <span className="text-[13px] font-semibold">
            Recorded Webhook Deliveries (<code className="font-mono text-[11px]">iris.webhook_events</code>)
          </span>
          <span className="text-[11px] text-muted-foreground">
            24h: {status?.webhook.received24h ?? 0} · 7d: {status?.webhook.received7d ?? 0} · Failed:{" "}
            {status?.webhook.failed7d ?? 0}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="bg-muted/40 border-b border-border text-left text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-2.5 px-3">Received</th>
                <th className="py-2.5 px-3">Event Type</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Linked Ticket / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {(status?.webhook.recentEvents ?? []).map((ev) => (
                <tr key={ev.id} className="hover:bg-muted/20">
                  <td className="py-2.5 px-3 text-[11px] text-muted-foreground whitespace-nowrap">
                    {fmtDateTime(ev.received_at)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{ev.event_type}</td>
                  <td className="py-2.5 px-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        ev.status === "processed" || ev.status === "received"
                          ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                          : "bg-rose-500/10 text-rose-500 border-rose-500/20",
                      )}
                    >
                      {ev.status}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-muted-foreground">
                    {ev.processing_error ? (
                      <span className="text-rose-500">{ev.processing_error}</span>
                    ) : ev.ticket_id ? (
                      <span className="font-mono">{ev.ticket_id}</span>
                    ) : (
                      "-"
                    )}
                  </td>
                </tr>
              ))}
              {(!status?.webhook.recentEvents || status.webhook.recentEvents.length === 0) && (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-[12px] text-muted-foreground">
                    No Momence webhook events recorded in <code className="font-mono">iris.webhook_events</code> yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
