"use client";

import * as React from "react";
import { toast } from "sonner";
import { CalendarClock, Loader2, MessageSquare, Mic, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ticketsApi } from "@/lib/iris/live-data";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { STATUS_CONFIG } from "@/lib/iris/types";
import { PROPOSABLE_STATUS, proposeByRules, type ProposedStatus, type UpdateProposal } from "@/lib/iris/ticket-update";
import { MAX_FOLLOW_UP_DAYS } from "@/lib/iris/follow-up";
import { WAITING_ON, type WaitingOn } from "@/lib/iris/next-step";
import { istDate } from "@/lib/iris/when";
import { useDictation } from "@/components/iris/use-dictation";
import { cn } from "@/lib/utils";

const WAITING_LABEL: Record<WaitingOn, string> = {
  owner: "The owner",
  vendor: "A vendor",
  member: "The member",
  approval: "An approval",
  team: "Another team",
  nobody: "Nobody",
};

const onError = (msg: string) => toast.error(msg);
const field = "h-8 w-full rounded-md border border-border bg-card px-2 text-[12px] focus:outline-none focus:border-primary";

/**
 * "Vendor came, part arrives Friday": say what happened, check the status, next step and
 * follow-up date IRIS worked out, and save them together. Nothing changes before Save,
 * and "resolved" always continues to the close-out questions.
 */
