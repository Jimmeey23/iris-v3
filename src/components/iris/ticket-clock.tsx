"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { spanLabel } from "@/lib/iris/today";
import { formatDateTime } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";
import { BreachRiskBadge } from "./smart-badges";

type Tone = "ok" | "soon" | "late" | "paused" | "done";
const FILL: Record<Tone, string> = { ok: "bg-primary", soon: "bg-amber-500", late: "bg-rose-500", paused: "bg-muted-foreground/50", done: "bg-primary" };
const TEXT: Record<Tone, string> = {
  ok: "text-foreground",
  soon: "text-amber-700 dark:text-amber-400",
  late: "text-rose-600 dark:text-rose-400",
  paused: "text-muted-foreground",
  done: "text-foreground",
};
const DAY = 86_400_000;
const at = (v?: string | Date | null) => (v ? +new Date(v) : null);

type Stop = { label: string; value: string; tone: Tone; when: string | null; reached: boolean };

/** One stop: finished (on time or late), or how long is left. */
function stop(p: { target: number | null; finished: number | null; now: number; paused: boolean; breached: boolean; open: string; past: string; isDone: boolean }): Stop {
  const { target, finished, now } = p;
  if (finished || p.isDone) {
    const late = finished && target && finished - target > 60_000 ? spanLabel(finished - target) : null;
    return { label: p.past, value: late ? `${late} late` : finished && target ? "On time" : "Done", tone: late ? "late" : "done", when: finished ? formatDateTime(new Date(finished)) : null, reached: true };
  }
  if (!target) return { label: p.open, value: "Not set", tone: "paused", when: null, reached: false };
  const left = target - now;
  const when = formatDateTime(new Date(target));
  if (p.paused) return { label: p.open, value: "Clock paused", tone: "paused", when, reached: false };
  if (left < 0) return { label: p.open, value: `${spanLabel(-left)} overdue`, tone: "late", when, reached: false };
  if (p.breached) return { label: p.open, value: "Overdue", tone: "late", when, reached: false };
  return { label: p.open, value: `In ${spanLabel(left)}`, tone: left < DAY ? "soon" : "ok", when, reached: false };
}

/** The ticket's time on one line: reported, first reply, fixed, and how much of each has gone. */
export function TicketClock({ ticket, paused, done, canAcknowledge, busy, onAcknowledge }: {
  ticket: Ticket;
  paused: boolean;
  done: boolean;
  canAcknowledge: boolean;
  busy: boolean;
  onAcknowledge: () => void;
}) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const created = at(ticket.createdAt) ?? now;
  const replyBy = at(ticket.slaResponseTarget);
  const replied = at(ticket.firstResponseAt);
  const fixBy = at(ticket.slaResolutionTarget);
  const fixed = done ? at(ticket.resolvedAt) : null;

  const reply = stop({ target: replyBy, finished: replied, now, paused, breached: false, open: "First reply", past: "First reply", isDone: done });
  const fix = stop({ target: fixBy, finished: fixed, now, paused, breached: ticket.slaStatus === "breached", open: "Fix by", past: "Fixed", isDone: done });
  const share = (from: number, to: number | null) => (to && to > from ? Math.min(100, Math.max(0, ((now - from) / (to - from)) * 100)) : 0);
  const replyFill = reply.reached ? 100 : share(created, replyBy);
  const fixFill = fix.reached ? 100 : fix.tone === "late" ? 100 : reply.reached || replyFill >= 100 ? share(replied ?? replyBy ?? created, fixBy) : 0;

  return (
    <section aria-label="Deadlines" className="px-5 sm:px-6 py-5 border-t border-border">
      <div className="flex items-center" aria-hidden>
        <Dot tone="ok" reached />
        <Bar tone={reply.tone} fill={replyFill} />
        <Dot tone={reply.tone} reached={reply.reached} />
        <Bar tone={fix.tone} fill={fixFill} />
        <Dot tone={fix.tone} reached={fix.reached} />
      </div>
      <dl className="mt-2.5 grid grid-cols-[1fr_1.2fr_1fr] gap-x-2">
        <StopText s={{ label: "Reported", value: `${spanLabel(Math.max(0, now - created))} ago`, tone: "ok", when: formatDateTime(ticket.createdAt), reached: true }} />
        <StopText s={reply} className="text-center" />
        <StopText s={fix} className="text-right" />
      </dl>
      {(canAcknowledge || (!done && ticket.slaStatus !== "breached")) && (
        <div className="mt-3 flex items-center justify-center gap-3 empty:hidden">
          {canAcknowledge && (
            <Button size="sm" variant="outline" className="h-8 text-[12.5px]" disabled={busy} onClick={onAcknowledge}>
              <CheckCircle2 className="w-3.5 h-3.5" />I&apos;ve seen this
            </Button>
          )}
          {!done && ticket.slaStatus !== "breached" && <BreachRiskBadge ticket={ticket} className="text-[11px] font-semibold px-2" />}
        </div>
      )}
    </section>
  );
}

function Dot({ tone, reached }: { tone: Tone; reached: boolean }) {
  return <span className={cn("w-3 h-3 shrink-0 rounded-full", reached || tone === "late" ? FILL[tone] : "border-2 border-muted-foreground/40 bg-card")} />;
}

function Bar({ tone, fill }: { tone: Tone; fill: number }) {
  return (
    <span className="h-1.5 flex-1 mx-1 rounded-full bg-muted overflow-hidden">
      <span className={cn("block h-full rounded-full transition-[width] duration-500", FILL[tone])} style={{ width: `${fill}%` }} />
    </span>
  );
}

function StopText({ s, className }: { s: Stop; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[12px] text-muted-foreground">{s.label}</dt>
      <dd className={cn("text-[14px] font-semibold leading-snug tabular-nums", TEXT[s.tone])}>
        {s.value}
        {s.when && <span className="block text-[11.5px] font-normal text-muted-foreground">{s.when}</span>}
      </dd>
    </div>
  );
}
