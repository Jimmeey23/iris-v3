"use client";

import * as React from "react";
import { toast } from "sonner";
import { ArrowRight, Eye, Hourglass, Loader2, Wrench, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PriorityBadge } from "@/components/iris/badges";
import { RootCauseDialog } from "@/components/iris/root-cause-dialog";
import { ticketsApi } from "@/lib/iris/live-data";
import { findPatterns, type IssuePattern } from "@/lib/iris/patterns";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { useAppStore } from "@/lib/iris/store";
import { buildToday, type TodayGroup, type TodayItem } from "@/lib/iris/today";
import { EMPLOYEE_MAP, STUDIO_MAP, type Employee } from "@/lib/iris/types";
import { ownerOptions } from "@/lib/iris/owner-options";
import { studioHours } from "@/lib/iris/sla-display";
import { ScoreboardCard } from "@/components/iris/scoreboard-card";
import { cn } from "@/lib/utils";

const PAGE = 15;
const GROUPS: Array<{ id: TodayGroup; title: string; hint: string; icon: typeof Zap; tone: string }> = [
  { id: "now", title: "Do now", hint: "Needs someone today", icon: Zap, tone: "text-rose-600 dark:text-rose-400" },
  { id: "waiting", title: "Waiting on someone", hint: "Nothing to do until they reply or the date comes", icon: Hourglass, tone: "text-amber-600 dark:text-amber-400" },
  { id: "watch", title: "Keep an eye on", hint: "On track", icon: Eye, tone: "text-muted-foreground" },
];
const studioName = (code: string) => STUDIO_MAP[code]?.name ?? code;

