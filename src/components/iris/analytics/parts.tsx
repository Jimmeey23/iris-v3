"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Loader2, Table as TableIcon, BarChart3 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api } from "@/lib/iris/live-data";
import { useAppStore } from "@/lib/iris/store";
import type { Dim, Metrics, Row, Slice } from "@/lib/analytics/types";

export const hours = (x: number | null) => (x === null ? "-" : x < 1 ? `${Math.round(x * 60)} min` : x < 48 ? `${Math.round(x * 10) / 10} h` : `${Math.round((x / 24) * 10) / 10} days`);
export const percent = (x: number | null) => (x === null ? "-" : `${x}%`);
export const num = (x: number) => x.toLocaleString("en-IN");
const dt = (t: number | null) => (t === null ? "-" : new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }));

export type DrillReq = { title: string; slice: Slice; where?: Partial<Record<Dim, string>>; on?: { from: string; to: string } };
export const DrillContext = React.createContext<(r: DrillReq) => void>(() => undefined);
export const useDrill = () => React.useContext(DrillContext);

export function Panel({ title, note, children, className, action }: { title: string; note?: string; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <section className={cn("iris-card p-4 min-w-0", className)}>
      <div className="flex items-start gap-3 mb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold leading-tight">{title}</h2>
          {note && <p className="text-[12px] text-muted-foreground mt-0.5">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export const Empty = ({ children = "Nothing to show for this period." }: { children?: React.ReactNode }) => <p className="text-[12px] text-muted-foreground py-8 text-center">{children}</p>;

/** Change against the comparison period. Points for percentages, percent for counts and times. */
export function Delta({ cur, prev, unit, better }: { cur: number | null; prev: number | null | undefined; unit: "n" | "%" | "h"; better: "up" | "down" | "none" }) {
  if (cur === null || prev === null || prev === undefined) return <span className="text-[11px] text-muted-foreground">No comparison</span>;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return <span className="text-[11px] text-muted-foreground">No change</span>;
  const good = better === "none" ? null : (d > 0) === (better === "up");
  const text = unit === "%" ? `${Math.abs(Math.round(d * 10) / 10)} pts` : prev === 0 ? `from 0` : `${Math.abs(Math.round((100 * d) / prev))}%`;
  const Icon = d > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums" style={{ color: good === null ? undefined : good ? "var(--v-good)" : "var(--v-bad)" }}>
      <Icon className="w-3 h-3" aria-hidden />
      <span className="sr-only">{d > 0 ? "Up" : "Down"}</span>
      {text}
    </span>
  );
}

const axis = { fontSize: 11, fill: "var(--muted-foreground)" };
type Point = Record<string, string | number | boolean | null>;
type Series = { key: string; name: string; color: string };

function Tip({ active, payload, label, fmt }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-[12px] shadow-md">
      <div className="font-medium mb-1">{payload[0]?.payload?.partial ? `${label} (part period)` : label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2 tabular-nums">
          <span className="w-2 h-2 rounded-[2px]" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 font-medium">{fmt(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

/** A line or column chart with a legend, hover values, a click-through and a table view. */
export function TimeChart({ data, series, kind, fmt = (v) => (v === null ? "-" : num(v)), domain, onPick, height = 230, stacked }: {
  data: Point[]; series: Series[]; kind: "bar" | "line"; fmt?: (v: number | null) => string; domain?: [number, number | "auto"]; onPick?: (p: Point) => void; height?: number; stacked?: boolean;
}) {
  const [table, setTable] = React.useState(false);
  if (!data.length || data.every((d) => series.every((s) => !d[s.key]))) return <Empty />;
  // A keyed list, not a fragment: Recharts 2 doesn't look inside fragments under React 19.
  const common = [
      <CartesianGrid key="grid" stroke="var(--v-grid)" vertical={false} />,
      <XAxis key="x" dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={18} />,
      <YAxis key="y" tick={axis} axisLine={false} tickLine={false} width={56} allowDecimals={false} domain={domain} tickFormatter={(v) => fmt(v)} />,
      <Tooltip key="tip" content={<Tip fmt={fmt} />} cursor={kind === "bar" ? { fill: "var(--v-grid)" } : { stroke: "var(--muted-foreground)", strokeWidth: 1 }} />,
  ];
  const pick = onPick ? (e: any) => { const p = e?.activePayload?.[0]?.payload; if (p) onPick(p); } : undefined;
  return (
    <div>
      <div className="flex items-center gap-4 mb-2">
        {series.length > 1 && series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><span className="w-2.5 h-2.5 rounded-[2px]" style={{ background: s.color }} />{s.name}</span>
        ))}
        <button type="button" onClick={() => setTable((t) => !t)} className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
          {table ? <BarChart3 className="w-3 h-3" /> : <TableIcon className="w-3 h-3" />}{table ? "Show chart" : "Show table"}
        </button>
      </div>
      {table ? (
        <div className="overflow-auto iris-scrollbar" style={{ maxHeight: height }}>
          <table className="w-full text-[12px] tabular-nums">
            <thead className="sticky top-0 bg-card"><tr className="border-b border-border"><th className="text-left font-medium py-1.5">Period</th>{series.map((s) => <th key={s.key} className="text-right font-medium py-1.5 pl-3">{s.name}</th>)}</tr></thead>
            <tbody>{data.map((d, i) => <tr key={i} className="border-b border-border/50"><td className="py-1.5">{String(d.label)}</td>{series.map((s) => <td key={s.key} className="text-right pl-3">{fmt(d[s.key] as number | null)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={height}>
          {kind === "bar" ? (
            <BarChart data={data} onClick={pick} barGap={2} barCategoryGap="22%" style={onPick ? { cursor: "pointer" } : undefined}>
              {common}
              {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={stacked ? "a" : undefined} stroke={stacked ? "var(--card)" : undefined} strokeWidth={stacked ? 1 : 0} radius={!stacked || i === series.length - 1 ? [3, 3, 0, 0] : 0} maxBarSize={28} isAnimationActive={false} />)}
            </BarChart>
          ) : (
            <LineChart data={data} onClick={pick} style={onPick ? { cursor: "pointer" } : undefined}>
              {common}
              {series.map((s) => <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={data.length <= 16 ? { r: 3, fill: s.color, strokeWidth: 0 } : false} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />)}
            </LineChart>
          )}
        </ResponsiveContainer>
      )}
    </div>
  );
}

/** Ranked horizontal bars. One colour: the length is the value. */
export function RankBars({ rows, onPick, max = 12 }: { rows: Array<{ key: string; label: string; value: number; hint?: string }>; onPick?: (key: string, label: string) => void; max?: number }) {
  const [all, setAll] = React.useState(false);
  if (!rows.length) return <Empty />;
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div>
      <ul className="space-y-0.5">
        {(all ? rows : rows.slice(0, max)).map((r) => (
          <li key={r.key}>
            <button type="button" disabled={!onPick} onClick={() => onPick?.(r.key, r.label)} className="w-full grid grid-cols-[minmax(0,1fr)_4.75rem] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_4.75rem] gap-y-0 items-center gap-3 py-1 px-1 -mx-1 rounded text-left enabled:hover:bg-muted/50">
              <span className="text-[12px] truncate max-sm:col-span-2" title={r.label}>{r.label}</span>
              <span className="h-3 min-w-0"><span className="block h-full rounded-r-[3px]" style={{ width: `${Math.max(1, (100 * r.value) / top)}%`, background: "var(--v1)" }} /></span>
              <span className="text-[12px] tabular-nums text-right whitespace-nowrap"><b className="font-semibold">{num(r.value)}</b>{r.hint && <span className="text-muted-foreground pl-1.5">{r.hint}</span>}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > max && <button type="button" onClick={() => setAll((a) => !a)} className="mt-2 text-[12px] text-primary hover:underline">{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
    </div>
  );
}

type Col = { id: string; label: string; get: (m: Metrics) => number | null; show: (m: Metrics) => string; slice?: Slice; warn?: (m: Metrics) => boolean };
const COLS: Record<string, Col> = {
  raised: { id: "raised", label: "Raised", get: (m) => m.raised, show: (m) => num(m.raised), slice: "raised" },
  resolved: { id: "resolved", label: "Resolved", get: (m) => m.resolved, show: (m) => num(m.resolved), slice: "resolved" },
  open: { id: "open", label: "Open", get: (m) => m.open, show: (m) => num(m.open), slice: "open" },
  overdue: { id: "overdue", label: "Past SLA", get: (m) => m.overdue, show: (m) => num(m.overdue), slice: "overdue", warn: (m) => m.overdue > 0 },
  sla: { id: "sla", label: "Within SLA", get: (m) => m.slaPct, show: (m) => percent(m.slaPct), slice: "sla_missed" },
  resp: { id: "resp", label: "On-time reply", get: (m) => m.respPct, show: (m) => percent(m.respPct), slice: "resp_missed" },
  median: { id: "median", label: "Median resolve", get: (m) => m.medianH, show: (m) => hours(m.medianH), slice: "resolved" },
  p90: { id: "p90", label: "Slowest 10%", get: (m) => m.p90H, show: (m) => hours(m.p90H), slice: "resolved" },
  escalated: { id: "escalated", label: "Escalated", get: (m) => m.escalated, show: (m) => num(m.escalated), slice: "escalated" },
  reopened: { id: "reopened", label: "Reopened", get: (m) => m.reopened, show: (m) => num(m.reopened), slice: "reopened" },
};

/** Sortable comparison table. Every figure opens the tickets behind it. */
export function BreakdownTable({ rows, dim, dimLabel, columns = ["raised", "resolved", "open", "overdue", "sla", "resp", "median", "escalated", "reopened"], limit = 15, extra }: {
  rows: Row[]; dim: Dim; dimLabel: string; columns?: string[]; limit?: number; extra?: { label: string; cell: (r: Row) => React.ReactNode };
}) {
  const drill = useDrill();
  const [sort, setSort] = React.useState<{ id: string; asc: boolean }>({ id: columns[0], asc: false });
  const [all, setAll] = React.useState(false);
  const sorted = React.useMemo(() => {
    if (sort.id === "label") return [...rows].sort((a, b) => (sort.asc ? 1 : -1) * a.label.localeCompare(b.label));
    const get = COLS[sort.id].get;
    return [...rows].sort((a, b) => { const x = get(a.cur), y = get(b.cur); if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; return (sort.asc ? 1 : -1) * (x - y); });
  }, [rows, sort]);
  if (!rows.length) return <Empty />;
  const head = (id: string, label: string, left = false) => (
    <th key={id} scope="col" aria-sort={sort.id === id ? (sort.asc ? "ascending" : "descending") : "none"} className={cn("font-medium py-2 px-2 whitespace-nowrap", left ? "text-left" : "text-right")}>
      <button type="button" onClick={() => setSort((s) => ({ id, asc: s.id === id ? !s.asc : id === "label" }))} className="inline-flex items-center gap-0.5 hover:text-foreground">
        {label}{sort.id === id && (sort.asc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
      </button>
    </th>
  );
  return (
    <div>
      <div className="overflow-x-auto iris-scrollbar -mx-2">
        <table className="w-full text-[12px] tabular-nums">
          <thead className="text-muted-foreground border-b border-border"><tr>{head("label", dimLabel, true)}{columns.map((c) => head(c, COLS[c].label))}{extra && <th className="font-medium py-2 px-2 text-right">{extra.label}</th>}</tr></thead>
          <tbody>
            {(all ? sorted : sorted.slice(0, limit)).map((r) => (
              <tr key={r.key} className="border-b border-border/50 hover:bg-muted/30">
                <th scope="row" className="text-left font-medium py-1.5 px-2 max-w-[320px] truncate" title={r.label}>{r.label}</th>
                {columns.map((id) => {
                  const c = COLS[id], v = c.get(r.cur), can = c.slice && v !== null && !(v === 0 && !["sla", "resp"].includes(id)) && !(["sla", "resp"].includes(id) && v === 100);
                  const bad = c.warn?.(r.cur);
                  return (
                    <td key={id} className="text-right py-1.5 px-2 whitespace-nowrap">
                      {can ? <button type="button" className="hover:underline underline-offset-2" style={bad ? { color: "var(--v-bad)", fontWeight: 600 } : undefined} onClick={() => drill({ title: `${r.label}: ${id === "sla" ? "late or missed SLA" : id === "resp" ? "late first reply" : c.label.toLowerCase()}`, slice: c.slice!, where: { [dim]: r.key } })}>{c.show(r.cur)}</button> : <span className="text-muted-foreground">{c.show(r.cur)}</span>}
                      {id === "raised" && r.prev && <span className="text-muted-foreground pl-1.5" title="Comparison period">({num(r.prev.raised)})</span>}
                    </td>
                  );
                })}
                {extra && <td className="text-right py-1.5 px-2">{extra.cell(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <button type="button" onClick={() => setAll((a) => !a)} className="mt-2 text-[12px] text-primary hover:underline">{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
    </div>
  );
}

/** Counts on a grid, shaded by size with the number printed in the cell. */
export function HeatGrid({ rows, cols, values, onPick, corner, small }: { rows: string[]; cols: string[]; values: number[][]; onPick?: (r: number, c: number) => void; corner?: string; small?: boolean }) {
  const max = Math.max(1, ...values.flat());
  return (
    <div className="overflow-x-auto iris-scrollbar">
      <table className="w-full border-separate" style={{ borderSpacing: 2 }}>
        <thead><tr><th className="text-left text-[11px] font-medium text-muted-foreground">{corner}</th>{cols.map((c, i) => <th key={i} scope="col" className={cn("text-[11px] font-medium text-muted-foreground px-1 align-bottom", small ? "text-center" : "text-left min-w-[84px]")}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, y) => (
          <tr key={r}><th scope="row" className="text-left text-[12px] font-medium pr-2 whitespace-nowrap">{r}</th>
            {cols.map((c, x) => {
              const v = values[y][x], k = v ? 12 + (68 * v) / max : 0;
              return (
                <td key={x} className="p-0">
                  <button type="button" disabled={!v || !onPick} onClick={() => onPick?.(y, x)} title={`${r}, ${c}: ${v}`} aria-label={`${r}, ${c}: ${v}`}
                    className={cn("w-full rounded-[3px] text-[11px] tabular-nums text-center enabled:hover:ring-1 enabled:hover:ring-foreground/40", small ? "h-7 min-w-[24px]" : "h-8")}
                    style={{ background: v ? `color-mix(in srgb, var(--v1) ${k}%, var(--card))` : "var(--muted)", color: k > 52 ? "#fff" : v ? "var(--foreground)" : "transparent" }}>{v || 0}</button>
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

type DrillTicket = { id: string; ref: string; title: string; priority: string; status: string; studio: string; owner: string; createdAt: number; doneAt: number | null; resolutionDue: number | null };

export function DrillDialog({ req, qs, onClose }: { req: DrillReq | null; qs: string; onClose: () => void }) {
  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl sm:max-w-4xl max-h-[85vh] flex flex-col gap-0 p-0">
        {req && <DrillBody key={qs + JSON.stringify(req)} req={req} qs={qs} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function DrillBody({ req, qs, onClose }: { req: DrillReq; qs: string; onClose: () => void }) {
  const openTicket = useAppStore((s) => s.openTicket);
  const [data, setData] = React.useState<{ total: number; tickets: DrillTicket[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let stale = false;
    const p = new URLSearchParams(qs);
    p.set("slice", req.slice);
    for (const [k, v] of Object.entries(req.where ?? {})) if (v) p.set(`w.${k}`, v);
    if (req.on) { p.set("on.from", req.on.from); p.set("on.to", req.on.to); }
    api<{ total: number; tickets: DrillTicket[] }>(`/api/analytics/tickets?${p}`)
      .then((d) => { if (!stale) setData(d); })
      .catch((e) => { if (!stale) setError(e instanceof Error ? e.message : "Couldn't load these tickets"); });
    return () => { stale = true; };
  }, [req, qs]);
  return (
    <>
        <DialogHeader className="px-5 py-4 border-b border-border text-left">
          <DialogTitle className="text-[15px] pr-8">{req.title}</DialogTitle>
          <DialogDescription className="text-[12px]">{data ? `${num(data.total)} ticket${data.total === 1 ? "" : "s"}${data.total > data.tickets.length ? `, showing the first ${data.tickets.length}. The Excel file has them all.` : ""}` : "Loading tickets"}</DialogDescription>
        </DialogHeader>
        <div className="overflow-y-auto iris-scrollbar px-5 py-3">
          {error ? <Empty>{error}</Empty> : !data ? <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : !data.tickets.length ? <Empty>No tickets.</Empty> : (
            <table className="w-full text-[12px]">
              <thead className="text-muted-foreground"><tr className="border-b border-border">{["Ticket", "Title", "Priority", "Status", "Studio", "Owner", "Raised", "Due"].map((x) => <th key={x} className="text-left font-medium py-2 pr-3">{x}</th>)}</tr></thead>
              <tbody>{data.tickets.map((t) => (
                <tr key={t.id} className="border-b border-border/50 hover:bg-muted/40">
                  <td className="py-1.5 pr-3 whitespace-nowrap"><button type="button" className="text-primary hover:underline tabular-nums" onClick={() => openTicket(t.id)}>{t.ref}</button></td>
                  <td className="py-1.5 pr-3 max-w-[280px] truncate" title={t.title}>{t.title}</td>
                  <td className="py-1.5 pr-3">{t.priority}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap capitalize">{t.status.replace(/_/g, " ")}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{t.studio}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{t.owner}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{dt(t.createdAt)}</td>
                  <td className="py-1.5 whitespace-nowrap">{dt(t.resolutionDue)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
        <div className="px-5 py-3 border-t border-border flex justify-end"><Button size="sm" variant="outline" onClick={onClose}>Close</Button></div>
    </>
  );
}
