"use client";

import * as React from "react";
import { Link2, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Linked = {
  id: string;
  ticketId: string;
  title: string;
  status: string;
  priority: string;
  category: string | null;
  subcategory: string | null;
  assignee: string | null;
  createdAt: string;
  direction: "outgoing" | "incoming" | "both";
  autoReason: string | null;
};

const STATUS_CLS: Record<string, string> = {
  open: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  in_progress: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  awaiting_response: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  escalated: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  resolved: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  closed: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
};

/**
 * Linked tickets for the ticket workspace: both the tickets this one links to and the
 * ones that link back to it, with title, status, priority and owner. Refetches when
 * the ticket's own link list changes.
 */
export function LinkedTicketsCard({
  ticketId,
  relatedKey,
  readOnly,
  onOpen,
  onLink,
  onUnlink,
}: {
  ticketId: string;
  /** Changes whenever the ticket's related_ticket_ids change, to trigger a refetch. */
  relatedKey: string;
  readOnly: boolean;
  onOpen: (t: { id: string; ticketId: string }) => void;
  onLink: () => void;
  onUnlink: (ticketNumber: string) => void;
}) {
  const [linked, setLinked] = React.useState<Linked[] | null>(null);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    setError(false);
    fetch(`/api/tickets/${encodeURIComponent(ticketId)}/linked`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: { linked: Linked[] }) => live && setLinked(d.linked))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [ticketId, relatedKey]);

  return (
    <div className="iris-card p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3">
        <Link2 className="w-4 h-4 text-muted-foreground" />
        <div className="text-[13px] font-semibold">Linked tickets</div>
        {linked && <span className="text-[10px] text-muted-foreground">({linked.length})</span>}
        {!readOnly && (
          <button
            type="button"
            onClick={onLink}
            className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            <Plus className="w-3 h-3" /> Link ticket
          </button>
        )}
      </div>
      {error ? (
        <div className="text-[11px] text-muted-foreground italic">Couldn&apos;t load linked tickets.</div>
      ) : linked === null ? (
        <div className="text-[11px] text-muted-foreground italic">Loading…</div>
      ) : linked.length === 0 ? (
        <div className="text-[11px] text-muted-foreground italic">No linked tickets.</div>
      ) : (
        <ul className="space-y-1.5">
          {linked.map((t) => (
            <li key={t.id} className="group flex items-start gap-2 rounded-md border border-border bg-muted/20 p-2">
              <button type="button" onClick={() => onOpen(t)} className="min-w-0 flex-1 text-left">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-[11px] font-semibold group-hover:text-primary">{t.ticketId}</span>
                  <span className="text-[10px] font-semibold px-1.5 py-px rounded bg-muted text-muted-foreground">{t.priority}</span>
                  <span className={cn("text-[10px] font-semibold px-1.5 py-px rounded capitalize", STATUS_CLS[t.status] ?? STATUS_CLS.closed)}>
                    {t.status.replace(/_/g, " ")}
                  </span>
                  {t.direction === "incoming" && <span className="text-[10px] text-muted-foreground">links to this ticket</span>}
                  {t.autoReason && (
                    <span className="text-[10px] px-1.5 py-px rounded bg-sky-500/10 text-sky-700 dark:text-sky-300" title="Linked automatically by IRIS">
                      Auto: {t.autoReason}
                    </span>
                  )}
                </div>
                <div className="text-[12px] leading-snug truncate mt-0.5">{t.title}</div>
                <div className="text-[10px] text-muted-foreground truncate">
                  {[t.subcategory ?? t.category, t.assignee, new Date(t.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </button>
              {!readOnly && t.direction !== "incoming" && (
                <button
                  type="button"
                  aria-label={`Unlink ${t.ticketId}`}
                  className="shrink-0 text-muted-foreground hover:text-rose-600 p-0.5"
                  onClick={() => onUnlink(t.ticketId)}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
