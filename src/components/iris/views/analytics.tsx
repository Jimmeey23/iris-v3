"use client";

import * as React from "react";
import { AlertTriangle, Bookmark, CheckCircle2, Download, Eye, Info, Loader2, Printer, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MultiSelect } from "@/components/iris/multi-select";
import { BreakdownTable, Delta, DrillContext, DrillDialog, Empty, HeatGrid, Panel, RankBars, TimeChart, hours, num, percent, useDrill, type DrillReq } from "@/components/iris/analytics/parts";
import { WorkloadHeatmap } from "@/components/iris/workload-heatmap";
import { api } from "@/lib/iris/live-data";
import { useAppStore } from "@/lib/iris/store";
import { useUserCollections } from "@/lib/iris/user-collections";
import { CATEGORIES } from "@/lib/iris/iris-constants";
import { DEPARTMENTS, EMPLOYEES, STUDIOS } from "@/lib/iris/types";
import { absUrl } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";
import { PRESETS, istDay, monthLabel, presetRange, type CompareId, type PresetId } from "@/lib/analytics/period";
import { NO_FILTERS, type AnalyticsResult, type Filters, type Metrics, type MonthRow, type Slice } from "@/lib/analytics/types";

type State = { preset: PresetId; compare: CompareId; from: string; to: string; filters: Filters };
const SOURCES = [["ai_assistant", "AI assistant"], ["form_intake", "Form"], ["email", "Email"], ["manual", "Manual"], ["webhook", "Integration"], ["voice", "Voice"], ["system", "Automatic"]] as const;
const PARAM: Array<[keyof Filters, string]> = [["studios", "studio"], ["departments", "department"], ["priorities", "priority"], ["categories", "category"], ["sources", "source"], ["owners", "owner"]];

function initial(): State {
  const r = presetRange("last_month", Date.now());
  return { preset: "last_month", compare: "previous", from: r.from, to: r.to, filters: NO_FILTERS };
}
function toQuery(s: State): string {
  const p = new URLSearchParams({ preset: s.preset, compare: s.compare });
  if (s.preset === "custom") { p.set("from", s.from); p.set("to", s.to); }
  for (const [k, q] of PARAM) if (s.filters[k].length) p.set(q, s.filters[k].join("|"));
  return p.toString();
}
function fromQuery(q: string): State {
  const p = new URLSearchParams(q), base = initial();
  const preset = PRESETS.some((x) => x.id === p.get("preset")) ? (p.get("preset") as PresetId) : base.preset;
  const c = p.get("compare");
  const filters = Object.fromEntries(PARAM.map(([k, n]) => [k, (p.get(n) ?? "").split("|").filter(Boolean)])) as Filters;
  return { preset, compare: c === "last_year" || c === "none" ? c : "previous", from: p.get("from") ?? base.from, to: p.get("to") ?? base.to, filters };
}

const KPIS: Array<{ label: string; help: string; unit: "n" | "%" | "h"; better: "up" | "down" | "none"; get: (m: Metrics) => number | null; sub?: (m: Metrics) => string; slice: Slice; drill: string }> = [
  { label: "Raised", help: "Every ticket created in the period.", unit: "n", better: "none", get: (m) => m.raised, sub: (m) => `${m.critical} critical`, slice: "raised", drill: "Tickets raised" },
  { label: "Resolved", help: "Tickets resolved or closed in the period.", unit: "n", better: "up", get: (m) => m.resolved, slice: "resolved", drill: "Tickets resolved" },
  { label: "Open at period end", help: "Tickets not resolved by the end of the period.", unit: "n", better: "down", get: (m) => m.open, sub: (m) => `${m.overdue} past SLA`, slice: "open", drill: "Open tickets" },
  { label: "Resolved within SLA", help: "Of the tickets whose resolution was due in the period, the share resolved on time. Tickets still open count as late.", unit: "%", better: "up", get: (m) => m.slaPct, sub: (m) => `${m.slaMet} of ${m.slaDue} due`, slice: "sla_missed", drill: "Tickets that missed their SLA" },
  { label: "First reply on time", help: "Of the first replies due in the period, the share sent on time.", unit: "%", better: "up", get: (m) => m.respPct, sub: (m) => `${m.respMet} of ${m.respDue} due`, slice: "resp_missed", drill: "Tickets with a late first reply" },
  { label: "Median time to resolve", help: "Half of the tickets resolved in the period took less than this.", unit: "h", better: "down", get: (m) => m.medianH, sub: (m) => `Slowest 10% over ${hours(m.p90H)}`, slice: "resolved", drill: "Tickets resolved" },
  { label: "Escalated", help: "Share of tickets raised in the period that were escalated.", unit: "%", better: "down", get: (m) => m.escalationPct, sub: (m) => `${m.escalated} tickets`, slice: "escalated", drill: "Escalated tickets" },
  { label: "Reopened", help: "Tickets reopened in the period, as a share of those resolved.", unit: "%", better: "down", get: (m) => m.reopenPct, sub: (m) => `${m.reopened} tickets`, slice: "reopened", drill: "Reopened tickets" },
];
const show = (v: number | null, u: "n" | "%" | "h") => (v === null ? "-" : u === "%" ? percent(v) : u === "h" ? hours(v) : num(v));

