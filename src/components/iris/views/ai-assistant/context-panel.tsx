"use client";

import * as React from "react";
import { TrainerAvatar } from "@/components/iris/trainer-photo";
import type { ConversationState } from "@/lib/iris/conversation-engine";
import { cn } from "@/lib/utils";
import {
  Search,
  Ticket as TicketIcon,
  ChevronRight,
  CreditCard,
  Calendar,
  Users,
  History as HistoryIcon,
} from "lucide-react";
import { useAppStore, type IntakeState } from "@/lib/iris/store";
import { ShuffleButton, StarterButton, chatContext } from "@/components/iris/chat-starters";
import type { Starter } from "@/lib/iris/chat-starters";
import { DEPT_MAP, STUDIO_MAP } from "@/lib/iris/types";
import { detectLiveContext } from "@/lib/iris/chat-welcome";

// === CONTEXT BAR - highlights identified fields during conversation ===

const CONTEXT_SLOTS: Array<{ key: string; label: string }> = [
  { key: "category", label: "Category" },
  { key: "subcategory", label: "Sub-category" },
  { key: "department", label: "Department" },
  { key: "studio", label: "Studio" },
  { key: "location", label: "Location" },
  { key: "date", label: "Date" },
  { key: "time", label: "Time" },
  { key: "affectedClient", label: "Member" },
  { key: "contact", label: "Contact" },
  { key: "membership", label: "Membership" },
  { key: "amount", label: "Amount" },
  { key: "trainer", label: "Trainer" },
  { key: "class", label: "Class" },
  { key: "equipment", label: "Equipment" },
  { key: "priority", label: "Priority" },
  { key: "injury", label: "Injury" },
  { key: "mood", label: "Mood" },
  { key: "clientAsk", label: "Client ask" },
  { key: "impact", label: "Impact" },
  { key: "actionsTaken", label: "Action taken" },
  { key: "recurrence", label: "Pattern" },
];

/** What IRIS has recognised so far, live while typing. Takes no space until there is something. */
export function ContextBar({ state, draft, intake }: { state: ConversationState; draft: string; intake?: IntakeState }) {
  const info = state.collectedInfo;
  const str = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : String(v));
  const known: Record<string, string | undefined> = intake
    ? {
        category: str(intake.category),
        subcategory: str(intake.subcategory),
        department: intake.department ? DEPT_MAP[intake.department]?.name ?? intake.department : undefined,
        studio: intake.studioCode ? STUDIO_MAP[intake.studioCode]?.name.split(",")[0] : undefined,
        date: str(intake.when),
        affectedClient: intake.member?.name ?? str(intake.clientNameHint),
        membership: intake.memberSnapshot?.memberships[0]?.name ?? (intake.memberSnapshot ? "None active" : undefined),
        trainer: intake.trainer?.name ?? str(intake.trainerNameHint),
        class: intake.session?.name ?? str(intake.classFormat),
        priority: intake.priority,
        mood: str(intake.details?.sentiment),
        location: str(intake.area),
        equipment: str(intake.details?.item),
        amount: str(intake.details?.itemValue),
        injury: str(intake.details?.injury),
        clientAsk: str(intake.details?.clientAsk),
        impact: str(intake.details?.impact),
        actionsTaken: str(intake.details?.actionsTaken),
      }
    : {
        category: str(info.category),
        subcategory: str(info.subcategory),
        studio: str(info.studio),
        priority: str(state.intent.suggestedPriority) ?? str(info.severity),
        affectedClient: str(info.affectedClient),
        department: str(state.intent.suggestedDepartment),
      };
  const live = React.useMemo(() => detectLiveContext(draft), [draft]);
  const liveMap = Object.fromEntries(live.map((f) => [f.key, f.value]));
  const slots = CONTEXT_SLOTS.map((s) => ({ ...s, value: liveMap[s.key] ?? known[s.key], isLive: Boolean(liveMap[s.key]) }));
  const visible = slots.filter((s) => s.value);
  if (!visible.length) return null;

  return (
    <div className="flex items-center gap-1 px-1 pb-1.5 overflow-x-auto [scrollbar-width:none]" aria-live="polite" aria-label="Recognised so far">
      {visible.map((s) => (
        <span key={s.key} title={`${s.label}: ${s.value}`} className={cn("iris-fade-in shrink-0 inline-flex items-center gap-1 h-6 px-2 rounded-md bg-muted text-[11px]", s.isLive && "bg-primary/10")}>
          {s.key === "trainer" && <TrainerAvatar name={s.value!} size={16} className="ring-0 -ml-1" />}
          <span className="text-muted-foreground">{s.label}</span>
          <span className="truncate max-w-[140px] font-medium">{s.value}</span>
        </span>
      ))}
    </div>
  );
}

