"use client";

import * as React from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { AdminEditableEntry } from "@/components/iris/ticket-entry-admin";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { buildTimeline } from "@/lib/iris/timeline";
import { formatDateTime, formatRelativeTime, getAvatarColor, getInitials } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "Everything" },
  { id: "note", label: "Notes" },
  { id: "event", label: "Changes" },
] as const;

/** Everything that happened, newest first: what people wrote and what changed. */
export function TicketTimeline({ ticket, isAdmin }: { ticket: Ticket; isAdmin: boolean }) {
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]["id"]>("all");
  const all = buildTimeline(ticket);
  const rows = filter === "all" ? all : all.filter((r) => r.kind === filter);
  return (
    <div className="iris-card p-4">
      <div className="flex gap-1 mb-4" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn("h-7 px-3 rounded-full text-[11.5px] transition-colors", filter === f.id ? "bg-muted font-semibold" : "text-muted-foreground hover:text-foreground")}
          >
            {f.label}
          </button>
        ))}
      </div>
      {rows.length === 0 && <p className="py-6 text-center text-[12px] text-muted-foreground">Nothing here yet.</p>}
      <ol className="space-y-4">
        {rows.map((r) =>
          r.kind === "note" ? (
            <li key={r.key} className="flex gap-3">
              <Avatar className="w-7 h-7 shrink-0">
                <AvatarFallback className={cn("text-white text-[10px] font-semibold", getAvatarColor(r.author))}>{getInitials(r.author)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 flex-wrap mb-0.5">
                  <span className="text-[12px] font-semibold">{r.author}</span>
                  {r.label && <span className="text-[11px] text-muted-foreground">{r.label}</span>}
                  {!r.internal && <span className="text-[11px] text-sky-600 dark:text-sky-400">Client-visible</span>}
                  <time className="ml-auto text-[11px] text-muted-foreground" title={formatDateTime(r.at)}>{formatRelativeTime(r.at)}</time>
                </div>
                <AdminEditableEntry ticketId={ticket.id} commentId={r.id} text={r.text} prefix={r.prefix} isAdmin={isAdmin}>
                  <div className="text-[12.5px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{r.text}</div>
                </AdminEditableEntry>
              </div>
            </li>
          ) : (
            <li key={r.key} className="flex gap-3 text-[11.5px] text-muted-foreground">
              <span className="w-7 shrink-0 flex justify-center pt-1.5" aria-hidden>
                <span className={cn("w-1.5 h-1.5 rounded-full", r.type === "escalated" ? "bg-rose-500" : r.type === "resolved" || r.type === "closed" ? "bg-emerald-500" : "bg-muted-foreground/50")} />
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {r.text}
                {r.actor ? ` · ${r.actor}` : ""}
              </span>
              <time className="shrink-0" title={formatDateTime(r.at)}>{formatRelativeTime(r.at)}</time>
            </li>
          ),
        )}
      </ol>
    </div>
  );
}
