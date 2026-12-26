"use client";

import * as React from "react";
import { toast } from "sonner";
import { Loader2, Sparkles, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, cryptoIdempotencyKey, ticketsApi } from "@/lib/iris/live-data";
import { rootCauseDraft, ROOT_CAUSE_TAG, type IssuePattern } from "@/lib/iris/patterns";
import { useAppStore } from "@/lib/iris/store";

const field = "w-full rounded-lg border border-border bg-card px-3 text-[12.5px] focus:outline-none focus:border-primary";

/** One ticket to stop a repeating issue, linked to every report of it. Mount it to open it. */
export function RootCauseDialog({ pattern, studioName, onClose }: { pattern: IssuePattern; studioName: (code: string) => string; onClose: () => void }) {
  const [draft, setDraft] = React.useState(() => rootCauseDraft(pattern, studioName));
  const [suggestion, setSuggestion] = React.useState<"loading" | { cause: string; steps: string[] } | null>("loading");
  const [busy, setBusy] = React.useState(false);
  // A retry after a dropped connection must return the same ticket, not file a second one.
  const key = React.useRef<string | null>(null);

  React.useEffect(() => {
    let live = true;
    api<{ suggestion: { cause: string; steps: string[] } | null }>("/api/ai/root-cause", { method: "POST", json: { ticketIds: pattern.tickets.slice(0, 12).map((t) => t.id) }, signal: AbortSignal.timeout(25000) })
      .then((r) => live && setSuggestion(r.suggestion))
      .catch(() => live && setSuggestion(null));
    return () => { live = false; };
  }, [pattern]);

  const create = async () => {
    if (busy || !draft.title.trim()) return;
    setBusy(true);
    key.current ??= cryptoIdempotencyKey();
    const latest = pattern.tickets[0];
    const ai = suggestion && suggestion !== "loading" ? suggestion : null;
    try {
      const ticket = await ticketsApi.create({
        title: draft.title.trim(),
        description: draft.description.trim(),
        category: latest.category,
        subcategory: latest.subcategory,
        priority: pattern.tickets.some((t) => t.priority === "P0" || t.priority === "P1") ? "P1" : "P2",
        studioCode: pattern.studioCode,
        departmentCode: latest.departmentCode,
        tags: [ROOT_CAUSE_TAG],
        ...(ai && { recommendedResolution: [`Likely cause (AI, please check): ${ai.cause}`, ...ai.steps.map((s) => `- ${s}`)].join("\n") }),
        collectedInfo: { patternKey: pattern.key },
        source: "manual",
        idempotencyKey: key.current,
      });
      try {
        await ticketsApi.update(ticket.id, { relatedTicketIds: pattern.tickets.slice(0, 20).map((t) => t.ticketId) });
      } catch {
        toast.warning("Ticket created, but the earlier reports weren't linked. They're listed in its description.");
      }
      toast.success(`${ticket.ticketId} created`);
      onClose();
      useAppStore.getState().openTicket(ticket.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the ticket");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]"><Wrench className="w-5 h-5 text-amber-500" />Fix the root cause</DialogTitle>
          <DialogDescription className="text-[12px]">{pattern.headline}. This files one ticket linked to all of them.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 overflow-y-auto min-h-0 pr-1">
          <label className="block">
            <span className="text-[12px] font-semibold">Title</span>
            <input value={draft.title} maxLength={200} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className={`${field} h-9`} />
          </label>
          <label className="block">
            <span className="text-[12px] font-semibold">Details</span>
            <textarea value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} rows={7} className={`${field} py-2 resize-y`} />
          </label>
          {suggestion === "loading" && <p className="flex items-center gap-2 text-[12px] text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin" />Looking for a shared cause…</p>}
          {suggestion && suggestion !== "loading" && (
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-[12.5px]">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold mb-1"><Sparkles className="w-3.5 h-3.5 text-primary" />Likely cause (AI, please check)</p>
              <p>{suggestion.cause}</p>
              {suggestion.steps.length > 0 && <ul className="mt-2 list-disc pl-4 space-y-0.5">{suggestion.steps.map((s) => <li key={s}>{s}</li>)}</ul>}
              <p className="mt-2 text-[11.5px] text-muted-foreground">Added to the ticket under How to fix it.</p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={() => void create()} disabled={busy || !draft.title.trim()}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Create ticket</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
