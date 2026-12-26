"use client";

import * as React from "react";
import { REPORTS, REPORT_CATEGORIES, ReportItem } from "@/lib/iris/reports";
import { api } from "@/lib/iris/live-data";
import { cn } from "@/lib/utils";
import {
  Search,
  FileBarChart,
  X,
  BarChart3,
  PieChart as PieChartIcon,
  Table,
  Grid3x3,
  FileText,
  Database,
  CheckCircle2,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ReportDetailDialog } from "@/components/iris/views/reports/detail-dialog";

type Availability = Record<string, { available: boolean; reason?: string }>;

export function ReportsView() {
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [type, setType] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [selectedReport, setSelectedReport] = React.useState<ReportItem | null>(null);
  const [availability, setAvailability] = React.useState<Availability | null>(null);

  React.useEffect(() => {
    api<{ availability: Availability }>("/api/reports")
      .then((r) => setAvailability(r.availability))
      .catch(() => setAvailability({}));
  }, []);

  const isLive = React.useCallback((code: string) => availability?.[code]?.available ?? true, [availability]);
  const liveCount = availability ? REPORTS.filter((r) => availability[r.code]?.available).length : null;

  const filtered = React.useMemo(() => {
    return REPORTS.filter((r) => {
      if (search) {
        const q = search.toLowerCase();
        if (!r.name.toLowerCase().includes(q) && !r.description.toLowerCase().includes(q) && !r.code.toLowerCase().includes(q)) return false;
      }
      if (category !== "all" && r.category !== category) return false;
      if (type !== "all" && r.type !== type) return false;
      if (status === "live" && !isLive(r.code)) return false;
      if (status === "unavailable" && isLive(r.code)) return false;
      return true;
    });
  }, [search, category, type, status, isLive]);

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground mb-1">
            <FileBarChart className="w-3 h-3 text-violet-500" />
            {REPORTS.length} Reports · Live Data
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Reports Library</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Every report runs against live tickets and covers what you have access to - export to CSV, Excel, PDF, JSON or Markdown.
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Total Reports" value={REPORTS.length} icon={FileBarChart} color="violet" />
        <StatCard label="Live Reports" value={liveCount ?? "…"} icon={CheckCircle2} color="emerald" />
        <StatCard label="Categories" value={REPORT_CATEGORIES.length} icon={PieChartIcon} color="sky" />
        <StatCard label="Awaiting Data" value={liveCount === null ? "…" : REPORTS.length - liveCount} icon={Database} color="amber" />
      </div>

      {/* Filters */}
      <div className="iris-card-elevated p-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search reports by name, code, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-[12px]"
            />
          </div>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-8 w-[180px] text-[12px]">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {REPORT_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="h-8 w-[120px] text-[12px]">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="tabular">Tabular</SelectItem>
              <SelectItem value="chart">Chart</SelectItem>
              <SelectItem value="summary">Summary</SelectItem>
              <SelectItem value="matrix">Matrix</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 w-[150px] text-[12px]">
              <SelectValue placeholder="Availability" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Reports</SelectItem>
              <SelectItem value="live">Live only</SelectItem>
              <SelectItem value="unavailable">Awaiting data</SelectItem>
            </SelectContent>
          </Select>
          {(search || category !== "all" || type !== "all" || status !== "all") && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-[12px]"
              onClick={() => { setSearch(""); setCategory("all"); setType("all"); setStatus("all"); }}
            >
              <X className="w-3 h-3 mr-1" />Clear
            </Button>
          )}
        </div>
      </div>

      {/* Reports Grid */}
      <div className="text-[11px] text-muted-foreground">
        Showing <span className="font-semibold text-foreground">{filtered.length}</span> of {REPORTS.length} reports
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map((r, i) => {
          const live = isLive(r.code);
          return (
            <button
              key={r.code}
              onClick={() => setSelectedReport(r)}
              className={cn(
                "text-left iris-card-elevated p-4 hover:scale-[1.01] transition-transform iris-fade-in-up group",
                !live && "opacity-70",
              )}
              style={{ animationDelay: `${Math.min(i * 20, 300)}ms` }}
            >
              <div className="flex items-start gap-2 mb-2">
                <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0",
                  r.type === "tabular" ? "bg-sky-500/10 text-sky-500" :
                  r.type === "chart" ? "bg-violet-500/10 text-violet-500" :
                  r.type === "summary" ? "bg-emerald-500/10 text-emerald-500" :
                  "bg-amber-500/10 text-amber-500"
                )}>
                  {r.type === "tabular" ? <Table className="w-4 h-4" /> :
                   r.type === "chart" ? <BarChart3 className="w-4 h-4" /> :
                   r.type === "summary" ? <FileText className="w-4 h-4" /> :
                   <Grid3x3 className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-mono text-muted-foreground">{r.code}</div>
                  <div className="text-[13px] font-semibold leading-tight group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors line-clamp-1">
                    {r.name}
                  </div>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="text-[11px] text-muted-foreground line-clamp-2 mb-3 leading-relaxed">
                {r.description}
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {live ? (
                  <span className="px-1.5 py-0.5 text-[9px] font-semibold rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 uppercase">Live</span>
                ) : (
                  <span className="px-1.5 py-0.5 text-[9px] font-semibold rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 uppercase">Awaiting data</span>
                )}
                {live && ["csv", "xlsx", "pdf"].map((f) => (
                  <span key={f} className="px-1.5 py-0.5 text-[9px] font-medium rounded bg-muted text-muted-foreground uppercase">{f}</span>
                ))}
                <span className="text-[10px] text-muted-foreground ml-auto">{r.category}</span>
              </div>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-20">
          <FileBarChart className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <div className="text-[13px] text-muted-foreground">No reports match your filters</div>
        </div>
      )}

      {/* Report Detail Dialog */}
      <Dialog open={!!selectedReport} onOpenChange={(open) => !open && setSelectedReport(null)}>
        {selectedReport && (
          <DialogContent className="max-w-[1400px] h-[92vh] max-h-[92vh] overflow-hidden p-0 gap-0 flex flex-col">
            <ReportDetailDialog report={selectedReport} />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, color }: { label: string; value: string | number; icon: React.ComponentType<{ className?: string }>; color: "violet" | "sky" | "emerald" | "amber" | "indigo" }) {
  const colors = {
    violet: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
    sky: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    indigo: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  };
  return (
    <div className="iris-card-elevated p-3 flex items-center gap-3">
      <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center", colors[color])}>
        <Icon className="w-4 h-4" />
      </div>
      <div>
        <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{label}</div>
        <div className="text-lg font-bold tabular-nums">{value}</div>
      </div>
    </div>
  );
}