/** Beside the chat: what needs this person now, and issues to report. */
export function AssistantPanel({ starters, onPick, onShuffle, hold, onPlan }: { starters: Starter[]; onPick: (s: Starter) => void; onShuffle: () => void; hold: React.HTMLAttributes<HTMLElement>; onPlan: () => void }) {
  const dataVersion = useAppStore((s) => s.dataVersion);
  const now = React.useMemo(() => {
    void dataVersion; // the live list changes in place
    return chatContext().today.now;
  }, [dataVersion]);
  const tools: Array<{ icon: React.ComponentType<{ className?: string }>; label: string; detail: string }> = [
    { icon: Search, label: "Momence members", detail: "Mumbai + Bengaluru: contact, visits, tags" },
    { icon: CreditCard, label: "Memberships & bookings", detail: "Credits left, freezes, recent classes, check-ins" },
    { icon: Calendar, label: "Classes & trainers", detail: "Schedules, capacity, cancellations" },
    { icon: HistoryIcon, label: "Ticket history", detail: "Similar past issues and how they were resolved" },
    { icon: Users, label: "Staff workload", detail: "Who's available in the right department" },
    { icon: TicketIcon, label: "Ticket draft", detail: "Proposed for your review; nothing is saved until you click Create" },
  ];
  return (
    <div className="flex-1 overflow-y-auto iris-scrollbar p-4 space-y-6">
      <section>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[12.5px] font-semibold">Needs you now{now.length > 0 && <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">{now.length}</span>}</h2>
          {now.length > 1 && <button type="button" onClick={onPlan} className="text-[11.5px] font-medium text-primary hover:underline">Plan my day</button>}
        </div>
        {now.length === 0 ? (
          <p className="text-[12px] text-muted-foreground">Nothing right now.</p>
        ) : (
          <ul className="-mx-2">
            {now.slice(0, 4).map((i) => (
              <li key={i.ticket.id}>
                <button type="button" onClick={() => useAppStore.getState().openTicket(i.ticket.id, { update: true })} className="w-full text-left rounded-lg px-2 py-2 hover:bg-muted transition-colors">
                  <span className="block text-[12px] font-medium leading-snug line-clamp-2">{i.ticket.title}</span>
                  <span className="block text-[11px] text-muted-foreground leading-snug mt-0.5 line-clamp-2">{i.ticket.ticketId}. {i.reason}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section {...hold}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[12.5px] font-semibold">Report an issue</h2>
          <ShuffleButton onClick={onShuffle} />
        </div>
        <div className="space-y-1.5">{starters.map((s) => <StarterButton key={s.id} starter={s} onPick={onPick} />)}</div>
      </section>

      <details className="group">
        <summary className="cursor-pointer text-[12.5px] font-semibold flex items-center gap-1 list-none [&::-webkit-details-marker]:hidden">
          <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />What IRIS can check
        </summary>
        <ul className="mt-2.5 space-y-2">
          {tools.map((t) => (
            <li key={t.label} className="flex items-start gap-2.5">
              <t.icon className="w-3.5 h-3.5 mt-0.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0"><span className="block text-[12px] font-medium">{t.label}</span><span className="block text-[11px] text-muted-foreground leading-snug">{t.detail}</span></span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
