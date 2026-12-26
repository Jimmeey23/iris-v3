"use client";

import * as React from "react";
import { ArrowUpRight, CopyCheck, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ALL_TICKETS, getAssignee, type Ticket } from "@/lib/iris/sample-tickets";
import { ticketsApi } from "@/lib/iris/live-data";
import { uploadAttachments } from "@/lib/iris/attachments";
import { findDuplicates, type DuplicateMatch, type NewReport } from "@/lib/iris/duplicates";
import { nextStepFor } from "@/lib/iris/next-step";
import { useAppStore } from "@/lib/iris/store";
import { StatusBadge } from "./badges";

/** Open tickets that look like this report. Recomputed when the report or the ticket list changes. */
export function useDuplicates(report: NewReport | null): DuplicateMatch[] {
  const dataVersion = useAppStore((s) => s.dataVersion);
  const key = report ? JSON.stringify(report) : "";
  return React.useMemo(() => (key ? findDuplicates(JSON.parse(key) as NewReport, ALL_TICKETS) : []), [key, dataVersion]);
}

/** Adds this person's report to a ticket that is already open, with their files. Returns false if the note didn't save. */
export async function joinTicket(ticket: Ticket, note: string, files: File[]): Promise<boolean> {
  try {
    await ticketsApi.comment(ticket.id, `Also reported by ${useAppStore.getState().currentUser.name || "a colleague"}:\n${note.trim().slice(0, 4000)}`);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Couldn't add your note. Try again.");
    return false;
  }
  toast.success(`Added to ${ticket.ticketId}`);
  if (files.length) {
    const up = await uploadAttachments(ticket.id, files);
    if (up.links.length) {
      ticket.attachments = [...(ticket.attachments ?? []), ...up.links];
      useAppStore.getState().bumpData();
    }
    up.failed.forEach((m) => toast.error(`Your note was added, but a file wasn't. ${m}`, { duration: 10_000 }));
  }
  return true;
}

/**
 * "Already reported?" Shown before a ticket is filed. Adding a note to the open ticket is
 * one tap; filing a separate one is always still possible.
 */
export function DuplicatePrompt({ matches, onJoin, onDismiss }: { matches: DuplicateMatch[]; onJoin: (t: Ticket) => Promise<unknown>; onDismiss: () => void }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  if (!matches.length) return null;
  return (
    <section className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3.5" aria-label="Possible duplicates">
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <CopyCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        Is this already reported?
        <button type="button" onClick={onDismiss} className="ml-auto text-[12px] font-medium text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">
          No, it&apos;s different
        </button>
      </div>
      <ul className="mt-2.5 space-y-2">
        {matches.map(({ ticket: t, why }) => (
          <li key={t.id} className="rounded-lg border border-border bg-background p-3">
            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground">
              <span className="font-mono">{t.ticketId}</span>
              <StatusBadge status={t.status} />
              <span>{why}</span>
            </div>
            <div className="text-[13px] font-medium leading-snug mt-1">{t.title}</div>
            <div className="text-[12px] text-muted-foreground mt-0.5">{nextStepFor(t, getAssignee(t)?.name ?? null).waiting}</div>
            <div className="flex gap-2 mt-2.5">
              <Button
                size="sm" className="h-8 text-[12px]" disabled={busy !== null}
                onClick={async () => { setBusy(t.id); try { await onJoin(t); } finally { setBusy(null); } }}
              >
                {busy === t.id ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Plus className="w-3.5 h-3.5 mr-1" />}Add my note to this
              </Button>
              <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => useAppStore.getState().openTicket(t.id)}>
                Open<ArrowUpRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
