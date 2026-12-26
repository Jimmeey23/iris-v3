"use client";

import * as React from "react";
import { CheckCircle2, Clock, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getDepartment, type Ticket } from "@/lib/iris/sample-tickets";
import { formatResolutionAnswers, getResolutionQuestions, resolutionAnswersComplete, type StoredResolutionChoice } from "@/lib/iris/resolution-questions";
import { cn } from "@/lib/utils";

const field = "w-full rounded-lg border border-border bg-card px-3 text-[12.5px] focus:outline-none focus:border-primary";
const QUICK = ["Fixed on site", "Part replaced", "Vendor resolved", "Resolved with member", "No fault found", "Duplicate of another ticket"];

/** Close-out: what was done, plus the required questions for this kind of issue. Mount it to open it. */
export function ResolveDialog({ ticket, initialNote, busy, onClose, onResolve }: { ticket: Ticket; initialNote: string; busy: boolean; onClose: () => void; onResolve: (summary: string) => void }) {
  const questions = React.useMemo(
    () =>
      getResolutionQuestions({
        // Picked by the AI when the ticket was enriched; keyword rules if absent or stale.
        ai: ((ticket.collectedInfo as Record<string, unknown> | undefined)?._ai as { resolution?: StoredResolutionChoice } | undefined)?.resolution ?? null,
        category: ticket.category,
        subcategory: ticket.subcategory,
        title: ticket.title,
        departmentCode: getDepartment(ticket)?.code,
      }),
    [ticket],
  );
  const [note, setNote] = React.useState(initialNote);
  const [cause, setCause] = React.useState("");
  const [actions, setActions] = React.useState("");
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  const complete = resolutionAnswersComplete(questions, answers);
  const left = questions.filter((q) => !(answers[q.id] ?? "").trim()).length + (note.trim() ? 0 : 1);

  const submit = () => {
    if (!note.trim() || !complete || busy) return;
    onResolve(
      [
        note.trim(),
        formatResolutionAnswers(questions, answers),
        cause.trim() ? `Root cause: ${cause.trim()}` : "",
        actions.trim() ? `Actions taken: ${actions.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]"><CheckCircle2 className="w-5 h-5 text-emerald-500" />Resolve {ticket.ticketId}</DialogTitle>
          <DialogDescription className="text-[12px]">Say what fixed it and answer the questions marked *.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto min-h-0 pr-1">
          <div>
            <label htmlFor="resolve-note" className="text-[12px] font-semibold mb-1 block">What was done? *</label>
            <textarea id="resolve-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={cn(field, "py-2 resize-y")} />
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {QUICK.map((t) => (
                <button key={t} type="button" onClick={() => setNote((v) => (v.trim() ? v : `${t}. `))} className="h-6 px-2 rounded-full border border-border text-[11px] text-muted-foreground hover:border-primary hover:text-foreground">
                  {t}
                </button>
              ))}
              {ticket.recommendedResolution && (
                <button type="button" onClick={() => setNote(ticket.recommendedResolution ?? "")} className="h-6 px-2 rounded-full border border-border text-[11px] text-muted-foreground hover:border-primary hover:text-foreground">
                  <Sparkles className="w-3 h-3 inline mr-1" />Use AI recommendation
                </button>
              )}
            </div>
          </div>
          {questions.map((q) => (
            <div key={q.id} role="group" aria-label={q.label}>
              <div className="text-[12px] font-semibold mb-1">{q.label} *</div>
              {q.kind === "choice" ? (
                <div className="flex flex-wrap gap-1.5">
                  {q.options!.map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={answers[q.id] === o}
                      onClick={() => setAnswers((a) => ({ ...a, [q.id]: o }))}
                      className={cn("h-8 px-3 rounded-full border text-[12px] transition-colors", answers[q.id] === o ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary")}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              ) : (
                <input aria-label={q.label} value={answers[q.id] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} placeholder={q.placeholder} className={cn(field, "h-9")} />
              )}
            </div>
          ))}
          <details>
            <summary className="cursor-pointer text-[12px] text-muted-foreground hover:text-foreground">Add root cause and steps taken (optional)</summary>
            <div className="space-y-2 mt-2">
              <input aria-label="Root cause" value={cause} onChange={(e) => setCause(e.target.value)} placeholder="What caused it?" className={cn(field, "h-9")} />
              <textarea aria-label="Steps taken" value={actions} onChange={(e) => setActions(e.target.value)} placeholder="Steps taken" rows={2} className={cn(field, "py-2 resize-y")} />
            </div>
          </details>
        </div>
        <DialogFooter className="items-center">
          {left > 0 && <span className="sm:mr-auto text-[12px] text-muted-foreground">{left} left to answer</span>}
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={submit} disabled={busy || left > 0}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            Mark resolved
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Admins add time directly. Everyone else asks through ExtensionRequestDialog. */
export function ExtendDialog({ busy, onClose, onExtend }: { busy: boolean; onClose: () => void; onExtend: (hours: number, reason: string) => void }) {
  const [hours, setHours] = React.useState(4);
  const [reason, setReason] = React.useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]"><Clock className="w-5 h-5 text-sky-500" />Add more time</DialogTitle>
          <DialogDescription className="text-[12px]">Moves the fix-by time. The reason is saved on the ticket.</DialogDescription>
        </DialogHeader>
        <label className="block">
          <span className="text-[12px] font-semibold">Hours to add: {hours}</span>
          <input type="range" min={1} max={48} value={hours} onChange={(e) => setHours(Number(e.target.value))} className="w-full" />
        </label>
        <label className="block">
          <span className="text-[12px] font-semibold">Reason</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. part ordered, waiting for vendor" rows={2} className={cn(field, "py-2 resize-y")} />
        </label>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" disabled={busy} onClick={() => onExtend(hours, reason.trim())}>Add {hours}h</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
