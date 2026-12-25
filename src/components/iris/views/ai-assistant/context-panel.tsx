"use client";

import * as React from "react";
import { TrainerAvatar } from "@/components/iris/trainer-photo";
import type { ConversationState } from "@/lib/iris/conversation-engine";
import { cn } from "@/lib/utils";
import {
  Brain,
  Search,
  CheckCircle2,
  Ticket as TicketIcon,
  Lightbulb,
  Wand2,
  MessageSquare,
  CreditCard,
  Calendar,
  Users,
  History as HistoryIcon,
} from "lucide-react";
import type { IntakeState } from "@/lib/iris/store";
import { DEPT_MAP, STUDIO_MAP } from "@/lib/iris/types";
import { detectLiveContext } from "@/lib/iris/chat-welcome";

// === CONTEXT BAR - highlights identified fields during conversation ===

const CONTEXT_SLOTS: Array<{ key: string; label: string; tone: string; core?: boolean }> = [
  { key: "category", label: "Category", tone: "border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-300", core: true },
  { key: "subcategory", label: "Sub-category", tone: "border-fuchsia-500/50 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300", core: true },
  { key: "department", label: "Department", tone: "border-indigo-500/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300", core: true },
  { key: "studio", label: "Studio", tone: "border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300", core: true },
  { key: "location", label: "Location", tone: "border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300", core: true },
  { key: "date", label: "Date", tone: "border-cyan-500/50 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300", core: true },
  { key: "time", label: "Time", tone: "border-cyan-500/50 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300", core: true },
  { key: "affectedClient", label: "Member", tone: "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300", core: true },
  { key: "contact", label: "Contact", tone: "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  { key: "membership", label: "Membership", tone: "border-yellow-500/50 bg-yellow-500/10 text-yellow-700 dark:text-yellow-300", core: true },
  { key: "amount", label: "Amount", tone: "border-yellow-500/50 bg-yellow-500/10 text-yellow-700 dark:text-yellow-300" },
  { key: "trainer", label: "Trainer", tone: "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", core: true },
  { key: "class", label: "Class", tone: "border-lime-500/50 bg-lime-500/10 text-lime-700 dark:text-lime-300", core: true },
  { key: "equipment", label: "Equipment", tone: "border-teal-500/50 bg-teal-500/10 text-teal-700 dark:text-teal-300" },
  { key: "priority", label: "Priority", tone: "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300", core: true },
  { key: "injury", label: "Injury", tone: "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  { key: "mood", label: "Mood", tone: "border-orange-500/50 bg-orange-500/10 text-orange-700 dark:text-orange-300", core: true },
  { key: "clientAsk", label: "Client ask", tone: "border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  { key: "impact", label: "Impact", tone: "border-pink-500/50 bg-pink-500/10 text-pink-700 dark:text-pink-300" },
  { key: "actionsTaken", label: "Action taken", tone: "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  { key: "recurrence", label: "Pattern", tone: "border-orange-500/50 bg-orange-500/10 text-orange-700 dark:text-orange-300" },
];

/** Sits above the input. Slots light up in their own colour as fields are recognised, live while typing. */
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
  const found = slots.filter((s) => s.value).length;
  const confidence = Math.min(100, Math.max(state.intent.confidenceScore || 0, Math.round((found / 9) * 100)));
  const visible = slots.filter((s) => s.value || s.core);

  return (
    <div className="mb-2 flex items-center gap-1.5 flex-nowrap" aria-live="polite">
      <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground mr-0.5">Context</span>
      <div className="flex-1 min-w-0 flex items-center gap-1.5 flex-nowrap overflow-x-auto overflow-y-hidden iris-scrollbar pb-0.5 [scrollbar-width:thin]">
      {visible.map((s) => (
        <span
          key={s.key}
          className={cn(
            "shrink-0 whitespace-nowrap inline-flex items-center gap-1 h-6 px-2 rounded-full border text-[10.5px] transition-all duration-300",
            s.value ? cn(s.tone, "font-medium") : "border-dashed border-border text-muted-foreground/60",
            s.isLive && "shadow-sm ring-2 ring-offset-0 ring-current/10",
          )}
        >
          {s.value && s.key === "trainer" ? <TrainerAvatar name={s.value} size={16} className="ring-0 -ml-1" /> : s.value ? <CheckCircle2 className="w-2.5 h-2.5" /> : <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />}
          <span className={cn(s.value && "opacity-70")}>{s.label}</span>
          {s.value && <span className="truncate max-w-[140px] font-semibold" title={s.value}>{s.value}</span>}
        </span>
      ))}
      </div>
      <div className="ml-auto flex items-center gap-1.5 shrink-0">
        <div className="w-14 h-1 rounded-full bg-muted overflow-hidden">
          <div
            className={cn("h-full rounded-full transition-all duration-300", confidence >= 75 ? "bg-emerald-500" : confidence >= 40 ? "bg-amber-500" : "bg-rose-500")}
            style={{ width: `${confidence}%` }}
          />
        </div>
        <span className="text-[9px] font-semibold tabular-nums text-muted-foreground">{confidence}%</span>
      </div>
    </div>
  );
}

export function ConversationIntelligencePanel({ onSend }: { state?: ConversationState; onSend: (text: string) => void }) {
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
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 flex items-center gap-1.5">
          <Brain className="w-3 h-3 text-violet-500" />
          What IRIS can check
        </div>
        <div className="space-y-2">
          {tools.map((t) => (
            <div key={t.label} className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-md bg-muted/60 flex items-center justify-center shrink-0">
                <t.icon className="w-3.5 h-3.5 text-muted-foreground" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-medium">{t.label}</div>
                <div className="text-[10px] text-muted-foreground leading-snug">{t.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 flex items-center gap-1.5">
          <Wand2 className="w-3 h-3 text-amber-500" />
          Try asking
        </div>
        <div className="space-y-1">
          {[
            "The AC in Studio 2 at Kwality House isn't cooling",
            "A client says her credits are wrong after her last class",
            "The 7pm class at Supreme HQ started 15 minutes late",
            "Has the sound system at Kenkere House failed before?",
          ].map((t) => (
            <button
              key={t}
              onClick={() => onSend(t)}
              className="w-full text-left px-2 py-1.5 text-[11px] rounded-md hover:bg-violet-500/10 hover:text-violet-600 dark:hover:text-violet-400 transition-colors flex items-center gap-1.5 group"
            >
              <MessageSquare className="w-3 h-3 text-muted-foreground group-hover:text-violet-500 shrink-0" />
              <span className="truncate">{t}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-3 rounded-lg bg-gradient-to-br from-violet-500/10 to-indigo-500/5 border border-violet-500/20">
        <div className="flex items-center gap-1.5 mb-1.5">
          <Lightbulb className="w-3 h-3 text-violet-500" />
          <div className="text-[11px] font-semibold">Tip</div>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Describe it the way you'd tell a colleague: who, where, when. IRIS looks up the member and class itself and only asks what it can't find.
        </p>
      </div>
    </div>
  );
}
