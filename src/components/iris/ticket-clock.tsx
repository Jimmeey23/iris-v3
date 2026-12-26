"use client";

import * as React from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { safety } from "@/lib/iris/accountability";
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
export function TicketClock({ ticket, paused, done, canAcknowledge, busy, onAcknowledge, onMadeSafe }: {
  ticket: Ticket;
  paused: boolean;
  done: boolean;
  canAcknowledge: boolean;
  busy: boolean;
  onAcknowledge: () => void;
  /** Given when this person can mark a critical ticket safe; resolves true once saved. */
  onMadeSafe?: (note: string) => Promise<boolean>;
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
      <MadeSafe ticket={ticket} now={now} done={done} busy={busy} onMadeSafe={onMadeSafe} />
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

/** Critical tickets have two jobs: make it safe within hours, then fix it properly. */
function MadeSafe({ ticket, now, done, busy, onMadeSafe }: { ticket: Ticket; now: number; done: boolean; busy: boolean; onMadeSafe?: (note: string) => Promise<boolean> }) {
  const [note, setNote] = React.useState<string | null>(null);
  const s = safety(ticket);
  if (!s || (done && !s.done)) return null;
  if (s.done) {
    return (
      <p className="mt-4 flex items-start gap-2 rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[13px] text-emerald-800 dark:text-emerald-300 [overflow-wrap:anywhere]">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
        <span><b className="font-semibold">Made safe {formatDateTime(s.done.at)}.</b> {s.done.note}</span>
      </p>
    );
  }
  const left = +s.dueAt - now;
  return (
    <div className="mt-4 rounded-lg bg-rose-500/10 px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-x-3 gap-y-2 flex-wrap text-[13px] text-rose-700 dark:text-rose-300">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span className="flex-1 basis-52"><b className="font-semibold">{left < 0 ? `Not made safe, ${spanLabel(-left)} late.` : `Make it safe within ${spanLabel(left)}.`}</b> The full fix can follow.</span>
        {onMadeSafe && note === null && <Button size="sm" className="h-8 text-[12.5px]" disabled={busy} onClick={() => setNote("")}>It&apos;s safe now</Button>}
      </div>
      {onMadeSafe && note !== null && (
        <form className="flex gap-2 flex-wrap" onSubmit={(e) => { e.preventDefault(); if (note.trim().length >= 5) void onMadeSafe(note.trim()).then((ok) => ok && setNote(null)); }}>
          <input autoFocus aria-label="What was done to make it safe" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="What was done? e.g. Bike taken off the floor" className="h-9 min-w-0 flex-1 basis-52 rounded-md border border-border bg-card px-3 text-[13px] focus:outline-none focus:border-primary" />
          <Button type="submit" size="sm" className="h-9 text-[12.5px]" disabled={busy || note.trim().length < 5}>Save</Button>
          <Button type="button" size="sm" variant="ghost" className="h-9 text-[12.5px]" onClick={() => setNote(null)}>Cancel</Button>
        </form>
      )}
    </div>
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
