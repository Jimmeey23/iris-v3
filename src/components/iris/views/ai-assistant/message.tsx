"use client";

import * as React from "react";
import { useAppStore, AIMessage, type AgentTicketDraft, type IntakeState } from "@/lib/iris/store";
import { MomenceSearchField } from "@/components/iris/momence-search-field";
import { cn } from "@/lib/utils";
import { generateId, getInitials } from "@/lib/iris/utils";
import {
  Sparkles,
  Cpu,
  Search,
  CheckCircle2,
  Loader2,
  ArrowRight,
  Ticket as TicketIcon,
  User,
  Zap,
  AlertTriangle,
  ChevronRight,
  Wand2,
  X,
  CornerDownLeft,
  Edit2,
  RotateCcw,
  FileText,
  Copy,
  FileJson,
  FileSpreadsheet,
  Hash,
  Check,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { IrisAvatar } from "@/components/iris/iris-avatar";
import { Button } from "@/components/ui/button";
import { DuplicatePrompt, joinTicket, useDuplicates } from "@/components/iris/duplicate-prompt";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { IntakeCard } from "@/components/iris/intake-card";
import { slaPreview } from "@/lib/iris/sla-display";
import { PRIORITY_CONFIG, DEPT_MAP, STUDIO_MAP, EMPLOYEE_MAP } from "@/lib/iris/types";
import { memberLines } from "@/lib/iris/intake-details";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EXPORT_FORMATS, ExportFormat } from "@/lib/iris/chat-export";
import { createAgentDraft } from "@/components/iris/views/ai-assistant/shared";

