"use client";

import * as React from "react";
import { ChevronDown, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { allFeedback, isToRead, useFeedback } from "@/lib/iris/feedback";
import { issueTypeFor } from "@/lib/iris/issue-types";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { useAppStore } from "@/lib/iris/store";
import { feedbackState, type FeedbackState } from "@/lib/iris/ticket-rules";
import { EMPLOYEE_MAP, STUDIO_MAP } from "@/lib/iris/types";
import { formatRelativeTime } from "@/lib/iris/utils";

type Tab = "to_read" | "all" | "done";
const PAGE = 50;
const STATE: Record<FeedbackState, { label: string; className: string }> = {
  shared: { label: "Shared", className: "bg-primary/10 text-primary" },
  read: { label: "Read", className: "bg-muted text-muted-foreground" },
  done: { label: "Done", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
};

/**
 * Information-only records: trainer assessments from the forms, and hosted class and trainer
 * feedback filed before it became regular tickets. Something to read, not to resolve.
 */
export function FeedbackView() {
  const me = useAppStore((s) => s.currentUser.id);
  const isAdmin = useAppStore((s) => s.currentUser.tier === "admin");
  useAppStore((s) => s.dataVersion); // the list changes in place
  const { receipts, load, loaded, ready, mark } = useFeedback();
  const [chosen, setTab] = React.useState<Tab | null>(null);
  const [search, setSearch] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState(PAGE);
  // Opening one marks it read; it stays in the list you are working through until you leave.
  const [justRead, setJustRead] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    load().catch(() => toast.error("Couldn't load who has read what. The feedback itself is all here."));
  }, [load]);

  const everything = allFeedback().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const stateOf = (t: Ticket) => feedbackState(receipts[t.id] ?? []);
  const lists: Record<Tab, Ticket[]> = {
    to_read: everything.filter((t) => justRead.has(t.id) || isToRead(t, me, receipts)),
    all: everything,
    done: everything.filter((t) => stateOf(t) === "done"),
  };
  const tab = chosen ?? (loaded && !lists.to_read.length ? "all" : "to_read");
  const q = search.trim().toLowerCase();
  const list = q ? lists[tab].filter((t) => [t.title, t.ticketId, t.description, t.affectedClient].some((v) => v?.toLowerCase().includes(q))) : lists[tab];

  const set = async (t: Ticket, state: "read" | "done" | "reopen") => {
    try {
      await mark(t.id, state);
    } catch (e) {
      if (state !== "read") toast.error(e instanceof Error ? e.message : "Couldn't save that");
    }
  };
  const toggle = (t: Ticket) => {
    const opening = openId !== t.id;
    setOpenId(opening ? t.id : null);
    if (opening && ready && !(receipts[t.id] ?? []).some((r) => r.mine)) {
      setJustRead((s) => new Set(s).add(t.id));
      void set(t, "read");
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Feedback</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {isAdmin ? "Trainer assessments from the forms, and older feedback" : "Older hosted class feedback"}. Nothing here needs resolving. New feedback is under Tickets.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg bg-muted/60 p-0.5" role="group" aria-label="Which feedback">
          {([["to_read", "To read"], ["all", "All"], ["done", "Done"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setShown(PAGE); }}
              className={cn("h-7 rounded-md px-3 text-[12px] font-medium transition-colors", tab === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {label}<span className="ml-1.5 text-[10px] tabular-nums text-muted-foreground">{lists[id].length}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[180px] max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search feedback" aria-label="Search feedback" className="h-8 pl-8 text-[12px]" />
        </div>
      </div>

      {list.length === 0 ? (
        <div className="iris-card py-16 text-center text-[13px] text-muted-foreground">
          {q ? "No feedback matches." : tab === "to_read" ? "You've read everything shared with you." : tab === "done" ? "Nothing is marked done yet." : "No feedback yet."}
        </div>
      ) : (
        <ul className="iris-card divide-y divide-border overflow-hidden">
          {list.slice(0, shown).map((t) => {
            const open = openId === t.id;
            const state = stateOf(t);
            const readers = receipts[t.id]?.length ?? 0;
            const unread = loaded && isToRead(t, me, receipts);
            const meta = [issueTypeFor(t.category, t.subcategory)?.label ?? t.subcategory ?? t.category, t.studioCode ? STUDIO_MAP[t.studioCode]?.name.split(",")[0] : null, t.reporterId ? EMPLOYEE_MAP[t.reporterId]?.name : null, formatRelativeTime(t.createdAt)].filter(Boolean).join(" · ");
            return (
              <li key={t.id}>
                <button type="button" aria-expanded={open} onClick={() => toggle(t)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40">
                  <div className="min-w-0 flex-1">
                    <div className={cn("truncate text-[13px]", unread ? "font-semibold" : "font-medium")}>{t.title}</div>
                    <div className="truncate text-[11px] text-muted-foreground">{meta}</div>
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium", STATE[state].className)}>
                    {state === "read" ? `Read by ${readers}` : STATE[state].label}
                  </span>
                  <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                </button>
                {open && (
                  <div className="space-y-3 px-4 pb-4">
                    <p className="max-h-[420px] overflow-y-auto whitespace-pre-line rounded-lg bg-muted/40 px-3.5 py-3 text-[12.5px] leading-relaxed">{t.description || "No text was added."}</p>
                    <div className="flex flex-wrap gap-2">
                      {ready && (state === "done"
                        ? <Button size="sm" variant="outline" className="h-8 text-[12px]" onClick={() => void set(t, "reopen")}>Not done yet</Button>
                        : <Button size="sm" className="h-8 text-[12px]" onClick={() => void set(t, "done")}>Mark done</Button>)}
                      <Button size="sm" variant="outline" className="h-8 text-[12px]" onClick={() => useAppStore.getState().openTicket(t.id)}>Comments and full record</Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > shown && (
        <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</Button>
      )}
    </div>
  );
}
