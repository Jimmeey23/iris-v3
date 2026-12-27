"use client";

import * as React from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Plug, Loader2, Search, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/iris/live-data";
import { IntegrationCredentials } from "@/components/iris/views/integration-credentials";
import { useS, type Row, SettingsCard, ReadOnlyNote, NativeSelect, withCurrent } from "@/components/iris/views/settings/shared";

export function IntegrationsSettings() {
  const { data, setData, isAdmin, patch } = useS();
  const [testingId, setTestingId] = React.useState<string | null>(null);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const categories = [...new Set(data.integrations.map((x) => x.category).filter(Boolean))].sort() as string[];
  const shown = data.integrations
    .filter((x) => category === "all" || x.category === category)
    .filter((x) => !query.trim() || `${x.name} ${x.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    // Connected and enabled first, then alphabetical.
    .sort((a, b) => Number(b.is_enabled) - Number(a.is_enabled) || String(a.name).localeCompare(String(b.name)));

  const testConnection = async (id: string, name: string) => {
    setTestingId(id);
    try {
      const res = await api<{ ok: boolean; status: string; latencyMs: number; detail: string; row: Row | null }>(
        "/api/settings/integrations/test",
        { method: "POST", json: { id } },
      );
      if (res.row) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                integrations: prev.integrations.map((x) => (x.id === id ? { ...x, ...res.row } : x)),
              }
            : prev,
        );
      }
      if (res.ok) toast.success(`${name}: ${res.detail} (${res.latencyMs}ms)`);
      else toast.warning(`${name}: ${res.detail}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Connection test failed");
    } finally {
      setTestingId(null);
    }
  };

  return (
    <SettingsCard
      title="Integrations"
      description="Enable services, store their credentials encrypted, and test them with a real read-only call. Server environment variables always win over values saved here. Disabling Momence, Email, or AI pauses calls to that provider immediately."
    >
      <ReadOnlyNote show={!isAdmin} />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search integrations" aria-label="Search integrations" className="h-8 pl-9 text-[12px]" />
        </div>
        <NativeSelect
          className="h-8"
          value={category}
          onChange={setCategory}
          options={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]}
        />
        <span className="text-[11px] text-muted-foreground ml-auto">
          {data.integrations.filter((x) => x.status === "connected").length} verified · {data.integrations.filter((x) => x.is_enabled).length} enabled · {data.integrations.length} available
        </span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {shown.map((i) => {
          const isExpanded = expandedId === i.id;
          return (
            <div key={i.id} className="p-3.5 rounded-xl border border-border space-y-2.5">
              <div className="flex items-start gap-2">
                <Plug className={cn("w-4 h-4 mt-0.5", i.is_enabled ? "text-emerald-500" : "text-muted-foreground")} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold">{i.name}</span>
                    {i.category && (
                      <Badge variant="outline" className="text-[9px] h-4 px-1">
                        {i.category}
                      </Badge>
                    )}
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[9px] h-4 px-1.5",
                        i.status === "connected" || i.status === "enabled"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                          : i.status === "configured"
                            ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20"
                          : i.status === "error"
                            ? "bg-rose-500/10 text-rose-500 border-rose-500/20"
                            : "text-muted-foreground",
                      )}
                    >
                      {i.status || (i.is_enabled ? "enabled" : "disabled")}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">{i.description}</div>
                  {i.last_sync_status && (
                    <div className="text-[10.5px] text-muted-foreground/85 mt-1 font-mono truncate" title={i.last_sync_status}>
                      {i.last_sync_status}
                    </div>
                  )}
                </div>
                <Switch
                  checked={i.is_enabled}
                  disabled={!isAdmin}
                  onCheckedChange={(v) =>
                    patch("integrations", i.id, { is_enabled: v, status: v ? "enabled" : "disconnected" })
                  }
                  aria-label={`Enable ${i.name}`}
                />
              </div>

              <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap pt-1 border-t border-border/50">
                <span>Sync every</span>
                <NativeSelect
                  value={String(i.sync_interval_mins ?? 60)}
                  disabled={!isAdmin}
                  options={withCurrent(
                    ["5", "15", "30", "60", "120", "360", "720", "1440"],
                    String(i.sync_interval_mins ?? 60),
                  ).map((o) => ({ ...o, label: `${o.value} min` }))}
                  onChange={(v) => patch("integrations", i.id, { sync_interval_mins: Number(v) })}
                />
                {isAdmin && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[10px]"
                      disabled={testingId === i.id}
                      onClick={() => void testConnection(i.id, i.name)}
                    >
                      {testingId === i.id ? (
                        <Loader2 className="w-3 h-3 animate-spin mr-1" />
                      ) : (
                        <Play className="w-2.5 h-2.5 mr-1" />
                      )}
                      Test
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[10px]"
                      onClick={() => setExpandedId(isExpanded ? null : i.id)}
                    >
                      {isExpanded ? "Hide credentials" : i.has_credentials ? "Credentials ✓" : "Credentials"}
                    </Button>
                  </>
                )}
                <span className="ml-auto text-[10px]">
                  {i.last_synced_at ? `Checked ${new Date(i.last_synced_at).toLocaleTimeString()}` : "Not checked"}
                </span>
              </div>

              {isExpanded && isAdmin && (
                <IntegrationCredentials
                  id={i.id}
                  onSaved={() =>
                    setData((prev) =>
                      prev ? { ...prev, integrations: prev.integrations.map((x) => (x.id === i.id ? { ...x, has_credentials: true } : x)) } : prev,
                    )
                  }
                />
              )}
            </div>
          );
        })}
      </div>
    </SettingsCard>
  );
}
