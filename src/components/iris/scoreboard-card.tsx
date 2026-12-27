"use client";

import * as React from "react";
import { Award } from "lucide-react";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { bestThisWeek, buildScoreboard, onTimePct, updatesPct, type ScoreRow } from "@/lib/iris/scoreboard";
import { studioHours } from "@/lib/iris/sla-display";
import { useAppStore } from "@/lib/iris/store";
import { EMPLOYEE_MAP } from "@/lib/iris/types";
import { cn } from "@/lib/utils";

const pct = (n: number | null) => (n === null ? "None yet" : `${n}%`);
const age = (r: ScoreRow) => (r.oldestOpenDays === null ? "None open" : r.oldestOpenDays === 0 ? "Today" : `${r.oldestOpenDays}d`);
const names = (rows: ScoreRow[]) => rows.map((r) => r.name).join(rows.length === 2 ? " and " : ", ");

/** The last 7 days. Managers and admins see everyone they manage; anyone else sees only their own line. */
export function ScoreboardCard() {
  const me = useAppStore((s) => s.currentUser);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const rows = React.useMemo(() => {
    void dataVersion; // ALL_TICKETS changes in place
    return buildScoreboard(ALL_TICKETS, { nameOf: (id) => EMPLOYEE_MAP[id]?.name, hours: studioHours() });
  }, [dataVersion]);

  if (me.tier === "executive") {
    const mine = rows.find((r) => r.id === me.id);
    if (!mine) return null;
    return (
      <section aria-labelledby="score-title">
        <h2 id="score-title" className="text-[14px] font-semibold mb-2">Your week</h2>
        <dl className="iris-card grid grid-cols-2 sm:grid-cols-4 gap-4 px-4 py-3.5">
          <Stat label="Finished on time" value={pct(onTimePct(mine))} />
          <Stat label="Updates kept" value={pct(updatesPct(mine))} />
          <Stat label="Overdue now" value={String(mine.late)} />
          <Stat label="Oldest open" value={age(mine)} />
        </dl>
        <p className="mt-1.5 text-[12px] text-muted-foreground">{mine.late > 0 ? "Next step: post the cause of the delay and a completion date on each overdue ticket, or ask for more time. " : mine.updatesMissed > 0 ? "Next step: post a short update on each open ticket when it falls due. " : ""}Visible to you and managers only.</p>
      </section>
    );
  }

  if (!rows.length) return null;
  const best = bestThisWeek(rows);
  return (
    <section aria-labelledby="score-title">
      <div className="flex items-baseline gap-2 mb-2">
        <h2 id="score-title" className="text-[14px] font-semibold">Owner summary</h2>
        <span className="text-[12px] text-muted-foreground">Last 7 days. Visible to managers only.</span>
      </div>
      <div className="iris-card overflow-hidden">
        {best.length > 0 && (
          <p className="flex items-center gap-2 border-b border-border bg-emerald-500/10 px-4 py-2.5 text-[13px] text-emerald-800 dark:text-emerald-300">
            <Award className="w-4 h-4 shrink-0" />
            <span><b className="font-semibold">{names(best)}</b> completed every ticket on time and kept every update. Please take a moment to thank them.</span>
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-border text-left text-[12px] text-muted-foreground [&>th]:px-4 [&>th]:py-2 [&>th]:font-medium [&>th]:whitespace-nowrap">
                <th scope="col">Owner</th>
                <th scope="col" className="text-right">Finished on time</th>
                <th scope="col" className="text-right">Updates kept</th>
                <th scope="col" className="text-right">Overdue now</th>
                <th scope="col" className="text-right">Oldest open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} className="[&>td]:px-4 [&>td]:py-2.5 [&>td]:text-right [&>td]:whitespace-nowrap">
                  <th scope="row" className="px-4 py-2.5 text-left font-medium">{r.name}</th>
                  <td>{pct(onTimePct(r))}{r.finished > 0 && <span className="text-muted-foreground"> of {r.finished}</span>}</td>
                  <td>{pct(updatesPct(r))}</td>
                  <td className={cn(r.late > 0 && "font-semibold text-rose-600 dark:text-rose-400")}>{r.late}</td>
                  <td>{age(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
