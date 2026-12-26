"use client";

/**
 * Escalation ladder panel for the ticket workspace sidebar.
 *
 * The owner stays the owner at every level; each level brings in someone to oversee.
 * Shows who that is, when the next person comes in, and what already happened (from
 * escalation_log). Admins and managers can move it a level, and whoever oversees it can
 * formally take it over. Both need a reason, which lands in the same history.
 */

import * as React from "react";
import { toast } from "sonner";
import { ticketsApi } from "@/lib/iris/live-data";
import { formatRelativeTime } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ESCALATION_STEP_DAYS } from "@/lib/iris/ops-policy";
import { followUpLabel } from "@/lib/iris/follow-up";
import { istDate } from "@/lib/iris/when";
import { ArrowUpCircle, ArrowDownCircle, ChevronDown, ChevronUp, Timer, UserCheck } from "lucide-react";

type Data = Awaited<ReturnType<typeof ticketsApi.escalation>>;

function countdown(toIso: string, now: number): { text: string; overdue: boolean } {
  const ms = new Date(toIso).getTime() - now;
  const overdue = ms <= 0;
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86_400_000);
  const h = Math.floor((abs % 86_400_000) / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const parts = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return { text: overdue ? `due ${parts} ago` : `in ${parts}`, overdue };
}