export function AnalyticsView() {
  const [state, setState] = React.useState<State>(initial);
  const [data, setData] = React.useState<(AnalyticsResult & { truncated?: boolean }) | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState("summary");
  const [drill, setDrill] = React.useState<DrillReq | null>(null);
  const [reload, setReload] = React.useState(0);
  const [settled, setSettled] = React.useState("");
  const [exporting, setExporting] = React.useState(false);
  const qs = toQuery(state);
  const requestKey = `${qs}#${reload}`;
  const loading = settled !== requestKey;

  React.useEffect(() => {
    let stale = false;
    const t = window.setTimeout(() => {
      api<AnalyticsResult>(`/api/analytics?${qs}`)
        .then((d) => { if (!stale) { setData(d); setError(null); } })
        .catch((e) => { if (!stale) setError(e instanceof Error ? e.message : "Couldn't load analytics"); })
        .finally(() => { if (!stale) setSettled(requestKey); });
    }, 200);
    return () => { stale = true; window.clearTimeout(t); };
  }, [qs, requestKey]);

  const setFilter = (k: keyof Filters, v: string[]) => setState((s) => ({ ...s, filters: { ...s.filters, [k]: v } }));
  const filterCount = Object.values(state.filters).flat().length;
  const exportExcel = async () => {
    setExporting(true);
    try {
      const res = await fetch(absUrl(`/api/analytics/export?format=xlsx&${qs}`));
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't build the file");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "ticket-performance.xlsx";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't build the file");
    } finally {
      setExporting(false);
    }
  };

  return (
    <DrillContext.Provider value={setDrill}>
      <div className="viz p-4 sm:p-6 max-w-[1500px] mx-auto space-y-4">
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Ticket analytics</h1>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              {data ? <>{data.rangeLabel}{data.compareLabel && <>, compared with {data.compareLabel}</>}. Covers the tickets you have access to.</> : "Covers the tickets you have access to."}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <SavedViews query={qs} onOpen={(q) => setState(fromQuery(q))} />
            <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={() => window.open(absUrl(`/api/analytics/export?format=print&${qs}`), "_blank", "noopener")}><Printer className="w-3.5 h-3.5 mr-1.5" />Report / PDF</Button>
            <Button size="sm" className="h-8 text-[12px]" onClick={exportExcel} disabled={exporting || !data}>{exporting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Download className="w-3.5 h-3.5 mr-1.5" />}Excel</Button>
          </div>
        </div>

        <div className="iris-card p-3 space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={state.preset} onValueChange={(v) => setState((s) => { const preset = v as PresetId; const r = presetRange(preset === "custom" ? s.preset : preset, Date.now(), { from: s.from, to: s.to }); return { ...s, preset, from: r.from, to: r.to }; })}>
              <SelectTrigger className="h-8 w-[230px] text-[12px]" aria-label="Period"><SelectValue /></SelectTrigger>
              <SelectContent>{PRESETS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
            </Select>
            {state.preset === "custom" && (
              <>
                <Input type="date" aria-label="From" value={state.from} max={state.to} onChange={(e) => e.target.value && setState((s) => ({ ...s, from: e.target.value }))} className="h-8 w-[145px] text-[12px]" />
                <span className="text-[12px] text-muted-foreground">to</span>
                <Input type="date" aria-label="To" value={state.to} min={state.from} max={istDay(Date.now())} onChange={(e) => e.target.value && setState((s) => ({ ...s, to: e.target.value }))} className="h-8 w-[145px] text-[12px]" />
              </>
            )}
            <Select value={state.compare} onValueChange={(v) => setState((s) => ({ ...s, compare: v as CompareId }))}>
              <SelectTrigger className="h-8 w-[220px] text-[12px]" aria-label="Compare with"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="previous">Compare: period before</SelectItem>
                <SelectItem value="last_year">Compare: same dates last year</SelectItem>
                <SelectItem value="none">No comparison</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => setReload((n) => n + 1)} disabled={loading}><RefreshCw className={cn("w-3.5 h-3.5 mr-1.5", loading && "animate-spin")} />Refresh</Button>
            {filterCount > 0 && <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => setState((s) => ({ ...s, filters: NO_FILTERS }))}><X className="w-3.5 h-3.5 mr-1" />Clear {filterCount} filter{filterCount === 1 ? "" : "s"}</Button>}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
            <MultiSelect value={state.filters.studios} onChange={(v) => setFilter("studios", v)} options={STUDIOS.map((s) => ({ value: s.code, label: s.name.split(",")[0] }))} placeholder="All studios" />
            <MultiSelect value={state.filters.departments} onChange={(v) => setFilter("departments", v)} options={DEPARTMENTS.map((d) => ({ value: d.code, label: d.name }))} placeholder="All departments" />
            <MultiSelect value={state.filters.categories} onChange={(v) => setFilter("categories", v)} options={CATEGORIES.map((c) => ({ value: c, label: c }))} placeholder="All categories" />
            <MultiSelect value={state.filters.priorities} onChange={(v) => setFilter("priorities", v)} options={["P0", "P1", "P2", "P3"].map((p) => ({ value: p, label: p }))} placeholder="All priorities" />
            <MultiSelect value={state.filters.owners} onChange={(v) => setFilter("owners", v)} options={EMPLOYEES.map((e) => ({ value: e.id, label: e.name }))} placeholder="All owners" />
            <MultiSelect value={state.filters.sources} onChange={(v) => setFilter("sources", v)} options={SOURCES.map(([value, label]) => ({ value, label }))} placeholder="All sources" />
          </div>
        </div>

        {error && (
          <div role="alert" className="iris-card p-4 flex items-center gap-3 text-[13px]">
            <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: "var(--v-bad)" }} />{error}
            <Button size="sm" variant="outline" className="ml-auto h-8" onClick={() => setReload((n) => n + 1)}>Try again</Button>
          </div>
        )}
        {!data && loading && <div className="py-24 flex items-center justify-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Loading analytics</div>}
        {data && (
          <Tabs value={tab} onValueChange={setTab} className={cn("transition-opacity", loading && "opacity-60")}>
            <div className="overflow-x-auto iris-scrollbar">
              <TabsList className="h-9">
                {[["summary", "Summary"], ["service", "Service levels"], ["backlog", "Backlog"], ["studios", "Studios and departments"], ["people", "People"], ["issues", "Issues"], ["months", "Month by month"], ["quality", "Data quality"]].map(([v, l]) => (
                  <TabsTrigger key={v} value={v} className="text-[12px]">{l}</TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="summary"><Summary d={data} onTab={setTab} /></TabsContent>
            <TabsContent value="service"><Service d={data} /></TabsContent>
            <TabsContent value="backlog"><Backlog d={data} /></TabsContent>
            <TabsContent value="studios"><Studios d={data} /></TabsContent>
            <TabsContent value="people"><People d={data} /></TabsContent>
            <TabsContent value="issues"><Issues d={data} /></TabsContent>
            <TabsContent value="months"><Months d={data} /></TabsContent>
            <TabsContent value="quality"><Quality d={data} /></TabsContent>
          </Tabs>
        )}
        {data && (
          <p className="text-[11px] text-muted-foreground">
            Updated {new Date(data.generatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}. Dates are in studio time (IST); weeks run Wednesday to Tuesday.
            {data.excluded.infoOnly + data.excluded.legacy > 0 && ` ${num(data.excluded.infoOnly)} information-only and ${num(data.excluded.legacy)} imported tickets count as raised but not in performance figures.`}
            {data.truncated && " Only the newest 100,000 tickets were read."}
          </p>
        )}
        <DrillDialog req={drill} qs={qs} onClose={() => setDrill(null)} />
      </div>
    </DrillContext.Provider>
  );
}

type P = { d: AnalyticsResult };
const FINDING = { act: { icon: AlertTriangle, color: "var(--v-bad)", label: "Needs action" }, watch: { icon: Eye, color: "var(--v-warn)", label: "Watch" }, good: { icon: CheckCircle2, color: "var(--v-good)", label: "Good" } } as const;

function VolumeChart({ d }: P) {
  const drill = useDrill();
  return (
    <TimeChart kind="bar" data={d.trend} series={[{ key: "raised", name: "Raised", color: "var(--v1)" }, { key: "resolved", name: "Resolved", color: "var(--v2)" }]}
      onPick={(p) => drill({ title: `Raised, ${p.label}`, slice: "raised", on: { from: String(p.from), to: String(p.to) } })} />
  );
}

function Summary({ d, onTab }: P & { onTab: (t: string) => void }) {
  const drill = useDrill();
  const { cur, prev } = d.total;
  if (!cur.raised && !cur.resolved && !cur.open) return <Panel title="No tickets in this period"><Empty>Try a longer period or clear the filters.</Empty></Panel>;
  return (
    <div className="space-y-4 mt-3">
      <div className="iris-card grid grid-cols-2 md:grid-cols-4 overflow-hidden">
        {KPIS.map((k) => {
          const v = k.get(cur);
          return (
            <button key={k.label} type="button" title={k.help} onClick={() => drill({ title: k.drill, slice: k.slice })} className="text-left p-4 border-b border-r border-border -mb-px -mr-px hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-primary -outline-offset-2">
              <div className="text-[12px] text-muted-foreground flex items-center gap-1">{k.label}<Info className="w-3 h-3 opacity-50" aria-hidden /></div>
              <div className="text-[26px] leading-tight font-semibold mt-1">{show(v, k.unit)}</div>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                {prev && <Delta cur={v} prev={k.get(prev)} unit={k.unit} better={k.better} />}
                {k.sub && <span className="text-[11px] text-muted-foreground tabular-nums">{k.sub(cur)}</span>}
              </div>
            </button>
          );
        })}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4">
        <Panel title={`Raised and resolved by ${d.bucket}`} note="Click a column to see its tickets."><VolumeChart d={d} /></Panel>
        <Panel title="What stands out" note="Worked out from the figures on this page.">
          {!d.findings.length ? <Empty>No unusual movement in this period.</Empty> : (
            <ul className="divide-y divide-border/60">
              {d.findings.map((f, i) => {
                const t = FINDING[f.tone];
                return (
                  <li key={i}>
                    <button type="button" onClick={() => drill({ title: f.title, slice: f.slice, where: f.dim && f.value ? { [f.dim]: f.value, ...(f.studio && { studio: f.studio }) } : undefined })} className="w-full text-left flex gap-2.5 py-2.5 hover:bg-muted/30 rounded">
                      <t.icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: t.color }} aria-label={t.label} />
                      <span><span className="block text-[13px] font-medium leading-snug">{f.title}</span><span className="block text-[12px] text-muted-foreground mt-0.5">{f.detail}</span></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Studios" note="Figures in brackets are the comparison period. Click any figure to see its tickets." action={<button type="button" onClick={() => onTab("studios")} className="text-[12px] text-primary hover:underline shrink-0">More detail</button>}>
        <BreakdownTable rows={d.by.studio} dim="studio" dimLabel="Studio" />
      </Panel>
    </div>
  );
}

function Service({ d }: P) {
  const drill = useDrill();
  return (
    <div className="space-y-4 mt-3">
      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="Resolved within SLA" note="Share of tickets due in each period that were resolved on time.">
          <TimeChart kind="line" data={d.trend} domain={[0, 100]} fmt={percent} series={[{ key: "slaPct", name: "Within SLA", color: "var(--v1)" }]} onPick={(p) => drill({ title: `Missed SLA, ${p.label}`, slice: "sla_missed", on: { from: String(p.from), to: String(p.to) } })} />
        </Panel>
        <Panel title="Median time to resolve" note="Half of the tickets resolved took less than this.">
          <TimeChart kind="line" data={d.trend} fmt={hours} series={[{ key: "medianH", name: "Median", color: "var(--v1)" }]} onPick={(p) => drill({ title: `Resolved, ${p.label}`, slice: "resolved", on: { from: String(p.from), to: String(p.to) } })} />
        </Panel>
      </div>
      <Panel title="By priority"><BreakdownTable rows={d.by.priority} dim="priority" dimLabel="Priority" columns={["raised", "resolved", "overdue", "sla", "resp", "median", "p90", "escalated", "reopened"]} /></Panel>
      <Panel title="By category" note="Sort by a column to find the slowest or least reliable."><BreakdownTable rows={d.by.category} dim="category" dimLabel="Category" columns={["raised", "resolved", "sla", "resp", "median", "p90", "escalated", "reopened"]} /></Panel>
    </div>
  );
}

function Backlog({ d }: P) {
  const drill = useDrill();
  const tile = (label: string, v: number, slice?: Slice, bad?: boolean) => (
    <button type="button" disabled={!slice || !v} onClick={() => slice && drill({ title: label, slice })} className="text-left p-4 border-r border-border last:border-r-0 enabled:hover:bg-muted/30">
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className="text-[24px] font-semibold leading-tight mt-1" style={bad && v ? { color: "var(--v-bad)" } : undefined}>{num(v)}</div>
    </button>
  );
  return (
    <div className="space-y-4 mt-3">
      <div className="iris-card grid grid-cols-2 md:grid-cols-4 overflow-hidden">
        {tile("Open at period end", d.total.cur.open, "open")}{tile("Past SLA", d.dueSoon.overdue, "overdue", true)}{tile("Due within 1 day", d.dueSoon.today)}{tile("Due within 3 days", d.dueSoon.next3)}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="How long open tickets have waited" note="Open tickets by age and priority.">
          <TimeChart kind="bar" stacked data={d.ageing} series={[{ key: "P0", name: "P0", color: "var(--o1)" }, { key: "P1", name: "P1", color: "var(--o2)" }, { key: "P2", name: "P2", color: "var(--o3)" }, { key: "P3", name: "P3", color: "var(--o4)" }]} />
        </Panel>
        <Panel title={`Open tickets by ${d.bucket}`} note="Tickets still open at the end of each period.">
          <TimeChart kind="line" data={d.trend} series={[{ key: "open", name: "Open", color: "var(--v1)" }]} onPick={(p) => drill({ title: `Open at the end of ${p.label}`, slice: "open", on: { from: String(p.from), to: String(p.to) } })} />
        </Panel>
      </div>
      <Panel title="Who holds the backlog"><BreakdownTable rows={d.by.owner.filter((r) => r.cur.open)} dim="owner" dimLabel="Owner" columns={["open", "overdue", "resolved", "median"]} /></Panel>
    </div>
  );
}

function Studios({ d }: P) {
  const drill = useDrill();
  return (
    <div className="space-y-4 mt-3">
      <Panel title="Studios"><BreakdownTable rows={d.by.studio} dim="studio" dimLabel="Studio" /></Panel>
      <Panel title="What each studio raises" note="Tickets raised, ten largest categories. Click a cell to see its tickets.">
        {d.matrix.studios.length ? <HeatGrid corner="Studio" rows={d.matrix.studios.map((s) => s.label)} cols={d.matrix.categories} values={d.matrix.values} onPick={(r, c) => drill({ title: `${d.matrix.studios[r].label}: ${d.matrix.categories[c]}`, slice: "raised", where: { studio: d.matrix.studios[r].key, category: d.matrix.categories[c] } })} /> : <Empty />}
      </Panel>
      <Panel title="Departments"><BreakdownTable rows={d.by.department} dim="department" dimLabel="Department" /></Panel>
    </div>
  );
}

function People({ d }: P) {
  return (
    <div className="space-y-4 mt-3">
      <Panel title="Owners" note="Counted by each ticket's primary owner. Use it to balance work: ticket difficulty differs between people, and small counts swing easily.">
        <BreakdownTable rows={d.by.owner} dim="owner" dimLabel="Owner" columns={["raised", "resolved", "open", "overdue", "sla", "resp", "median", "reopened"]} limit={25}
          extra={{ label: "Open / limit", cell: (r) => { const max = EMPLOYEES.find((e) => e.id === r.key)?.maxWorkload; return max ? <span style={r.cur.open > max ? { color: "var(--v-bad)", fontWeight: 600 } : undefined}>{r.cur.open} / {max}</span> : <span className="text-muted-foreground">-</span>; } }} />
      </Panel>
      <WorkloadHeatmap />
      <Panel title="How tickets arrive"><BreakdownTable rows={d.by.source} dim="source" dimLabel="Source" columns={["raised", "resolved", "sla", "resp", "median", "reopened"]} /></Panel>
    </div>
  );
}

const WEEK = ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"], WEEK_IDX = [3, 4, 5, 6, 0, 1, 2];
const when = (t: number) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

function Issues({ d }: P) {
  const drill = useDrill();
  const from = 6, to = 22;
  const outside = d.heatmap.flat().reduce((a, b) => a + b, 0) - d.heatmap.reduce((a, r) => a + r.slice(from, to + 1).reduce((x, y) => x + y, 0), 0);
  const total = Math.max(1, d.total.cur.raised);
  const ranked = d.by.issue.filter((r) => r.cur.raised).map((r, i, xs) => ({ key: r.key, label: r.label, value: r.cur.raised, hint: `${Math.round((100 * xs.slice(0, i + 1).reduce((a, x) => a + x.cur.raised, 0)) / total)}%` }));
  return (
    <div className="space-y-4 mt-3">
      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="Most common issues" note="Tickets raised, with the running share of all tickets."><RankBars rows={ranked} onPick={(key, label) => drill({ title: label, slice: "raised", where: { issue: key } })} /></Panel>
        <Panel title="When tickets are raised" note={`Day and hour, studio time.${outside ? ` ${outside} more were raised before 6am or after 11pm.` : ""}`}>
          {d.total.cur.raised ? <HeatGrid small rows={WEEK} cols={Array.from({ length: to - from + 1 }, (_, i) => { const x = from + i; return x === 12 ? "12p" : x > 12 ? `${x - 12}p` : `${x}a`; })} values={WEEK_IDX.map((w) => d.heatmap[w].slice(from, to + 1))} /> : <Empty />}
          {d.sentimentRecorded > 0 && (
            <div className="mt-5"><h3 className="text-[13px] font-semibold mb-1">Client mood</h3><p className="text-[12px] text-muted-foreground mb-2">Recorded on {d.sentimentRecorded} of {d.total.cur.raised} tickets.</p><RankBars rows={d.sentiment.map((s) => ({ key: s.label, label: s.label, value: s.count, hint: `${Math.round((100 * s.count) / d.sentimentRecorded)}%` }))} /></div>
          )}
        </Panel>
      </div>
      <Panel title="Repeat issues" note="The same issue at the same studio, three or more times.">
        <SimpleTable head={["Issue", "Studio", "Times", "Comparison", "Still open", "Latest"]} rows={d.repeats.map((r) => ({ cells: [r.issue, r.studio, num(r.count), r.previous === null ? "-" : num(r.previous), num(r.open), when(r.lastAt)], onClick: () => drill({ title: `${r.studio}: ${r.issue}`, slice: "raised", where: { issue: r.issue, studio: r.studioKey } }) }))} left={2} />
      </Panel>
      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="Members with repeat tickets" note="Two or more tickets, matched by Momence profile."><SimpleTable head={["Member", "Main issue", "Tickets", "Open", "Unhappy", "Latest"]} rows={d.members.map((m) => ({ cells: [m.member, m.topIssue, num(m.count), num(m.open), num(m.negative), when(m.lastAt)] }))} left={2} /></Panel>
        <Panel title="Equipment with repeat faults" note="Two or more tickets for the same item."><SimpleTable head={["Item", "Studio", "Tickets", "Open", "Latest"]} rows={d.assets.map((a) => ({ cells: [a.asset, a.studio, num(a.count), num(a.open), when(a.lastAt)] }))} left={2} /></Panel>
      </div>
    </div>
  );
}

function SimpleTable({ head, rows, left = 1 }: { head: string[]; rows: Array<{ cells: string[]; onClick?: () => void }>; left?: number }) {
  if (!rows.length) return <Empty>None in this period.</Empty>;
  return (
    <div className="overflow-x-auto iris-scrollbar -mx-2">
      <table className="w-full text-[12px] tabular-nums">
        <thead className="text-muted-foreground"><tr className="border-b border-border">{head.map((h, i) => <th key={h} className={cn("font-medium py-2 px-2 whitespace-nowrap", i < left ? "text-left" : "text-right")}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, y) => <tr key={y} className="border-b border-border/50 hover:bg-muted/30">{r.cells.map((c, i) => <td key={i} title={i < left ? c : undefined} className={cn("py-1.5 px-2", i < left ? "text-left max-w-[260px] truncate" : "text-right whitespace-nowrap")}>{i === 0 && r.onClick ? <button type="button" onClick={r.onClick} className="hover:underline text-left truncate max-w-full">{c}</button> : c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const MEASURES: Array<{ id: string; label: string; unit: "n" | "%" | "h"; get: (m: Metrics) => number | null }> = [
  { id: "raised", label: "Raised", unit: "n", get: (m) => m.raised }, { id: "resolved", label: "Resolved", unit: "n", get: (m) => m.resolved },
  { id: "open", label: "Open at month end", unit: "n", get: (m) => m.open }, { id: "overdue", label: "Past SLA at month end", unit: "n", get: (m) => m.overdue },
  { id: "sla", label: "Resolved within SLA", unit: "%", get: (m) => m.slaPct }, { id: "resp", label: "First reply on time", unit: "%", get: (m) => m.respPct },
  { id: "median", label: "Median time to resolve", unit: "h", get: (m) => m.medianH }, { id: "p90", label: "Slowest 10% took over", unit: "h", get: (m) => m.p90H },
  { id: "esc", label: "Escalated", unit: "%", get: (m) => m.escalationPct }, { id: "reopen", label: "Reopened", unit: "%", get: (m) => m.reopenPct }, { id: "p0", label: "Critical raised", unit: "n", get: (m) => m.critical },
];

function Months({ d }: P) {
  const [id, setId] = React.useState("raised");
  const [by, setBy] = React.useState<"byStudio" | "byDepartment" | "byCategory">("byStudio");
  const m = MEASURES.find((x) => x.id === id)!;
  const cols = d.months.columns;
  // A rule before each new calendar month, so the two years of a month read as a pair.
  const starts = (i: number) => i === 0 || cols[i].slice(5) !== cols[i - 1].slice(5);
  const head = (label: string) => <thead><tr className="border-b border-border"><th className="text-left font-medium py-2 px-2 sticky left-0 bg-card min-w-[190px]">{label}</th>{cols.map((c, i) => <th key={c} className={cn("text-right font-medium py-2 px-2 whitespace-nowrap", starts(i) && "border-l border-border", c === d.months.last && "text-foreground")}>{monthLabel(c)}</th>)}</tr></thead>;
  const line = (key: string, label: string, values: Metrics[], x: (typeof MEASURES)[number], bold?: boolean) => <tr key={key} className={cn("border-b border-border/50", bold && "font-semibold")}><th scope="row" className="text-left font-medium py-1.5 px-2 sticky left-0 bg-card max-w-[260px] truncate" title={label}>{label}</th>{values.map((v, i) => <td key={i} className={cn("text-right py-1.5 px-2 whitespace-nowrap", starts(i) && "border-l border-border", cols[i] === d.months.last && "bg-muted/40")}>{show(x.get(v), x.unit)}</td>)}</tr>;
  return (
    <div className="space-y-4 mt-3">
      <Panel title="Month by month" note={`The 14 complete months to ${monthLabel(d.months.last)}, with the same month of each year side by side. Filters apply; the period picker does not.`}>
        <div className="overflow-x-auto iris-scrollbar"><table className="w-full text-[12px] tabular-nums text-muted-foreground [&_td]:text-foreground [&_th[scope]]:text-foreground">{head("Measure")}<tbody>{MEASURES.map((x) => line(x.id, x.label, d.months.total, x))}</tbody></table></div>
      </Panel>
      <Panel title="Broken down" action={
        <div className="flex gap-2 flex-wrap justify-end">
          <Select value={id} onValueChange={setId}><SelectTrigger className="h-8 w-[200px] text-[12px]" aria-label="Measure"><SelectValue /></SelectTrigger><SelectContent>{MEASURES.map((x) => <SelectItem key={x.id} value={x.id}>{x.label}</SelectItem>)}</SelectContent></Select>
          <Select value={by} onValueChange={(v) => setBy(v as typeof by)}><SelectTrigger className="h-8 w-[150px] text-[12px]" aria-label="Break down by"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="byStudio">By studio</SelectItem><SelectItem value="byDepartment">By department</SelectItem><SelectItem value="byCategory">By category</SelectItem></SelectContent></Select>
        </div>}>
        <div className="overflow-x-auto iris-scrollbar"><table className="w-full text-[12px] tabular-nums text-muted-foreground [&_td]:text-foreground [&_th[scope]]:text-foreground">{head(m.label)}<tbody>{(d.months[by] as MonthRow[]).map((r) => line(r.key, r.label, r.values, m))}{line("all", "All tickets", d.months.total, m, true)}</tbody></table></div>
      </Panel>
    </div>
  );
}

function Quality({ d }: P) {
  const drill = useDrill();
  return (
    <div className="space-y-4 mt-3">
      <Panel title="Data quality" note="Gaps in the records that weaken the figures on the other tabs.">
        <ul className="divide-y divide-border/60">
          {d.quality.map((q) => (
            <li key={q.id} className="flex items-center gap-4 py-3">
              {q.count ? <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: q.id === "safety_closed" ? "var(--v-bad)" : "var(--v-warn)" }} aria-label="Has gaps" /> : <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "var(--v-good)" }} aria-label="Complete" />}
              <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{q.label}</div><div className="text-[12px] text-muted-foreground">{q.why}</div></div>
              <div className="text-[13px] tabular-nums whitespace-nowrap"><b>{num(q.count)}</b> <span className="text-muted-foreground">of {num(q.of)}</span></div>
              <Button size="sm" variant="outline" className="h-7 text-[12px]" disabled={!q.count} onClick={() => drill({ title: q.label, slice: q.id })}>View</Button>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="How the figures are counted">
        <dl className="grid md:grid-cols-2 gap-x-8 gap-y-3">{KPIS.map((k) => <div key={k.label}><dt className="text-[13px] font-medium">{k.label}</dt><dd className="text-[12px] text-muted-foreground">{k.help}</dd></div>)}</dl>
        <p className="text-[12px] text-muted-foreground mt-4">Information-only tickets have nothing to resolve, and imported tickets were closed in bulk, so both are left out of everything except tickets raised.</p>
      </Panel>
    </div>
  );
}

function SavedViews({ query, onOpen }: { query: string; onOpen: (q: string) => void }) {
  const views = useUserCollections((s) => s.analyticsViews);
  const save = useUserCollections((s) => s.saveAnalyticsView);
  const remove = useUserCollections((s) => s.deleteAnalyticsView);
  const [name, setName] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const run = (p: Promise<void>, ok?: string) => p.then(() => { if (ok) { toast.success(ok); setName(""); } }, (e) => toast.error(e instanceof Error ? e.message : "Couldn't save"));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" className="h-8 text-[12px]"><Bookmark className="w-3.5 h-3.5 mr-1.5" />Saved views{views.length ? ` (${views.length})` : ""}</Button></PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3 space-y-2">
        {views.length ? views.map((v) => (
          <div key={v.id} className="flex items-center gap-1">
            <button type="button" onClick={() => { onOpen(v.query); setOpen(false); }} className="flex-1 text-left text-[13px] px-2 py-1.5 rounded hover:bg-muted truncate">{v.name}</button>
            <button type="button" aria-label={`Delete ${v.name}`} onClick={() => void run(remove(v.id))} className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        )) : <p className="text-[12px] text-muted-foreground px-1">Save the current period and filters to reopen them later.</p>}
        <form className="flex gap-2 pt-2 border-t border-border" onSubmit={(e) => { e.preventDefault(); void run(save(name, query), "View saved"); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this view" aria-label="View name" className="h-8 text-[12px]" maxLength={60} />
          <Button type="submit" size="sm" className="h-8 text-[12px]" disabled={!name.trim()}>Save</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
