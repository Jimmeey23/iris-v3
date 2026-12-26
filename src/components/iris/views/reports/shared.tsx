"use client";

import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell as PieCell,
  XAxis,
  YAxis,
  Tooltip as RTooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";

const CHART_COLORS = ["#8b5cf6", "#06b6d4", "#f59e0b", "#ec4899", "#10b981", "#6366f1", "#f43f5e", "#84cc16"];

export type CellValue = string | number;

export type Chart = { title: string; subtitle: string; type: "pie" | "bar" | "line"; data: { name: string; value: number }[]; color?: string; seriesName?: string };

export type Kpi = { label: string; value: string; detail: string; tone: "violet" | "sky" | "emerald" | "amber" | "rose" | "indigo" };

type InsightSection = { title: string; subtitle?: string; chart?: Chart; table?: { headers: string[]; rows: CellValue[][] }; span?: "full" | "half" };

type AiAnalysis = {
  headline: string;
  executiveSummary: string;
  keyFindings: { title: string; detail: string; evidence: string }[];
  patterns: { title: string; detail: string }[];
  spotlight: { name: string; observation: string; sentiment: "positive" | "mixed" | "negative" }[];
  recommendations: { action: string; owner: string; priority: "high" | "medium" | "low"; rationale: string }[];
  risks: string[];
  dataGaps: string[];
  model: string;
  generatedAt: string;
};

export type Insights = { kpis: Kpi[]; sections: InsightSection[]; ai: AiAnalysis | { error: string } | null; spotlightTitle: string };

export function ChartView({ chart, id, height = 240 }: { chart: Chart; id: string; height?: number }) {
  if (!chart.data.length) return <div className="py-10 text-center text-[11px] text-muted-foreground">No data in this period.</div>;
  return (
    <ResponsiveContainer width="100%" height={height}>
                        {chart.type === "pie" ? (
                          <PieChart>
                            <Pie data={chart.data} innerRadius={50} outerRadius={80} paddingAngle={2} dataKey="value" nameKey="name">
                              {chart.data.map((_, idx) => (
                                <PieCell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} stroke="none" />
                              ))}
                            </Pie>
                            <RTooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                          </PieChart>
                        ) : chart.type === "bar" ? (
                          <BarChart data={chart.data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.1} vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "currentColor", opacity: 0.5 }} axisLine={false} tickLine={false} interval={0} angle={chart.data.length > 6 ? -25 : 0} textAnchor={chart.data.length > 6 ? "end" : "middle"} height={chart.data.length > 6 ? 60 : 30} />
                            <YAxis tick={{ fontSize: 10, fill: "currentColor", opacity: 0.5 }} axisLine={false} tickLine={false} allowDecimals={false} />
                            <RTooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} cursor={{ fill: "currentColor", fillOpacity: 0.05 }} />
                            <Bar dataKey="value" name="Tickets" fill={chart.color || "#8b5cf6"} radius={[4, 4, 0, 0]} maxBarSize={28} />
                          </BarChart>
                        ) : (
                          <AreaChart data={chart.data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <defs>
                              <linearGradient id={`grad-${id}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={chart.color || "#8b5cf6"} stopOpacity={0.3} />
                                <stop offset="100%" stopColor={chart.color || "#8b5cf6"} stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.1} vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "currentColor", opacity: 0.5 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fontSize: 10, fill: "currentColor", opacity: 0.5 }} axisLine={false} tickLine={false} />
                            <RTooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                            <Area type="monotone" dataKey="value" name={chart.seriesName || "Value"} stroke={chart.color || "#8b5cf6"} strokeWidth={2} fill={`url(#grad-${id})`} />
                          </AreaChart>
                        )}
                      </ResponsiveContainer>
  );
}
