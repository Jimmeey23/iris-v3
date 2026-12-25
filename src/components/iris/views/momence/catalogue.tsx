"use client";

import { absUrl } from "@/lib/iris/utils";
import { readJson } from "@/lib/iris/live-data";
import * as React from "react";
import { TrainerAvatar } from "@/components/iris/trainer-photo";
import { cn } from "@/lib/utils";
import { useMomenceSection } from "@/components/iris/momence-member-panel";
import { Search, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { type RegionFilter, REGION_NAME, fmtDateTime } from "@/components/iris/views/momence/shared";

export function LiveCatalogueSection({ region, configured }: { region: RegionFilter; configured: boolean }) {
  const url = configured ? `/api/momence/catalogue${region !== "all" ? `?region=${region}` : ""}` : null;
  const s = useMomenceSection<any[]>(url);
  const [q, setQ] = React.useState("");

  const items = React.useMemo(() => {
    const rows = s.data ?? [];
    if (!q.trim()) return rows;
    const lower = q.toLowerCase();
    return rows.filter((m) => `${m.name} ${m.type}`.toLowerCase().includes(lower));
  }, [s.data, q]);

  if (!configured) {
    return (
      <div className="iris-card p-8 text-center text-[12px] text-muted-foreground">
        Configure Momence API credentials to browse live membership plans and pricing.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter memberships…"
            className="h-8 pl-8 text-[12px]"
          />
        </div>
        <span className="text-[11px] text-muted-foreground">{items.length} plans</span>
      </div>

      {s.loading ? (
        <div className="iris-card py-12 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading membership catalogue from Momence…
        </div>
      ) : s.error ? (
        <div className="iris-card p-6 text-center text-rose-500 text-[12px]">{s.error}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((m) => (
            <div key={m.id} className={cn("iris-card p-3.5 space-y-1.5", m.disabled && "opacity-60")}>
              <div className="flex items-start justify-between gap-2">
                <div className="text-[13px] font-semibold leading-snug">{m.name}</div>
                <Badge variant="outline" className="text-[9px] shrink-0">
                  {REGION_NAME[m.region as "mum" | "blr"] ?? m.region}
                </Badge>
              </div>
              <div className="text-[11px] text-muted-foreground flex flex-wrap gap-2">
                <span>{m.type}</span>
                {m.price != null && <span>· ₹{Number(m.price).toLocaleString("en-IN")}</span>}
                {m.credits != null && <span>· {m.credits} credits</span>}
                {m.duration && <span>· {m.duration}</span>}
              </div>
              <div className="flex gap-1.5 pt-1">
                {m.autoRenewing && (
                  <Badge variant="secondary" className="text-[9px]">
                    Auto-renews
                  </Badge>
                )}
                {m.intro && (
                  <Badge variant="secondary" className="text-[9px]">
                    Intro offer
                  </Badge>
                )}
                <span className="text-[10px] font-mono text-muted-foreground ml-auto">{m.id}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LiveTrainersSection({ region, configured }: { region: RegionFilter; configured: boolean }) {
  const [q, setQ] = React.useState("");
  const [trainers, setTrainers] = React.useState<
    Array<{ id: string; name: string; region: "mum" | "blr"; locations: string[]; classes: number }>
  >([]);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      setErr(null);
      try {
        const qs = new URLSearchParams({ region, ...(q.trim() ? { q: q.trim() } : {}) });
        const r = await fetch(absUrl(`/api/momence/trainers?${qs.toString()}`), { cache: "no-store" });
        const j = await readJson(r);
        if (!r.ok) throw new Error(j.error || "Failed to load instructors");
        if (!cancelled) setTrainers(j.trainers ?? []);
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to load instructors");
      } finally {
        if (!cancelled) setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [region, q, configured]);

  if (!configured) {
    return (
      <div className="iris-card p-8 text-center text-[12px] text-muted-foreground">
        Configure Momence API credentials to view live instructor class counts and studio assignments.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative w-72">
        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search instructor or studio…"
          className="h-8 pl-8 text-[12px]"
        />
      </div>
      {loading ? (
        <div className="iris-card py-12 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Aggregating live instructor sessions…
        </div>
      ) : err ? (
        <div className="iris-card p-6 text-center text-rose-500 text-[12px]">{err}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {trainers.map((t) => (
            <div key={t.id} className="iris-card p-3.5 flex items-center justify-between gap-3">
              <TrainerAvatar name={t.name} size={40} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate">{t.name}</div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {t.locations.join(", ") || REGION_NAME[t.region]}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[14px] font-bold tabular-nums">{t.classes}</div>
                <div className="text-[10px] text-muted-foreground">classes (37d)</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LiveLeadsSection({ region, configured }: { region: "mum" | "blr"; configured: boolean }) {
  const [q, setQ] = React.useState("");
  const url = configured
    ? `/api/momence/leads?region=${region}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`
    : null;
  const s = useMomenceSection<any>(url);

  if (!configured) {
    return (
      <div className="iris-card p-8 text-center text-[12px] text-muted-foreground">
        Configure Momence API credentials to inspect live customer leads.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${REGION_NAME[region]} leads…`}
            className="h-8 pl-8 text-[12px]"
          />
        </div>
        {s.data?.total != null && (
          <span className="text-[11px] text-muted-foreground">{s.data.total.toLocaleString()} total leads</span>
        )}
      </div>

      {s.loading ? (
        <div className="iris-card py-12 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading leads from Momence…
        </div>
      ) : s.unavailable ? (
        <div className="iris-card p-8 text-center text-[12px] text-muted-foreground">
          Customer leads endpoint is not enabled on this Momence host account.
        </div>
      ) : s.error ? (
        <div className="iris-card p-6 text-center text-rose-500 text-[12px]">{s.error}</div>
      ) : (
        <div className="iris-card overflow-hidden">
          <table className="w-full text-[12px]">
            <thead className="bg-muted/40 border-b border-border text-left text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-2.5 px-3">Lead</th>
                <th className="py-2.5 px-3">Contact</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3">Stage</th>
                <th className="py-2.5 px-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {(s.data?.leads ?? []).map((l: any) => (
                <tr key={l.id} className="hover:bg-muted/20">
                  <td className="py-2 px-3 font-medium">{l.name || l.id}</td>
                  <td className="py-2 px-3 text-muted-foreground">{[l.email, l.phone].filter(Boolean).join(" · ") || "-"}</td>
                  <td className="py-2 px-3">{l.source || "-"}</td>
                  <td className="py-2 px-3">
                    {l.stage ? <Badge variant="outline" className="text-[10px]">{l.stage}</Badge> : "-"}
                  </td>
                  <td className="py-2 px-3 text-[11px] text-muted-foreground">{fmtDateTime(l.createdAt)}</td>
                </tr>
              ))}
              {(!s.data?.leads || s.data.leads.length === 0) && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    No leads found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