export function EscalationLadder({
  ticketId,
  level,
  priority,
  canManage,
  canTakeOver,
  readOnly,
  ticketClosed,
  refreshKey,
}: {
  ticketId: string;
  level: number;
  refreshKey?: string;
  priority: string;
  canManage: boolean;
  /** Overseers, managers and admins who don't already own it. */
  canTakeOver: boolean;
  readOnly: boolean;
  ticketClosed: boolean;
}) {
  const [data, setData] = React.useState<Data | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const [busy, setBusy] = React.useState(false);
  const [move, setMove] = React.useState<"up" | "down" | "over" | null>(null);
  const [reason, setReason] = React.useState("");
  const [showHistory, setShowHistory] = React.useState(false);

  const load = React.useCallback(() => {
    ticketsApi.escalation(ticketId).then(setData).catch(() => {});
  }, [ticketId]);
  React.useEffect(load, [load, level, refreshKey]);
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const cur = data?.level ?? level;
  const maxLevel = data?.maxLevel ?? 3;

  const apply = async () => {
    if (!move) return;
    const next = move === "up" ? cur + 1 : cur - 1;
    setBusy(true);
    try {
      await ticketsApi.update(
        ticketId,
        move === "over"
          ? { takeOver: reason.trim() }
          : { escalationLevel: next, escalationReason: reason.trim() || undefined, ...(move === "up" ? { status: "escalated" } : {}) },
      );
      toast.success(move === "over" ? "You own this ticket now" : move === "up" ? `Escalated to level ${next}` : `De-escalated to level ${next}`);
      setMove(null);
      setReason("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  const cd = data?.nextEscalationAt && !ticketClosed ? countdown(data.nextEscalationAt, now) : null;
  const breached = data?.slaStatus === "breached";

  return (
    <div className="iris-card">
      <div className="px-5 pt-5 flex items-center gap-2">
        <h2 className="text-[14px] font-semibold ">Escalation</h2>
        <span className={cn("ml-auto text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-full", cur > 0 ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-muted text-muted-foreground")}>
          {cur > 0 ? `Level ${cur}` : "Not escalated"}
        </span>
      </div>
      <div className="px-5 pb-5 pt-2.5 space-y-3">
        {/* Rungs */}
        <ol>
          {(data?.ladder ?? [
            { level: 0, role: "owner", name: null },
            { level: 1, role: "overseer", name: null },
            { level: 2, role: "overseer", name: null },
            { level: 3, role: "overseer", name: null },
          ]).map((rung, i, all) => {
            // A resolved/closed ticket keeps its level for the record, but nothing is "burning".
            const active = rung.level === cur && !ticketClosed;
            const passed = rung.level < cur;
            const reached = rung.level <= cur;
            const days = ESCALATION_STEP_DAYS[rung.level - 1];
            const when = priority === "P0" ? `${(data?.afterBreachHours ?? 6) * rung.level} hours` : `${days} working day${days === 1 ? "" : "s"}`;
            return (
              <li key={rung.level} className="relative flex items-center gap-3 py-1.5 text-[13px]" aria-current={active ? "step" : undefined}>
                {i < all.length - 1 && <span className={cn("absolute left-[11px] top-[calc(50%+12px)] h-[calc(100%-24px)] w-px", passed ? "bg-rose-500/50" : "bg-border")} aria-hidden />}
                <span
                  className={cn(
                    "w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[11.5px] font-semibold tabular-nums",
                    active ? (cur > 0 ? "bg-rose-500 text-white" : "bg-primary text-primary-foreground") : passed ? "bg-rose-500/12 text-rose-600 dark:text-rose-400" : "bg-muted text-muted-foreground",
                  )}
                  aria-hidden
                >
                  {rung.level}
                </span>
                <span className="min-w-0">
                  <span className={cn("block leading-tight", active ? "font-semibold" : "font-medium text-foreground/85")}>
                    {rung.name ?? (rung.level === 0 ? "Nobody yet" : "Nobody new")}
                  </span>
                  <span className="block text-[11.5px] text-muted-foreground">{rung.level === 0 ? (cur > 0 && !ticketClosed ? "Owner, still responsible" : "Owner") : reached ? "Overseeing" : `Joins ${when} after the deadline`}</span>
                </span>
              </li>
            );
          })}
        </ol>

        {/* Next automatic escalation */}
        {cd && breached && (
          <div className={cn("flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[12px]", cd.overdue ? "bg-rose-500/10 text-rose-600" : "bg-amber-500/10 text-amber-700 dark:text-amber-400")}>
            <Timer className="w-3 h-3 shrink-0" />
            <span>
              {data?.heldUntil ? `The owner gave a new date, so level ${cur + 1} waits until ${followUpLabel(istDate(new Date(data.heldUntil)))}` : `Level ${cur + 1} ${cd.text}`}
            </span>
          </div>
        )}
        {/* Manual controls */}
        {canManage && !readOnly && !ticketClosed && (
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" className="h-8 flex-1 text-[12px]" disabled={busy || cur >= maxLevel} onClick={() => setMove(move === "up" ? null : "up")}>
              <ArrowUpCircle className="w-3 h-3 mr-1" /> Escalate
            </Button>
            <Button size="sm" variant="outline" className="h-8 flex-1 text-[12px]" disabled={busy || cur <= 0} onClick={() => setMove(move === "down" ? null : "down")}>
              <ArrowDownCircle className="w-3 h-3 mr-1" /> De-escalate
            </Button>
          </div>
        )}
        {canTakeOver && !readOnly && !ticketClosed && move !== "over" && (
          <Button size="sm" variant="ghost" className="h-8 w-full text-[12px]" disabled={busy} onClick={() => setMove("over")}>
            <UserCheck className="w-3 h-3 mr-1" /> Take over as owner
          </Button>
        )}
        {move && (
          <div className="space-y-1.5">
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-label="Reason"
              placeholder={move === "over" ? "Why are you taking this over? A delay so far stays on the current owner's record." : move === "up" ? "Why is this being escalated?" : "Why is this being de-escalated?"}
              className="text-[12px] min-h-[48px]"
              autoFocus
            />
            <div className="flex gap-1.5">
              <Button size="sm" className="h-8 text-[12px]" disabled={busy || reason.trim().length < 5} onClick={apply}>
                {move === "over" ? "Take over" : `Confirm level ${move === "up" ? cur + 1 : cur - 1}`}
              </Button>
              <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => { setMove(null); setReason(""); }}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* History */}
        {(data?.history.length ?? 0) > 0 && (
          <div>
            <button
              type="button"
              className="flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
              onClick={() => setShowHistory((v) => !v)}
            >
              {showHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              History ({data!.history.length})
            </button>
            {showHistory && (
              <div className="mt-1.5 space-y-1.5 max-h-[160px] overflow-y-auto">
                {data!.history.map((h, i) => (
                  <div key={i} className="rounded-md border border-border bg-muted/20 p-2 text-[11.5px]">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold tabular-nums">L{h.level}</span>
                      <span className={cn("px-1 py-px rounded font-medium", h.automatic ? "bg-violet-500/10 text-violet-600" : "bg-sky-500/10 text-sky-600")}>
                        {h.automatic ? "auto" : "manual"}
                      </span>
                      {h.toName && <span className="text-muted-foreground truncate">→ {h.toName}</span>}
                      <span className="ml-auto text-muted-foreground shrink-0">{formatRelativeTime(h.at)}</span>
                    </div>
                    <div className="mt-0.5 text-muted-foreground leading-snug">{h.reason}</div>
                    {h.byName && !h.automatic && <div className="mt-0.5 text-muted-foreground/80">by {h.byName}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