export function MessageBubble({
  message,
  onButtonClick,
  onCopyMessage,
  isLast,
  onIntakeCreate,
  onIntakeSubmit,
  onIntakeAskAi,
  onEdit,
  onRetry,
}: {
  onEdit?: (text: string) => void;
  onRetry?: (m: AIMessage) => void;
  message: AIMessage;
  onButtonClick: (value: string, label: string) => void;
  onCopyMessage?: (
    msg: AIMessage,
    format: ExportFormat,
    setState: (s: "idle" | "ok" | "err") => void,
  ) => void;
  isLast: boolean;
  onIntakeCreate?: (draft: AgentTicketDraft, intakeMessageId: string) => Promise<boolean>;
  onIntakeSubmit?: (draft: AgentTicketDraft, intakeMessageId: string) => void;
  onIntakeAskAi?: (state: IntakeState) => void;
}) {
  const isUser = message.role === "user";
  const variant = message.variant || "default";
  const [copyState, setCopyState] = React.useState<"idle" | "ok" | "err">("idle");
  const [copyMenuOpen, setCopyMenuOpen] = React.useState(false);

  if (message.role === "system") {
    return (
      <div className="flex items-center gap-3 text-[11px] text-muted-foreground my-2">
        <div className="flex-1 h-px bg-border" />
        <span>{message.content}</span>
        <div className="flex-1 h-px bg-border" />
      </div>
    );
  }

  return (
    <div id={`msg-${message.id}`} className={cn("group flex gap-2.5 iris-fade-in-up", isUser && "flex-row-reverse")}>
      {isUser ? (
        <Avatar className="w-7 h-7 shrink-0 mt-0.5">
          <AvatarFallback className="bg-muted text-muted-foreground text-[10px] font-semibold">
            {getInitials(useAppStore.getState().currentUser.name || "You")}
          </AvatarFallback>
        </Avatar>
      ) : (
        <IrisAvatar size={30} className="mt-0.5" />
      )}

      <div className={cn("flex-1 min-w-0", isUser && "flex flex-col items-end")}>
        {/* Header */}
        <div className="flex items-baseline gap-2 mb-1">
          <span className="text-[11px] font-semibold">{isUser ? "You" : "IRIS"}</span>
          {!isUser && message.variant !== "error" && message.variant !== "info" && !message.welcome && <SourceBadge source={message.source ?? "rules"} rule={message.rule} />}
          {!isUser && message.askAi && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("iris:ask-ai", { detail: message.askAi }))}
              className="inline-flex items-center gap-0.5 px-1.5 py-px rounded-full text-[9px] font-medium text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
              title="Not what you needed? Ask the AI agent the same question (uses tokens)"
            >
              <Sparkles className="w-2.5 h-2.5" />Ask AI instead
            </button>
          )}
          <span className="text-[9px] text-muted-foreground tabular-nums">
            {new Date(message.timestamp).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}
          </span>

          {isUser && onEdit && !message.content.startsWith("Sent ") && (
            <button type="button" className="iris-msg-action-btn" onClick={() => onEdit(message.content)} title="Put this back in the box to change and send again">
              <Edit2 className="w-2.5 h-2.5" /> Edit
            </button>
          )}
          {message.retry && onRetry && isLast && (
            <button type="button" className="iris-msg-action-btn" onClick={() => onRetry(message)}>
              <RotateCcw className="w-2.5 h-2.5" /> Try again
            </button>
          )}

          {/* Per-message copy dropdown - shows on hover via .group class */}
          {onCopyMessage && message.content && !message.welcome && (
            <DropdownMenu open={copyMenuOpen} onOpenChange={setCopyMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Copy message"
                  className={cn(
                    "iris-msg-action-btn transition-opacity",
                    copyState === "ok" && "opacity-100",
                  )}
                  data-copied={copyState === "ok"}
                >
                  {copyState === "ok" ? (
                    <><Check className="w-2.5 h-2.5" /> Copied</>
                  ) : copyState === "err" ? (
                    <><AlertTriangle className="w-2.5 h-2.5" /> Failed</>
                  ) : (
                    <><Copy className="w-2.5 h-2.5" /> Copy</>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align={isUser ? "end" : "start"} className="w-48">
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Copy as
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {EXPORT_FORMATS.filter((f) => f.value !== "html").map((f) => (
                  <DropdownMenuItem
                    key={f.value}
                    onClick={() => {
                      onCopyMessage(message, f.value, setCopyState);
                      setCopyMenuOpen(false);
                    }}
                    className="text-[11px] flex items-center gap-2"
                  >
                    {f.value === "txt" && <Hash className="w-3 h-3 text-muted-foreground" />}
                    {f.value === "md" && <FileText className="w-3 h-3 text-muted-foreground" />}
                    {f.value === "json" && <FileJson className="w-3 h-3 text-muted-foreground" />}
                    {f.value === "csv" && <FileSpreadsheet className="w-3 h-3 text-muted-foreground" />}
                    {f.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {/* Content bubble */}
        <div
          className={cn(
            "max-w-full rounded-xl px-3.5 py-2.5",
            isUser
              ? "bg-primary text-primary-foreground rounded-tr-sm"
              : variant === "info"
              ? "bg-muted/50 border border-border rounded-tl-sm"
              : variant === "question"
              ? "bg-card border border-border rounded-tl-sm"
              : variant === "investigation"
              ? "bg-muted/50 border border-border rounded-tl-sm"
              : variant === "ticket" || variant === "draft" || variant === "intake"
              ? "bg-card border border-border rounded-tl-sm p-0 overflow-hidden"
              : variant === "error"
              ? "bg-rose-500/5 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-tl-sm"
              : "bg-card border border-border rounded-tl-sm"
          )}
        >
          {variant === "intake" && message.intake ? (
            <div>
              {message.content && (
                <div className="px-4 pt-3 text-[13px] leading-relaxed whitespace-pre-line">{renderRichContent(message.content)}</div>
              )}
              <IntakeCard messageId={message.id} state={message.intake} created={message.createdTicket} onCreate={onIntakeCreate!} onSubmit={onIntakeSubmit!} onAskAi={onIntakeAskAi!} />
            </div>
          ) : variant === "draft" && message.ticketDraft ? (
            <AgentDraftCard messageId={message.id} draft={message.ticketDraft} created={message.createdTicket} discarded={message.discarded} superseded={message.superseded} intakeMessageId={message.intakeMessageId} />
          ) : (
            <div className="text-[13px] leading-relaxed whitespace-pre-line">
              {renderRichContent(message.content)}
            </div>
          )}
        </div>

        {/* Agent activity - compact inline indicator */}
        {message.agentActivity && (
          <div className="mt-1 iris-fade-in">
            <div className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 mb-1 flex items-center gap-1">
              <Cpu className="w-2.5 h-2.5 text-primary" />
              {message.agentActivity.filter((a) => a.status === "complete").length}/{message.agentActivity.length} agents
            </div>
            <div className="flex flex-wrap gap-1">
              {message.agentActivity.map((a, i) => (
                <span
                  key={i}
                  className={cn(
                    "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors",
                    a.status === "active"
                      ? "bg-primary/10 text-primary"
                      : a.status === "pending"
                      ? "bg-muted/60 text-muted-foreground/60"
                      : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  )}
                >
                  {a.status === "active" ? (
                    <Loader2 className="w-2 h-2 animate-spin" />
                  ) : a.status === "pending" ? (
                    <div className="w-1.5 h-1.5 rounded-full bg-current opacity-40" />
                  ) : (
                    <CheckCircle2 className="w-2 h-2" />
                  )}
                  <span className="truncate max-w-[100px]">{a.agent.replace(" Agent", "")}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Tool execution */}
        {message.tools && message.tools.length > 0 && (
          <div className="mt-2.5 rounded-xl border border-violet-500/20 bg-card overflow-hidden iris-scale-in">
            <div className="px-3 py-2 bg-gradient-to-r from-violet-500/10 to-indigo-500/10 border-b border-violet-500/20 text-[10px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 flex items-center gap-1.5">
              <Wand2 className="w-3 h-3" />
              Tool Execution
              <span className="ml-auto text-[9px] font-normal text-muted-foreground">
                {message.tools.filter((t) => t.status === "complete").length}/{message.tools.length} done
              </span>
            </div>
            <div className="divide-y divide-border">
              {message.tools.map((tool, i) => (
                <div key={i} className="px-3 py-2.5">
                  <div className="flex items-center gap-2 text-[12px]">
                    {tool.status === "running" ? (
                      <Loader2 className="w-3.5 h-3.5 text-violet-500 animate-spin shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="font-medium font-mono text-[11px] truncate">{tool.name}</span>
                    {tool.duration && (
                      <span className="ml-auto text-[9px] text-muted-foreground tabular-nums shrink-0">{(tool.duration / 1000).toFixed(1)}s</span>
                    )}
                  </div>
                  {tool.result && (
                    <div className="mt-1 ml-5 text-[11px] text-emerald-600 dark:text-emerald-400 font-mono bg-emerald-500/5 px-2 py-1 rounded">
                      → {tool.result}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Investigation steps */}
        {message.metadata?.investigationSteps && (
          <div className="mt-2.5 rounded-xl border border-violet-500/20 bg-gradient-to-br from-violet-500/5 to-indigo-500/5 p-3 iris-scale-in">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-2 flex items-center gap-1.5">
              <Search className="w-3 h-3" />
              Investigation Trail
            </div>
            <ol className="space-y-1.5">
              {message.metadata.investigationSteps.map((step, i) => (
                <li key={i} className="text-[11px] text-muted-foreground flex gap-2 leading-relaxed">
                  <span className="font-bold text-violet-600 dark:text-violet-400 tabular-nums shrink-0">{String(i + 1).padStart(2, "0")}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            {message.metadata.confidenceScore && (
              <div className="mt-3 pt-2.5 border-t border-violet-500/20 flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">Overall Confidence</span>
                <div className="flex items-center gap-2">
                  <div className="w-20 h-1 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full"
                      style={{ width: `${message.metadata.confidenceScore}%` }}
                    />
                  </div>
                  <span className="font-bold text-violet-600 dark:text-violet-400 tabular-nums text-[11px]">{message.metadata.confidenceScore}%</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Buttons */}
        {message.buttons && message.buttons.length > 0 && (
          <div className="mt-3 space-y-1.5">
            {message.buttons.length <= 4 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {message.buttons.map((btn, i) => (
                  <button
                    key={i}
                    onClick={() => onButtonClick(btn.value, btn.label)}
                    className="iris-option iris-scale-in group"
                    style={{ animationDelay: `${i * 50}ms` }}
                  >
                    <span className="flex-1">{btn.label}</span>
                    <ChevronRight className="w-3 h-3 text-muted-foreground group-hover:text-violet-500 group-hover:translate-x-0.5 transition-all" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5">
                {message.buttons.map((btn, i) => (
                  <button
                    key={i}
                    onClick={() => onButtonClick(btn.value, btn.label)}
                    className="iris-option iris-scale-in text-[11px]"
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <span className="flex-1">{btn.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Momence-linked search field */}
        {message.isQuestion && message.inputType && message.inputType !== "none" && message.inputType !== "text" && (
          <div className="mt-3">
            {message.inputType === "momence_member" && (
              <MomenceSearchField
                type="momence_member"
                placeholder={message.inputPlaceholder}
                onSelect={(entity) => {
                  if (entity.name) {
                    onButtonClick(entity.id || entity.name, entity.name);
                  }
                }}
              />
            )}
            {message.inputType === "momence_session" && (
              <MomenceSearchField
                type="momence_session"
                placeholder={message.inputPlaceholder}
                onSelect={(entity) => {
                  if (entity.name) {
                    onButtonClick(entity.id || entity.name, entity.name);
                  }
                }}
              />
            )}
            {message.inputType === "momence_trainer" && (
              <MomenceSearchField
                type="momence_trainer"
                placeholder={message.inputPlaceholder}
                onSelect={(entity) => {
                  if (entity.name) {
                    onButtonClick(entity.id || entity.name, entity.name);
                  }
                }}
              />
            )}
          </div>
        )}

        {/* Hint for text input questions */}
        {message.isQuestion && message.inputType === "text" && message.inputPlaceholder && (
          <div className="mt-2 text-[10px] text-muted-foreground italic flex items-center gap-1">
            <CornerDownLeft className="w-2.5 h-2.5" />
            Type your answer in the input below
          </div>
        )}
      </div>
    </div>
  );
}

/** **Bold**, and ticket numbers that open the ticket. */
function renderRichContent(content: string) {
  return content.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold text-foreground">{linkTickets(part.slice(2, -2))}</strong>
    ) : (
      <React.Fragment key={i}>{linkTickets(part)}</React.Fragment>
    ),
  );
}
function linkTickets(text: string) {
  return text.split(/(P57-\d+)/g).map((bit, i) => {
    const t = i % 2 ? ALL_TICKETS.find((x) => x.ticketId === bit) : undefined;
    return t ? (
      <button key={i} type="button" title={t.title} onClick={() => useAppStore.getState().openTicket(t.id)} className="text-primary underline-offset-2 hover:underline focus-visible:underline">{bit}</button>
    ) : (
      bit
    );
  });
}

/** Small marker showing whether a reply came from Claude or an instant rule. */
function SourceBadge({ source, rule }: { source: "ai" | "rules"; rule?: string }) {
  const ai = source === "ai";
  return (
    <span
      title={ai ? "Answered by AI (Claude) - uses tokens" : `Instant answer${rule ? ` (${rule})` : ""} `}
      className={cn(
        "inline-flex items-center gap-0.5 px-1.5 py-px rounded-full text-[9px] font-medium",
        ai ? "bg-violet-500/10 text-violet-600 dark:text-violet-400" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      )}
    >
      {ai ? <Sparkles className="w-2.5 h-2.5" /> : <Zap className="w-2.5 h-2.5" />}
      {ai ? "AI" : "Instant"}
    </span>
  );
}

/** Ticket proposed by IRIS; nothing is saved until the user approves it. */
function AgentDraftCard({ messageId, draft, created, discarded, superseded, intakeMessageId }: { messageId: string; draft: AgentTicketDraft; created?: { id: string; ticketId: string }; discarded?: boolean; superseded?: boolean; intakeMessageId?: string }) {
  const { setCurrentView, selectTicket, currentUser } = useAppStore();
  const [creating, setCreating] = React.useState(false);
  const [differs, setDiffers] = React.useState(false);
  const p = PRIORITY_CONFIG[draft.priority];
  const x = draft.extras;
  const assignee = draft.assigneeId ? EMPLOYEE_MAP[draft.assigneeId] : undefined;
  const ownerName = x?.owner?.name ?? assignee?.name;
  const needs = created || discarded ? [] : draft.needs ?? [];

  const create = async () => {
    setCreating(true);
    await createAgentDraft(messageId, draft);
    setCreating(false);
  };
  /** Reopen the form this draft came from, with every answer still in it. */
  const edit = () => {
    const store = useAppStore.getState();
    const intake = store.aiMessages.find((m) => m.id === intakeMessageId)?.intake;
    if (!intakeMessageId || !intake) return;
    store.updateAIMessage(intakeMessageId, { intake: { ...intake, done: false } });
    store.updateAIMessage(messageId, { discarded: true, superseded: true });
    document.getElementById(`msg-${intakeMessageId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const intakeOfDraft = useAppStore((st) => st.aiMessages.find((m) => m.id === intakeMessageId)?.intake);
  const matches = useDuplicates(
    created || discarded || draft.priority === "P0" || intakeOfDraft?.notDuplicate || differs
      ? null
      : { text: draft.description, title: draft.title, category: draft.category, subcategory: draft.subcategory, studioCode: draft.studioCode, memberId: draft.clientMomenceId, memberName: draft.affectedClient },
  );
  const join = async (t: Parameters<typeof joinTicket>[0]) => {
    const store = useAppStore.getState();
    if (!(await joinTicket(t, `${draft.title}\n${summary}`, store.pendingFiles))) return;
    store.setPendingFiles([]);
    store.updateAIMessage(messageId, { discarded: true });
    store.addAIMessage({ id: generateId("msg"), role: "assistant", content: `Added your note to **${t.ticketId}**. No new ticket was needed.`, timestamp: new Date().toISOString(), variant: "default", source: "rules", rule: "Already reported" });
  };
  const discard = () => useAppStore.getState().updateAIMessage(messageId, { discarded: true });

  // Fallbacks for AI-proposed drafts that come without the intake extras.
  const reporter = x?.reporter ?? { name: currentUser.name, role: currentUser.role };
  const target = slaPreview(draft.priority);
  const sla = `${target.response} to respond · ${target.resolution} to resolve`;
  const closure = x?.expectedClosure ?? target.resolveByLabel;
  const steps = x?.actionSteps ?? (draft.recommendedResolution ? draft.recommendedResolution.split(/\n+/).map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, "")).filter(Boolean) : []);
  const depts = (x?.departmentsInvolved ?? draft.departmentCodes ?? (draft.departmentCode ? [draft.departmentCode] : [])).map((c) => DEPT_MAP[c]?.name ?? c);
  const d = x?.details ?? {};

  const facts: Array<[string, React.ReactNode]> = [
    ["Routes to", draft.departmentCode ? DEPT_MAP[draft.departmentCode]?.name ?? draft.departmentCode : "Auto"],
    ["Owner", ownerName ? <span>{ownerName}{x?.owner?.reason && <span className="block text-[10px] font-normal text-muted-foreground">{x.owner.reason}</span>}</span> : "Auto-assign on create"],
    ["Priority", p ? `${p.label}` : draft.priority],
    ["SLA", sla],
    ["Expected closure", closure],
    ["Departments", depts.join(", ") || undefined],
    ["Studio", draft.studioCode ? STUDIO_MAP[draft.studioCode]?.name ?? draft.studioCode : undefined],
    ["Category", [draft.category, draft.subcategory].filter(Boolean).join(" › ")],
    ["Reporter", `${reporter.name} · ${reporter.role}`],
    ["When", x?.when ?? undefined],
  ];
  const quick: Array<[string, string | undefined]> = [
    ["Client mood", d.sentiment],
    ["Client wants", d.clientAsk],
    ["Impact", [d.impact, d.usable, d.injury].filter((v) => v && v !== "Don't know").join(" · ") || undefined],
    ["Done so far", d.actionsTaken],
  ];
  // Intake drafts show the structured parts as cards below; AI drafts keep their full text.
  const summary = !x ? draft.description : draft.description.split(/\n(?=Client said|Client mood|Client wants|Impact|Item|Done so far|Context|Member profile|Related open tickets)\n?/)[0].trim();

  return (
    <div className={cn(discarded && "opacity-60")}>
      <div className="px-4 py-3 bg-gradient-to-r from-violet-600 to-indigo-600 text-white flex items-center gap-2">
        <TicketIcon className="w-4 h-4" />
        <div className="text-[12px] font-semibold">{superseded ? "Draft reopened for changes" : discarded ? "Draft discarded" : created ? "Ticket created" : needs.length ? "Ticket draft, not ready to raise yet" : "Ticket draft - review before approving"}</div>
        {p && <span className="ml-auto text-[10px] font-semibold bg-white/15 px-1.5 py-0.5 rounded">{p.label}</span>}
      </div>
      <div className="p-4 space-y-3">
        <div>
          <div className="text-[14px] font-semibold leading-snug">{draft.title}</div>
          <div className="text-[12px] text-muted-foreground mt-1 whitespace-pre-line">{summary}</div>
        </div>

        {needs.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[12px] text-amber-900 dark:text-amber-100">
            <p className="font-semibold">Needed before this can be raised</p>
            <ul className="mt-1 list-disc pl-4 space-y-0.5">{needs.map((n) => <li key={n} className="first-letter:uppercase">{n}</li>)}</ul>
            {!intakeMessageId && <p className="mt-1.5">Type the answers below and IRIS updates the draft.</p>}
          </div>
        )}

        <DuplicatePrompt matches={matches} onJoin={join} onDismiss={() => setDiffers(true)} />

        {d.verbatim && (
          <blockquote className="border-l-2 border-primary/60 pl-3 text-[12px] italic text-foreground/90">“{d.verbatim}”</blockquote>
        )}

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 text-[11px] rounded-lg border border-border p-3 bg-muted/20">
          {facts.filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="flex gap-2 min-w-0">
              <dt className="text-muted-foreground shrink-0 w-24">{k}</dt>
              <dd className="font-medium min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>

        {quick.some(([, v]) => v) && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5 text-[11px]">
            {quick.filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex gap-2 min-w-0">
                <dt className="text-muted-foreground shrink-0 w-24">{k}</dt>
                <dd className="font-medium min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        )}

        {x?.member && (
          <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-3">
            <div className="text-[11px] font-semibold mb-1 flex items-center gap-1.5"><User className="w-3.5 h-3.5 text-sky-600" />Member profile</div>
            <ul className="space-y-0.5 text-[11px] text-muted-foreground">
              {memberLines(x.member).map((l, i) => <li key={i} className={cn(i === 0 && "text-foreground font-medium")}>{l}</li>)}
            </ul>
          </div>
        )}

        {steps.length > 0 && (
          <div className="rounded-lg bg-amber-500/5 border border-amber-500/20 p-3">
            <div className="text-[11px] font-semibold mb-1.5">
              Recommended action steps
              {x?.kbArticle && <span className="font-normal text-muted-foreground"> · from {x.kbArticle.id} {x.kbArticle.title}</span>}
            </div>
            <ol className="list-decimal pl-4 space-y-0.5 text-[11px]">
              {steps.map((st, i) => <li key={i}>{st}</li>)}
            </ol>
          </div>
        )}

        {x?.related && x.related.length > 0 && (
          <div className="text-[11px]">
            <span className="font-semibold">Related open tickets: </span>
            <span className="text-muted-foreground">{x.related.map((r) => `${r.ticketId} (${r.status.replace(/_/g, " ")})`).join(", ")}</span>
          </div>
        )}

        {draft.tags && draft.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {draft.tags.map((t) => <span key={t} className="iris-chip text-[9px]">{t}</span>)}
          </div>
        )}

        <div className="flex items-center gap-2 pt-2 border-t border-border">
          {created ? (
            <>
              <span className="text-[12px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />Created {created.ticketId}
              </span>
              <Button size="sm" variant="outline" className="ml-auto h-7 text-[11px]" onClick={() => { setCurrentView("all_tickets"); selectTicket(created.id); }}>
                Open ticket<ArrowRight className="w-3 h-3 ml-1" />
              </Button>
            </>
          ) : superseded ? (
            <span className="text-[11px] text-muted-foreground">Replaced. Finish the reopened form to get a new draft.</span>
          ) : discarded ? (
            <>
              <span className="text-[11px] text-muted-foreground">Discarded. Nothing was saved.</span>
              <Button size="sm" variant="ghost" className="ml-auto h-7 text-[11px]" onClick={() => useAppStore.getState().updateAIMessage(messageId, { discarded: false })}>Undo</Button>
            </>
          ) : (
            <>
              <span className="text-[11px] text-muted-foreground hidden sm:inline">Want changes? {intakeMessageId ? "Edit the form, or just" : "Just"} type them below.</span>
              <Button size="sm" variant="outline" className="ml-auto h-8 text-[12px] text-rose-600 border-rose-500/30 hover:bg-rose-500/5" onClick={discard} disabled={creating}>
                <X className="w-3.5 h-3.5 mr-1" />Discard draft
              </Button>
              {intakeMessageId && (
                <Button size="sm" variant={needs.length ? "default" : "outline"} className="h-8 text-[12px]" onClick={edit} disabled={creating}>
                  <Edit2 className="w-3.5 h-3.5 mr-1" />{needs.length ? "Fill in what's missing" : "Edit"}
                </Button>
              )}
              <Button size="sm" variant={needs.length ? "outline" : "default"} className="h-8 text-[12px]" onClick={create} disabled={creating || needs.length > 0}>
                {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />Approve &amp; create</>}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
