"use client";

import * as React from "react";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, Clock, Hourglass, Loader2, MessageSquare, Mic, Sparkles, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ticketsApi } from "@/lib/iris/live-data";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { EMPLOYEE_MAP, STATUS_CONFIG } from "@/lib/iris/types";
import { isPastDue, latePlan, updateRule, updateState } from "@/lib/iris/accountability";
import { studioHours } from "@/lib/iris/sla-display";
import { formatDateTime } from "@/lib/iris/utils";
import { PROPOSABLE_STATUS, proposeByRules, type ProposedStatus, type UpdateProposal } from "@/lib/iris/ticket-update";
import { followUpLabel, MAX_FOLLOW_UP_DAYS } from "@/lib/iris/follow-up";
import { EXTERNAL, WAITING_ON, type WaitingOn } from "@/lib/iris/next-step";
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

type Quick = "working" | "waiting";
const CHOICES = [
  { id: "working", label: "Working on it", icon: Wrench },
  { id: "waiting", label: "Waiting on someone", icon: Hourglass },
  { id: "time", label: "Need more time", icon: Clock },
  { id: "done", label: "Done", icon: CheckCircle2 },
] as const;
const PROMPT: Record<Quick, string> = {
  working: "One line: what are you doing next?",
  waiting: "One line: what are you waiting for?",
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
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
  isOwner,
  onResolve,
  onMoreTime,
  inputRef,
}: {
  ticket: Ticket;
  /** Finished, imported and information-only tickets take notes, not status updates. */
  notesOnly: boolean;
  canResolve: boolean;
  /** The lead or a co-owner: the people updates are expected from. */
  isOwner: boolean;
  onResolve: (note: string) => void;
  onMoreTime: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState<null | "read" | "note" | "save">(null);
  const [draft, setDraft] = React.useState<UpdateProposal | null>(null);
  const dictation = useDictation(setText, onError);
  const words = text.trim();
  const [quick, setQuick] = React.useState<Quick | null>(null);
  const [party, setParty] = React.useState<WaitingOn>("vendor");
  const [date, setDate] = React.useState("");
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const plan = latePlan(ticket);
  // The server asks owners of a late ticket for a date as well.
  const late = !notesOnly && isPastDue(ticket, now);
  const mustDate = late && isOwner;
  const update = notesOnly ? null : updateState(ticket, (id) => EMPLOYEE_MAP[id]?.name, studioHours(), now);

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
    await send(draft);
  };

  /** Posts the note, then the status and next step it leads to. */
  const send = async (u: Pick<UpdateProposal, "note" | "status" | "waitingOn" | "who" | "next" | "followUpAt">) => {
    setBusy("save");
    try {
      await ticketsApi.comment(ticket.id, u.note.trim(), true, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the update");
      setBusy(null);
      return;
    }
    try {
      await ticketsApi.update(ticket.id, {
        ...(u.status && { status: u.status }),
        nextStep: { waitingOn: u.waitingOn, who: u.who, next: u.next, followUpAt: u.followUpAt },
        ...(mustDate && { blocking: u.note.trim() }),
      });
      toast.success("Update saved");
    } catch (e) {
      // The note is in; saying "failed" would make people post it twice.
      toast.warning(`Your note was saved, but the status and next step weren't: ${e instanceof Error ? e.message : "please try again"}`);
    }
    setDraft(null);
    setQuick(null);
    setText("");
    setDate("");
    setBusy(null);
  };

  const pick = (q: Quick | "time" | "done") => {
    if (q === "time") return onMoreTime();
    if (q === "done") return onResolve(words);
    setQuick(quick === q ? null : q);
    inputRef.current?.focus();
  };
  const saveQuick = async () => {
    if (!quick || !words || busy || (mustDate && !date)) return;
    dictation.stop();
    const waiting = quick === "waiting";
    // An escalated ticket stays marked escalated until it is finished.
    const status = ticket.status === "escalated" ? null : waiting ? "awaiting_response" : "in_progress";
    await send({
      note: words,
      status: status === ticket.status ? null : status,
      waitingOn: waiting ? party : "owner",
      who: null,
      next: words.length > 160 ? `${words.slice(0, 157)}...` : words,
      followUpAt: date || null,
    });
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
                <span className="text-[11px] font-medium text-muted-foreground">{mustDate ? "Done by (needed, it's late)" : "Check back on"}</span>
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
          <Button size="sm" className="h-8 text-[12px]" onClick={() => void save()} disabled={busy !== null || !draft.note.trim() || (!resolving && (!draft.next.trim() || (mustDate && !draft.followUpAt)))}>
            {busy === "save" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5" />}
            {resolving ? "Continue to close" : "Save update"}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Post an update" className={cn("iris-card p-3", mustDate && !plan && "border-rose-500/50")}>
      {late && (
        <div className="mb-2 rounded-md bg-rose-500/10 px-3 py-2 text-[13px] text-rose-700 dark:text-rose-300 [overflow-wrap:anywhere]">
          {plan ? (
            <><b className="font-semibold">Late, now due {followUpLabel(plan.date)}.</b> {plan.blocking}</>
          ) : isOwner ? (
            <><b className="font-semibold">This is late. What&apos;s holding it up, and when will it be done?</b>{ticket.priority !== "P0" && " A clear answer holds off the next escalation once."}</>
          ) : (
            <><b className="font-semibold">This is late</b> and the owner hasn&apos;t given a new date yet.</>
          )}
        </div>
      )}
      {!notesOnly && (
        <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Where does it stand?">
          {CHOICES.filter((c) => c.id !== "done" || canResolve).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === "working" || id === "waiting" ? quick === id : undefined}
              disabled={busy !== null}
              onClick={() => pick(id)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                quick === id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground hover:border-foreground/30",
              )}
            >
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-start gap-2">
        <textarea
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void (quick ? saveQuick() : read());
            }
          }}
          rows={2}
          aria-label={notesOnly ? "Add a note" : quick ? PROMPT[quick] : "What's the latest?"}
          placeholder={notesOnly ? "Add a note" : quick ? PROMPT[quick] : "What's the latest? e.g. Vendor came, part arrives Friday"}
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
      {quick && (
        <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-3 px-1">
          {quick === "waiting" && (
            <label className="block min-w-0">
              <span className="text-[11.5px] font-medium text-muted-foreground">Waiting on</span>
              <select value={party} onChange={(e) => setParty(e.target.value as WaitingOn)} className={field}>
                {WAITING_ON.filter((w) => EXTERNAL.has(w)).map((w) => <option key={w} value={w}>{WAITING_LABEL[w]}</option>)}
              </select>
            </label>
          )}
          <label className="block min-w-0">
            <span className="text-[11.5px] font-medium text-muted-foreground">{mustDate ? "Done by (needed)" : quick === "waiting" ? "Expected by (optional)" : "Done by (optional)"}</span>
            <input type="date" value={date} required={mustDate} min={istDate(now)} max={istDate(new Date(+now + MAX_FOLLOW_UP_DAYS * 86_400_000))} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
        </div>
      )}
      <div className="flex items-center justify-end gap-2 mt-2 flex-wrap">
        <span className={cn("mr-auto pl-1 text-[11.5px] max-sm:w-full", update?.late && isOwner ? "font-medium text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
          {update
            ? update.late
              ? `Update was due ${formatDateTime(update.dueAt)}. ${capital(updateRule(ticket.priority))} for ${ticket.priority}.`
              : `Next update due ${formatDateTime(update.dueAt)}`
            : "Staff only. Members never see this."}
        </span>
        {!notesOnly && !quick && (
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => void postNote()} disabled={!words || busy !== null}>
            {busy === "note" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            Just add a note
          </Button>
        )}
        {quick ? (
          <Button size="sm" className="h-8 text-[12px]" onClick={() => void saveQuick()} disabled={!words || busy !== null || (mustDate && !date)}>
            {busy === "save" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save update
          </Button>
        ) : (
        <Button size="sm" className="h-8 text-[12px]" onClick={() => void read()} disabled={!words || busy !== null}>
          {busy === "read" || (notesOnly && busy === "note") ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : notesOnly ? <MessageSquare className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
          {busy === "read" ? "Reading…" : notesOnly ? "Add note" : "Update ticket"}
        </Button>
        )}
      </div>
    </section>
  );
}