export function TicketUpdateBox({
  ticket,
  notesOnly,
  canResolve,
  onResolve,
  inputRef,
}: {
  ticket: Ticket;
  /** Finished, imported and information-only tickets take notes, not status updates. */
  notesOnly: boolean;
  canResolve: boolean;
  onResolve: (note: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState<null | "read" | "note" | "save">(null);
  const [draft, setDraft] = React.useState<UpdateProposal | null>(null);
  const dictation = useDictation(setText, onError);
  const words = text.trim();

  const postNote = async () => {
    if (!words || busy) return;
    dictation.stop();
    setBusy("note");
    try {
      await ticketsApi.comment(ticket.id, words);
      setText("");
      toast.success("Note added");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add the note");
    } finally {
      setBusy(null);
    }
  };

  const read = async () => {
    if (!words || busy) return;
    if (notesOnly) return postNote();
    dictation.stop();
    setBusy("read");
    let p: UpdateProposal;
    try {
      p = (await api<{ proposal: UpdateProposal }>(`/api/tickets/${encodeURIComponent(ticket.id)}/assist`, { method: "POST", json: { text: words }, signal: AbortSignal.timeout(20000) })).proposal;
    } catch {
      p = proposeByRules(words, ticket.status);
    }
    // Only the owner side can close: from anyone else "it's fixed" is a prompt for the owner.
    if (p.status === "resolved" && !canResolve) p = { ...p, status: null, waitingOn: "owner", next: "Confirm the fix and close it." };
    setDraft(p);
    setBusy(null);
  };

  const save = async () => {
    if (!draft || busy) return;
    if (draft.status === "resolved") {
      onResolve(draft.note);
      return;
    }
    setBusy("save");
    try {
      await ticketsApi.comment(ticket.id, draft.note.trim(), true, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the update");
      setBusy(null);
      return;
    }
    try {
      await ticketsApi.update(ticket.id, {
        ...(draft.status && { status: draft.status }),
        nextStep: { waitingOn: draft.waitingOn, who: draft.who, next: draft.next, followUpAt: draft.followUpAt },
      });
      toast.success("Update saved");
    } catch (e) {
      // The note is in; saying "failed" would make people post it twice.
      toast.warning(`Your note was saved, but the status and next step weren't: ${e instanceof Error ? e.message : "please try again"}`);
    }
    setDraft(null);
    setText("");
    setBusy(null);
  };

  const set = (patch: Partial<UpdateProposal>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  if (draft) {
    const resolving = draft.status === "resolved";
    const statuses = PROPOSABLE_STATUS.filter((s) => s !== ticket.status && (s !== "resolved" || canResolve));
    return (
      <section aria-label="Check the update" className="iris-card p-4 border-primary/40 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          <h2 className="text-[13px] font-semibold">Check and save</h2>
          <button type="button" aria-label="Back to editing" className="ml-auto text-muted-foreground hover:text-foreground" onClick={() => setDraft(null)} disabled={busy !== null}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <label className="block">
          <span className="text-[11px] font-medium text-muted-foreground">Note</span>
          <textarea value={draft.note} onChange={(e) => set({ note: e.target.value })} rows={2} className={cn(field, "h-auto py-1.5 resize-y")} />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block min-w-0">
            <span className="text-[11px] font-medium text-muted-foreground">Status</span>
            <select value={draft.status ?? ""} onChange={(e) => set({ status: (e.target.value || null) as ProposedStatus | null })} className={field}>
              <option value="">Keep {STATUS_CONFIG[ticket.status]?.label ?? ticket.status}</option>
              {statuses.map((s) => <option key={s} value={s}>{STATUS_CONFIG[s].label}</option>)}
            </select>
          </label>
          {!resolving && (
            <>
              <label className="block min-w-0">
                <span className="text-[11px] font-medium text-muted-foreground">Waiting on</span>
                <select value={draft.waitingOn} onChange={(e) => set({ waitingOn: e.target.value as WaitingOn, who: null })} className={field}>
                  {WAITING_ON.map((w) => <option key={w} value={w}>{w === draft.waitingOn && draft.who ? draft.who : WAITING_LABEL[w]}</option>)}
                </select>
              </label>
              <label className="block min-w-0">
                <span className="text-[11px] font-medium text-muted-foreground">Check back on</span>
                <input
                  type="date"
                  value={draft.followUpAt ?? ""}
                  min={istDate(new Date())}
                  max={istDate(new Date(Date.now() + MAX_FOLLOW_UP_DAYS * 86_400_000))}
                  onChange={(e) => set({ followUpAt: e.target.value || null })}
                  className={field}
                />
              </label>
            </>
          )}
        </div>
        {!resolving && (
          <label className="block">
            <span className="text-[11px] font-medium text-muted-foreground">Next step</span>
            <input value={draft.next} maxLength={160} onChange={(e) => set({ next: e.target.value })} className={field} />
          </label>
        )}
        <div className="flex items-center justify-end gap-2 flex-wrap">
          {resolving && <span className="mr-auto text-[11.5px] text-muted-foreground">A few close-out questions come next.</span>}
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => setDraft(null)} disabled={busy !== null}>Back</Button>
          <Button size="sm" className="h-8 text-[12px]" onClick={() => void save()} disabled={busy !== null || !draft.note.trim() || (!resolving && !draft.next.trim())}>
            {busy === "save" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5" />}
            {resolving ? "Continue to close" : "Save update"}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Post an update" className="iris-card p-3">
      <div className="flex items-start gap-2">
        <textarea
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void read();
            }
          }}
          rows={2}
          aria-label={notesOnly ? "Add a note" : "What's the latest?"}
          placeholder={notesOnly ? "Add a note" : "What's the latest? e.g. Vendor came, part arrives Friday"}
          className="flex-1 min-w-0 resize-none bg-transparent px-1 py-1 text-[13px] outline-none placeholder:text-muted-foreground"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn("h-8 w-8 shrink-0", dictation.listening && "bg-red-500/15 text-red-600 animate-pulse")}
          aria-label={dictation.listening ? "Stop voice typing" : "Speak your update"}
          aria-pressed={dictation.listening}
          onClick={() => (dictation.listening ? dictation.stop() : dictation.start(text))}
        >
          <Mic className="w-4 h-4" />
        </Button>
      </div>
      <div className="flex items-center justify-end gap-2 mt-1 flex-wrap">
        <span className="mr-auto pl-1 text-[11px] text-muted-foreground max-sm:w-full">Staff only. Members never see this.</span>
        {!notesOnly && (
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => void postNote()} disabled={!words || busy !== null}>
            {busy === "note" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            Just add a note
          </Button>
        )}
        <Button size="sm" className="h-8 text-[12px]" onClick={() => void read()} disabled={!words || busy !== null}>
          {busy === "read" || (notesOnly && busy === "note") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : notesOnly ? <MessageSquare className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
          {busy === "read" ? "Reading…" : notesOnly ? "Add note" : "Update ticket"}
        </Button>
      </div>
    </section>
  );
}
