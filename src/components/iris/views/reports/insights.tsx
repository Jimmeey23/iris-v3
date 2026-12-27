"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Database, TrendingUp, Sparkles, Lightbulb, Target, ShieldAlert, Users } from "lucide-react";
import { type Kpi, type CellValue, type Insights, ChartView } from "@/components/iris/views/reports/shared";

const TONE: Record<Kpi["tone"], string> = {
  violet: "from-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20",
  sky: "from-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  emerald: "from-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  amber: "from-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  rose: "from-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
  indigo: "from-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
};

const PRIORITY_PILL = { high: "bg-rose-500/10 text-rose-600", medium: "bg-amber-500/10 text-amber-600", low: "bg-sky-500/10 text-sky-600" } as const;

const SENTIMENT_PILL = { positive: "bg-emerald-500/10 text-emerald-600", mixed: "bg-amber-500/10 text-amber-600", negative: "bg-rose-500/10 text-rose-600" } as const;

function InsightCard({ title, icon: Icon, subtitle, children, className }: { title: string; icon?: React.ComponentType<{ className?: string }>; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("iris-card-elevated overflow-hidden min-w-0", className)}>
      <div className="px-4 py-2.5 border-b border-border bg-muted/20 flex items-center gap-2">
        {Icon && <Icon className="w-3.5 h-3.5 text-violet-500 shrink-0" />}
        <div className="min-w-0">
          <div className="text-[12px] font-semibold">{title}</div>
          {subtitle && <div className="text-[10px] text-muted-foreground">{subtitle}</div>}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function MiniTable({ headers, rows, flush = true }: { headers: string[]; rows: CellValue[][]; flush?: boolean }) {
  if (!rows.length) return <div className="py-6 text-center text-[11px] text-muted-foreground">Nothing to show in this period.</div>;
  return (
    <div className={cn("overflow-x-auto iris-scrollbar max-h-[380px]", flush ? "-mx-4 -mb-4" : "rounded-md border border-border")}>
      <table className="w-full text-[11px]">
        <thead className="sticky top-0 bg-muted/60 backdrop-blur">
          <tr className="border-b border-border">
            {headers.map((h) => <th key={h} className="text-left px-3 py-2 font-semibold text-[10px] uppercase tracking-wider text-muted-foreground whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-violet-500/5">
              {r.map((c, j) => (
                <td key={j} className={cn("px-3 py-1.5 align-top", typeof c === "number" ? "tabular-nums font-medium whitespace-nowrap" : String(c).length > 60 ? "min-w-[240px] max-w-[420px]" : "whitespace-nowrap")}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The structured "Insights" tab: KPI tiles, AI analysis, then chart and table sections. */
export function InsightsView({ insights }: { insights: Insights }) {
  const ai = insights.ai && !("error" in insights.ai) ? insights.ai : null;
  const aiError = insights.ai && "error" in insights.ai ? insights.ai.error : null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {insights.kpis.map((k) => (
          <div key={k.label} className={cn("rounded-xl border bg-gradient-to-br to-transparent p-3 min-w-0", TONE[k.tone])}>
            <div className="text-[10px] font-semibold uppercase tracking-wider opacity-80 truncate">{k.label}</div>
            <div className="text-[22px] font-bold tabular-nums leading-tight mt-0.5 text-foreground">{k.value}</div>
            <div className="text-[10px] text-muted-foreground leading-snug mt-0.5">{k.detail}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-violet-500/25 bg-gradient-to-br from-violet-500/[0.07] via-indigo-500/[0.04] to-transparent p-4">
        <div className="flex items-center gap-2 mb-2">
          <div className="w-7 h-7 rounded-lg bg-violet-500 text-white flex items-center justify-center"><Sparkles className="w-3.5 h-3.5" /></div>
          <div className="text-[13px] font-semibold">AI analysis</div>
          {ai && <span className="ml-auto text-[10px] text-muted-foreground">Generated {new Date(ai.generatedAt).toLocaleString("en-IN")}</span>}
        </div>
        {!insights.ai ? (
          <div className="text-[12px] text-muted-foreground">No tickets in this period to analyse.</div>
        ) : aiError ? (
          <div className="text-[12px] text-amber-700 dark:text-amber-300">{aiError}</div>
        ) : ai ? (
          <div className="space-y-4">
            <div>
              <div className="text-[15px] font-semibold leading-snug">{ai.headline}</div>
              <p className="text-[12.5px] text-muted-foreground leading-relaxed mt-1.5">{ai.executiveSummary}</p>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <InsightCard title="Key findings" icon={Lightbulb}>
                <ol className="space-y-2.5">
                  {ai.keyFindings.map((f, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-violet-500/10 text-violet-600 text-[10px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold">{f.title}</div>
                        <div className="text-[11.5px] text-muted-foreground leading-relaxed">{f.detail}</div>
                        <div className="text-[10.5px] mt-0.5 text-violet-700 dark:text-violet-300">{f.evidence}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              </InsightCard>
              <InsightCard title="Recommended actions" icon={Target}>
                <ul className="space-y-2.5">
                  {ai.recommendations.map((r, i) => (
                    <li key={i} className="rounded-lg border border-border bg-muted/20 p-2.5">
                      <div className="flex items-start gap-2">
                        <span className={cn("text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 mt-px", PRIORITY_PILL[r.priority])}>{r.priority}</span>
                        <div className="text-[12px] font-medium leading-snug">{r.action}</div>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{r.rationale}</div>
                      <div className="text-[10px] text-muted-foreground mt-1">Owner: <span className="font-medium text-foreground">{r.owner}</span></div>
                    </li>
                  ))}
                </ul>
              </InsightCard>
              <InsightCard title={insights.spotlightTitle} icon={Users}>
                {ai.spotlight.length === 0 ? <div className="text-[11px] text-muted-foreground">Nothing stood out.</div> : (
                  <ul className="space-y-2">
                    {ai.spotlight.map((sp, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className={cn("text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 mt-px", SENTIMENT_PILL[sp.sentiment])}>{sp.sentiment}</span>
                        <div className="min-w-0 text-[11.5px] leading-relaxed"><span className="font-semibold">{sp.name}</span> <span className="text-muted-foreground">{sp.observation}</span></div>
                      </li>
                    ))}
                  </ul>
                )}
              </InsightCard>
              <InsightCard title="Patterns" icon={TrendingUp}>
                <ul className="space-y-2">
                  {ai.patterns.map((pt, i) => (
                    <li key={i} className="text-[11.5px] leading-relaxed"><span className="font-semibold">{pt.title}.</span> <span className="text-muted-foreground">{pt.detail}</span></li>
                  ))}
                </ul>
              </InsightCard>
            </div>
            {(ai.risks.length > 0 || ai.dataGaps.length > 0) && (
              <div className="grid gap-3 md:grid-cols-2">
                {ai.risks.length > 0 && (
                  <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3">
                    <div className="text-[11px] font-semibold flex items-center gap-1.5 mb-1.5 text-rose-700 dark:text-rose-300"><ShieldAlert className="w-3.5 h-3.5" />Risks & watch-outs</div>
                    <ul className="list-disc pl-4 space-y-1 text-[11.5px] text-muted-foreground">{ai.risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  </div>
                )}
                {ai.dataGaps.length > 0 && (
                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                    <div className="text-[11px] font-semibold flex items-center gap-1.5 mb-1.5 text-amber-700 dark:text-amber-300"><Database className="w-3.5 h-3.5" />Data gaps</div>
                    <ul className="list-disc pl-4 space-y-1 text-[11.5px] text-muted-foreground">{ai.dataGaps.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  </div>
                )}
              </div>
            )}
            <div className="text-[10px] text-muted-foreground">AI-written from the figures and staff notes in this report. Check before acting.</div>
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {insights.sections.map((s, i) => (
          <InsightCard key={i} title={s.title} subtitle={s.subtitle} className={s.span === "full" || (s.chart && s.table) ? "lg:col-span-2" : undefined}>
            <div className={cn(s.chart && s.table && "grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
              {s.chart && <ChartView chart={s.chart} id={`ins-${i}`} height={s.table ? 260 : 220} />}
              {s.table && <div className="min-w-0"><MiniTable headers={s.table.headers} rows={s.table.rows} flush={!s.chart} /></div>}
            </div>
          </InsightCard>
        ))}
      </div>
    </div>
  );
}
