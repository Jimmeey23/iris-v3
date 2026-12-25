"use client";

import * as React from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/iris/confirm-dialog";
import { Trash2, Download, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/iris/live-data";
import { useS, SettingsCard, AutoInput } from "@/components/iris/views/settings/shared";

export function AuditLogsSettings() {
  const { data, isAdmin, setting, saveSetting, reload } = useS();
  const [q, setQ] = React.useState("");
  const [pruning, setPruning] = React.useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const logs = data.audit_log.filter(
    (l) => !q || `${l.action} ${l.actor} ${l.entity_type} ${l.entity_id}`.toLowerCase().includes(q.toLowerCase()),
  );

  const exportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["timestamp", "action", "actor", "entity_type", "entity_id", "ip"].join(","),
      ...logs.map((l) => [l.created_at, l.action, l.actor, l.entity_type, l.entity_id, l.ip].map(esc).join(",")),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: `iris-audit-${new Date().toISOString().slice(0, 10)}.csv`,
    });
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrune = async () => {
    const days = Number(setting("audit.retention_days") ?? 365);
    if (!(await confirm({ title: "Delete old audit entries?", description: `Permanently delete audit log entries older than ${days} days. This cannot be undone.`, confirmLabel: "Delete" }))) return;
    setPruning(true);
    try {
      const res = await api<{ pruned: number; retentionDays: number }>(
        `/api/settings?olderThanDays=${encodeURIComponent(String(days))}`,
        { method: "DELETE" },
      );
      toast.success(`Pruned ${res.pruned} expired audit entries (> ${res.retentionDays} days)`);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not prune audit logs");
    } finally {
      setPruning(false);
    }
  };

  return (
    <>
    {confirmDialog}
    <SettingsCard
      title="Audit Log"
      description="Recorded actions across sign-ins, ticket changes, and settings updates (filtered by retention window)."
      action={
        <div className="flex gap-2">
          {isAdmin && (
            <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={handlePrune} disabled={pruning}>
              <Trash2 className="w-3 h-3 mr-1" />
              {pruning ? "Pruning…" : "Prune Expired"}
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={reload}>
            <RefreshCw className="w-3 h-3 mr-1" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={exportCsv} disabled={!logs.length}>
            <Download className="w-3 h-3 mr-1" />
            Export CSV
          </Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by action, person or record"
            className="h-7 text-[12px] pl-7"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground ml-auto">
          Keep logs for
          <AutoInput
            type="number"
            min={30}
            className="w-16"
            value={setting("audit.retention_days") ?? 365}
            disabled={!isAdmin}
            onSave={(v) =>
              Number(v) >= 30 ? saveSetting("audit.retention_days", Number(v)) : toast.error("Minimum 30 days")
            }
          />
          days
        </div>
      </div>
      <div className="overflow-x-auto iris-scrollbar">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-border text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="text-left py-2 px-2 font-semibold">Action</th>
              <th className="text-left py-2 px-2 font-semibold">By</th>
              <th className="text-left py-2 px-2 font-semibold">Record</th>
              <th className="text-left py-2 px-2 font-semibold">IP</th>
              <th className="text-right py-2 px-2 font-semibold">When</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {logs.map((l) => (
              <tr key={l.id} className="hover:bg-muted/30">
                <td className="py-1.5 px-2 font-mono text-[11px]">{l.action}</td>
                <td className="py-1.5 px-2">{l.actor}</td>
                <td className="py-1.5 px-2 font-mono text-[11px] text-muted-foreground">
                  {l.entity_type}
                  {l.entity_id ? ` · ${l.entity_id}` : ""}
                </td>
                <td className="py-1.5 px-2 font-mono text-[10px] text-muted-foreground">{l.ip ?? "-"}</td>
                <td className="py-1.5 px-2 text-right text-[11px] text-muted-foreground">
                  {new Date(l.created_at).toLocaleString()}
                </td>
              </tr>
            ))}
            {!logs.length && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[12px] text-muted-foreground">
                  No audit entries{q ? " match that filter" : " yet"}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </SettingsCard>
    </>
  );
}