/** One ranked list: what needs you now, what is waiting on someone, what is on track. */
export function TodayView() {
  const me = useAppStore((s) => s.currentUser);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const setCurrentView = useAppStore((s) => s.setCurrentView);
  const [chosen, setChosen] = React.useState<"mine" | "all" | null>(null);
  const [fixing, setFixing] = React.useState<IssuePattern | null>(null);
  const canAssign = me.tier !== "executive";

  const lists = React.useMemo(() => {
    void dataVersion; // ALL_TICKETS changes in place
    const build = (scope: "mine" | "all") => buildToday(ALL_TICKETS, { me: me.id, scope, canAssign, ownerName: (id) => EMPLOYEE_MAP[id]?.name ?? null, hours: studioHours() });
    return { mine: build("mine"), all: build("all") };
  }, [dataVersion, me.id, canAssign]);
  const patterns = React.useMemo(() => {
    void dataVersion;
    return findPatterns(ALL_TICKETS, studioName).slice(0, 3);
  }, [dataVersion]);

  const total = (l: typeof lists.mine) => l.now.length + l.waiting.length + l.watch.length;
  // People who own nothing (most of the front desk) start on their studio's list, not a blank page.
  const scope = chosen ?? (total(lists.mine) > 0 ? "mine" : "all");
  const list = lists[scope];
  const first = me.name.split(" ")[0];

  return (
    <div className="px-4 sm:px-6 py-6 max-w-[1000px] mx-auto space-y-6">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Today{first ? `, ${first}` : ""}</h1>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            {list.now.length ? `${list.now.length} to do now` : "Nothing urgent"}
            {list.waiting.length ? ` · ${list.waiting.length} waiting on someone` : ""}
          </p>
        </div>
        <div className="flex rounded-lg bg-muted/60 p-0.5" role="group" aria-label="Whose tickets">
          {(["mine", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={scope === s}
              onClick={() => setChosen(s)}
              className={cn("h-8 px-3 rounded-md text-[12px] font-medium", scope === s ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {s === "mine" ? "Mine" : "Everyone"} <span className="text-muted-foreground tabular-nums">{total(lists[s])}</span>
            </button>
          ))}
        </div>
      </header>

      {patterns.length > 0 && (
        <section aria-label="Keeps happening" className="iris-card divide-y divide-border border-amber-500/40">
          {patterns.map((p) => (
            <div key={p.key} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <Wrench className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-[13px] font-semibold">{p.headline}</p>
                <p className="text-[12px] text-muted-foreground">{p.openCount ? `${p.openCount} still open. ` : ""}Fix the root cause instead of each report?</p>
              </div>
              <Button size="sm" variant="outline" className="h-8 text-[12px]" onClick={() => setFixing(p)}>Fix root cause</Button>
            </div>
          ))}
        </section>
      )}

      {total(list) === 0 ? (
        <div className="iris-card px-6 py-14 text-center">
          <p className="text-[15px] font-semibold">All clear</p>
          <p className="mt-1 text-[13px] text-muted-foreground">No open tickets here.</p>
          <Button className="mt-4" size="sm" onClick={() => setCurrentView("ai_assistant")}>Report an issue</Button>
        </div>
      ) : (
        GROUPS.map((g) => <Group key={`${g.id}:${scope}`} group={g} items={list[g.id]} canAssign={canAssign} />)
      )}

      <ScoreboardCard />

      {fixing && <RootCauseDialog pattern={fixing} studioName={studioName} onClose={() => setFixing(null)} />}
    </div>
  );
}

function Group({ group, items, canAssign }: { group: (typeof GROUPS)[number]; items: TodayItem[]; canAssign: boolean }) {
  const [limit, setLimit] = React.useState(PAGE);
  if (!items.length) return null;
  const Icon = group.icon;
  return (
    <section aria-labelledby={`today-${group.id}`}>
      <div className="flex items-baseline gap-2 mb-2">
        <Icon className={cn("w-4 h-4 self-center", group.tone)} />
        <h2 id={`today-${group.id}`} className="text-[14px] font-semibold">{group.title} <span className="font-normal text-muted-foreground tabular-nums">{items.length}</span></h2>
        <span className="text-[12px] text-muted-foreground max-sm:hidden">{group.hint}</span>
      </div>
      <ul className="iris-card divide-y divide-border overflow-hidden">
        {items.slice(0, limit).map((i) => <TodayRow key={i.ticket.id} item={i} canAssign={canAssign} />)}
      </ul>
      {items.length > limit && (
        <Button variant="ghost" size="sm" className="mt-2 text-[12px]" onClick={() => setLimit((l) => l + PAGE * 2)}>Show {Math.min(PAGE * 2, items.length - limit)} more</Button>
      )}
    </section>
  );
}

function TodayRow({ item, canAssign }: { item: TodayItem; canAssign: boolean }) {
  const { ticket: t, step, action, group, reason } = item;
  const openTicket = useAppStore((s) => s.openTicket);
  const [busy, setBusy] = React.useState(false);
  const owner = t.assigneeId ? EMPLOYEE_MAP[t.assigneeId]?.name : null;

  const save = async (changes: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await ticketsApi.update(t.id, changes);
      toast.success(`${t.ticketId}: ${done}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30 max-sm:flex-col max-sm:items-stretch">
      <button type="button" onClick={() => openTicket(t.id)} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-2 min-w-0">
          <PriorityBadge priority={t.priority} size="xs" />
          <span className="text-[13.5px] font-semibold truncate">{t.title}</span>
        </span>
        <span className={cn("block text-[12.5px] mt-0.5", group === "now" ? "text-rose-600 dark:text-rose-400" : "text-foreground/85")}>{reason}</span>
        <span className="block text-[12px] text-muted-foreground mt-0.5 [overflow-wrap:anywhere]">
          {/* The wait is already the reason in the waiting group. */}
          {step.next} · {[owner ?? "No owner", t.studioCode ? studioName(t.studioCode).split(",")[0] : null].filter(Boolean).join(" · ")}
        </span>
      </button>
      {action.kind === "assign" ? (
        canAssign && <AssignPicker people={ownerOptions(t).people} departments={t.departmentCodes?.length ? t.departmentCodes : t.departmentCode ? [t.departmentCode] : []} title={t.title} busy={busy} onPick={(id, name) => void save({ assigneeId: id, assigneeIds: [id] }, `assigned to ${name}`)} />
      ) : (
        <Button
          size="sm"
          variant={group === "now" ? "default" : "outline"}
          className="h-9 shrink-0 text-[12.5px] sm:min-w-[92px]"
          disabled={busy}
          aria-label={`${action.label}: ${t.title}`}
          onClick={() => {
            if (action.kind === "accept") void save({ acknowledge: true, status: t.status === "open" ? "in_progress" : t.status }, "accepted");
            else if (action.kind === "start") void save({ status: "in_progress" }, "work started");
            else openTicket(t.id, { update: true });
          }}
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : action.kind === "update" ? <ArrowRight className="w-3.5 h-3.5" /> : null}
          {action.label}
        </Button>
      )}
    </li>
  );
}

/** Pick an owner in place; people in the ticket's department come first. */
function AssignPicker({ people, departments, title, busy, onPick }: { people: Employee[]; departments: string[]; title: string; busy: boolean; onPick: (id: string, name: string) => void }) {
  const inDept = people.filter((e) => departments.includes(e.departmentCode));
  const others = people.filter((e) => !departments.includes(e.departmentCode));
  return (
    <select
      value=""
      disabled={busy}
      aria-label={`Assign: ${title}`}
      onChange={(e) => { const p = EMPLOYEE_MAP[e.target.value]; if (p) onPick(p.id, p.name); }}
      className="h-9 shrink-0 rounded-md bg-primary text-primary-foreground px-3 text-[12.5px] font-medium [&_option]:bg-background [&_option]:text-foreground [&_optgroup]:bg-background [&_optgroup]:text-foreground"
    >
      <option value="">Assign to…</option>
      {inDept.length > 0 && <optgroup label="In this department">{inDept.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup>}
      <optgroup label={inDept.length ? "Everyone else" : "Everyone"}>{others.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup>
    </select>
  );
}
