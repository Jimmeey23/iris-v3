"use client";

import * as React from "react";
import {
  ArrowUpCircle, CheckCircle2, CircleDot, Clock, Link2, MessageSquareText, Paperclip, Pencil, PlusCircle, RefreshCw, RotateCcw, UserRound,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { AdminEditableEntry } from "@/components/iris/ticket-entry-admin";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { STATUS_CONFIG, type TicketStatus } from "@/lib/iris/types";
import { buildTimeline, type TimelineEntry } from "@/lib/iris/timeline";
import { formatDateTime, getAvatarColor, getInitials } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "Everything" },
  { id: "note", label: "Notes" },
  { id: "event", label: "Changes" },
] as const;

type Look = { icon: React.ComponentType<{ className?: string }>; tone: string };
const LOOKS: Array<[RegExp, Look]> = [
  [/escalat|breach/, { icon: ArrowUpCircle, tone: "bg-rose-500/12 text-rose-600 dark:text-rose-400" }],
  [/resolved|closed/, { icon: CheckCircle2, tone: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" }],
  [/reopen/, { icon: RotateCcw, tone: "bg-amber-500/12 text-amber-600 dark:text-amber-400" }],
  [/sla|extension|paused|nudge|remind/, { icon: Clock, tone: "bg-amber-500/12 text-amber-600 dark:text-amber-400" }],
  [/assign|owner|acknowledg/, { icon: UserRound, tone: "bg-sky-500/12 text-sky-600 dark:text-sky-400" }],
  [/status/, { icon: RefreshCw, tone: "bg-violet-500/12 text-violet-600 dark:text-violet-400" }],
  [/created|received/, { icon: PlusCircle, tone: "bg-primary/12 text-primary" }],
  [/link/, { icon: Link2, tone: "bg-muted text-muted-foreground" }],
  [/attach/, { icon: Paperclip, tone: "bg-muted text-muted-foreground" }],
  [/edit|update|delet/, { icon: Pencil, tone: "bg-muted text-muted-foreground" }],
];
const lookOf = (type: string): Look => LOOKS.find(([re]) => re.test(type))?.[1] ?? { icon: CircleDot, tone: "bg-muted text-muted-foreground" };

/** "open to in_progress" as the labels people see elsewhere. */
const readable = (text: string) => text.replace(/\b(in_progress|awaiting_response)\b/g, (s) => STATUS_CONFIG[s as TicketStatus].label);

const IST = "Asia/Kolkata";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: IST });
function dayLabel(at: string) {
  const d = new Date(at);
  if (dayKey(d) === dayKey(new Date())) return "Today";
  if (dayKey(d) === dayKey(new Date(Date.now() - 86_400_000))) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: IST });
}
const timeOf = (at: string) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST });

/** Everything that happened, newest first and split by day: notes as cards, changes as single lines. */
export function TicketTimeline({ ticket, isAdmin }: { ticket: Ticket; isAdmin: boolean }) {
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]["id"]>("all");
  const all = buildTimeline(ticket);
  const rows = filter === "all" ? all : all.filter((r) => r.kind === filter);
  const latestNote = all.find((r) => r.kind === "note")?.key;
  const days: Array<{ label: string; rows: TimelineEntry[] }> = [];
  for (const r of rows) {
    const label = dayLabel(r.at);
    if (days.at(-1)?.label !== label) days.push({ label, rows: [] });
    days.at(-1)!.rows.push(r);
  }
  const count = (id: string) => (id === "all" ? all.length : all.filter((r) => r.kind === id).length);

  return (
    <section aria-label="Updates" className="iris-card overflow-hidden">
      <div className="flex items-center gap-1 px-4 py-3 border-b border-border" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn("h-8 px-3 rounded-full text-[12px] transition-colors", filter === f.id ? "bg-primary/12 text-primary font-semibold" : "text-muted-foreground hover:text-foreground")}
          >
            {f.label} <span className="tabular-nums opacity-70">{count(f.id)}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 && (
        <div className="py-10 text-center text-[13px] text-muted-foreground">
          <MessageSquareText className="w-5 h-5 mx-auto mb-2 opacity-60" />
          {filter === "event" ? "No changes yet." : "No notes yet. Post the first one above."}
        </div>
      )}
      <div className="px-5 py-4 space-y-5">
        {days.map((d, i) => (
          <div key={`${d.label}${i}`}>
            <h3 className="mb-3 text-[12.5px] font-semibold">{d.label}</h3>
            <ol>
              {d.rows.map((r) => (
                <li key={r.key} className="relative flex gap-3 pb-4 last:pb-0 [&:not(:last-child)>.rail]:block">
                  <span className="rail hidden absolute left-4 top-9 bottom-1 w-px bg-border" aria-hidden />
                  {r.kind === "note" ? <Note r={r} ticketId={ticket.id} isAdmin={isAdmin} latest={r.key === latestNote} /> : <Change r={r} />}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

function Note({ r, ticketId, isAdmin, latest }: { r: Extract<TimelineEntry, { kind: "note" }>; ticketId: string; isAdmin: boolean; latest: boolean }) {
  return (
    <>
      <Avatar className="w-8 h-8 shrink-0">
        <AvatarFallback className={cn("text-white text-[11px] font-semibold", getAvatarColor(r.author))}>{getInitials(r.author)}</AvatarFallback>
      </Avatar>
      <div className={cn("min-w-0 flex-1 rounded-xl border px-3.5 py-2.5", latest ? "border-primary/40 bg-primary/[0.06]" : "border-border bg-muted/30")}>
        <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap mb-1">
          <span className="text-[13px] font-semibold">{r.author}</span>
          {latest && <Tag className="bg-primary/15 text-primary">Latest note</Tag>}
          {r.label && <Tag className="bg-muted text-muted-foreground">{r.label}</Tag>}
          {!r.internal && <Tag className="bg-sky-500/12 text-sky-700 dark:text-sky-300">Client-visible</Tag>}
          <time className="ml-auto text-[11.5px] text-muted-foreground tabular-nums" title={formatDateTime(r.at)}>{timeOf(r.at)}</time>
        </div>
        <AdminEditableEntry ticketId={ticketId} commentId={r.id} text={r.text} prefix={r.prefix} isAdmin={isAdmin}>
          <div className="text-[13px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{r.text}</div>
        </AdminEditableEntry>
      </div>
    </>
  );
}

function Change({ r }: { r: Extract<TimelineEntry, { kind: "event" }> }) {
  const { icon: Icon, tone } = lookOf(r.type);
  return (
    <>
      <span className={cn("w-8 h-8 shrink-0 rounded-full flex items-center justify-center", tone)} aria-hidden><Icon className="w-4 h-4" /></span>
      <div className="min-w-0 flex-1 flex items-start gap-3 pt-1.5">
        <p className="min-w-0 flex-1 text-[12.5px] leading-snug [overflow-wrap:anywhere]">
          {readable(r.text)}
          {r.actor && <span className="text-muted-foreground"> by {r.actor}</span>}
        </p>
        <time className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums" title={formatDateTime(r.at)}>{timeOf(r.at)}</time>
      </div>
    </>
  );
}

function Tag({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", className)}>{children}</span>;
}
