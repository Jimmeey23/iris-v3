"use client";

import * as React from "react";
import { useAppStore, AIMessage, type AgentTicketDraft, type IntakeState } from "@/lib/iris/store";
import { createInitialState } from "@/lib/iris/conversation-engine";
import { IrisLoader } from "@/components/iris/iris-loader";
import { cn } from "@/lib/utils";
import { generateId } from "@/lib/iris/utils";
import {
  Send,
  Paperclip,
  Mic,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Lightbulb,
  CornerDownLeft,
  FileText,
  Download,
  Copy,
  ChevronDown,
  Printer,
  FileJson,
  FileSpreadsheet,
  Hash,
  Check,
} from "lucide-react";
import { IrisAvatar } from "@/components/iris/iris-avatar";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/iris/live-data";
import { routeDeterministic } from "@/lib/iris/intent-router";
import { draftFromIntake, missingRequired } from "@/components/iris/intake-card";
import { FileChips, useFilePicker } from "@/components/iris/attachment-picker";
import { restoreSavedChat, saveChat } from "@/lib/iris/chat-persist";
import { intakeFromClassify, type ClassifyResponse } from "@/lib/iris/report";
import { issueTypeFor } from "@/lib/iris/issue-types";
import { STUDIO_MAP } from "@/lib/iris/types";
import { toast } from "sonner";
import { useDictation } from "@/components/iris/use-dictation";
import { buildWelcome } from "@/lib/iris/chat-welcome";
import { detailsFromText } from "@/lib/iris/intake-details";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { exportAndSave, copyChatToClipboard, copySingleMessage, EXPORT_FORMATS, ExportFormat, ExportMeta } from "@/lib/iris/chat-export";
import { createAgentDraft } from "@/components/iris/views/ai-assistant/shared";
import { MessageBubble } from "@/components/iris/views/ai-assistant/message";
import { ContextBar, ConversationIntelligencePanel } from "@/components/iris/views/ai-assistant/context-panel";
import { AIUsageFooter } from "@/components/iris/views/ai-assistant/usage-footer";

/** Reads like a change to what's already there ("make it P0", "actually it was Bandra"). */
const CORRECTION = /\b(change|make (it|this)|set (it|the)|should be|should say|actually|correct(ion)?|wrong|instead|update|edit|not (at|in|on)|rather than|priority)\b/i;
/** Agreeing to the review card on screen. */
const CONFIRM = /^(yes|yep|yeah|ok(ay)?|sure|confirm(ed)?|approved?|go ahead|looks good|(yes,? )?(please )?(create|file|submit|send)( it| the ticket| ticket| this)?)[\s.!]*$/i;

const PRIORITY_WORDS: Array<[RegExp, "P0" | "P1" | "P2" | "P3"]> = [
  [/\bp0\b|\bcritical\b/i, "P0"], [/\bp1\b|\bhigh\b|\burgent\b/i, "P1"], [/\bp2\b|\bmedium\b/i, "P2"], [/\bp3\b|\blow\b/i, "P3"],
];

/** Questions and investigation requests go to the full agent; reports go to the intake form. */
/** Records which path answered a turn (for the "answered without AI" figure). Never blocks the chat. */
function logTurn(route: "rules" | "intake" | "ai", rule: string | null, escalated = false) {
  void api("/api/ai/answer", { method: "POST", json: { log: route, rule, escalated } }).catch(() => {});
}

function looksLikeQuestion(text: string) {
  const t = text.trim().toLowerCase();
  return (
    /^(why|how (many|often|come)|has |have |did |does |is there|are there|was there|what (happened|is the status|caused)|who (handled|resolved)|can you (check|investigate|find|look into|compare|summari)|investigate|analy[sz]e|compare|summari[sz]e|any (similar|previous|past))/.test(t) ||
    (/\?$/.test(t) && t.split(/\s+/).length > 3 && /\b(before|again|similar|history|pattern|trend|usually|recurring|last time)\b/.test(t))
  );
}

export function AIAssistantView() {
  const {
    aiMessages,
    addAIMessage,
    clearAIChat,
    conversationState,
    setConversationState,
    currentUser,
    setCurrentView,
  } = useAppStore();

  const [input, setInput] = React.useState("");
  const onDictationError = React.useCallback((m: string) => toast.error(m), []);
  const dictation = useDictation(setInput, onDictationError);
  const [isProcessing, setIsProcessing] = React.useState(false);
  const [hasInitialized, setHasInitialized] = React.useState(false);
  const isProcessingRef = React.useRef(false); // Synchronous guard - prevents race conditions
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const photosRead = React.useRef(new WeakSet<File>());

  // Initialize with welcome message ONCE on mount only
  // Using a ref guard + empty dep array ensures it never duplicates
  React.useEffect(() => {
    // Only add welcome if truly empty (fresh mount or after clear)
    if (restoreSavedChat()) {
      setHasInitialized(true);
      return;
    }
    if (aiMessages.length === 0 && !hasInitialized) {
      const welcome = buildWelcome(currentUser);
      addAIMessage({
        id: generateId("msg"),
        role: "assistant",
        content: welcome.content,
        timestamp: new Date().toISOString(),
        variant: "default",
        buttons: welcome.buttons,
      });
      setHasInitialized(true);
    }
  }, []); // Empty deps = run ONCE on mount

  // Keep an unfinished report or draft across a refresh.
  React.useEffect(() => {
    const t = window.setTimeout(saveChat, 400);
    return () => window.clearTimeout(t);
  }, [aiMessages]);

  const pendingFiles = useAppStore((s) => s.pendingFiles);
  const setPendingFiles = useAppStore((s) => s.setPendingFiles);
  const picker = useFilePicker(pendingFiles, setPendingFiles);

  // Scroll only when a message is added or processing starts - not when an existing
  // message (e.g. the intake form) is edited, or every chip click jumps to the bottom.
  const msgCount = aiMessages.length;
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }
  }, [msgCount, isProcessing]);

  // Focus input when a text question is asked
  React.useEffect(() => {
    const lastMsg = aiMessages[aiMessages.length - 1];
    if (lastMsg?.isQuestion && (!lastMsg.buttons || lastMsg.buttons.length === 0) && !isProcessing) {
      inputRef.current?.focus();
    }
  }, [aiMessages, isProcessing]);

  /** Questions IRIS can answer from its own data, without spending AI tokens. */
  const answerFromData = async (message: string): Promise<boolean> => {
    const r = await api<{ answered: boolean; content?: string; rule?: string }>("/api/ai/answer", {
      method: "POST",
      json: { message },
    }).catch(() => ({ answered: false }) as { answered: boolean; content?: string; rule?: string });
    if (!r.answered || !r.content) return false;
    addAIMessage({
      id: generateId("msg"),
      role: "assistant",
      content: r.content,
      timestamp: new Date().toISOString(),
      variant: "default",
      source: "rules",
      rule: r.rule,
      askAi: message,
    });
    const { aiTranscript, setAiTranscript } = useAppStore.getState();
    setAiTranscript([
      ...aiTranscript,
      { role: "user", content: message },
      { role: "assistant", content: [{ type: "text", text: `[Answered from IRIS data] ${r.content}` }] },
    ]);
    return true;
  };

  const handleSend = async (text: string) => {
    dictation.stop();
    const trimmed = text.trim();
    const files = useAppStore.getState().pendingFiles;
    // A photo on its own is a report too.
    const photoOnly = !trimmed && files.length > 0;
    // Use BOTH the ref (synchronous, prevents race) AND state (for UI feedback)
    if ((!trimmed && !photoOnly) || isProcessingRef.current) return;
    isProcessingRef.current = true;
    setInput("");
    setIsProcessing(true);

    // Add user message immediately
    addAIMessage({
      id: generateId("msg"),
      role: "user",
      content: photoOnly ? `Sent ${files.map((f) => f.name).join(", ")}` : trimmed,
      timestamp: new Date().toISOString(),
    });

    if (photoOnly) {
      try {
        await reportFromPhotos();
      } catch (e) {
        addAIMessage({ id: generateId("msg"), role: "assistant", content: e instanceof Error ? e.message : "Something went wrong. Try again.", timestamp: new Date().toISOString(), variant: "error" });
      }
      setIsProcessing(false);
      isProcessingRef.current = false;
      return;
    }

    // Deterministic first: predictable requests are answered instantly with no AI tokens.
    const pendingMsg = [...useAppStore.getState().aiMessages].reverse().find((m) => m.ticketDraft);
    const pendingDraft = pendingMsg && !pendingMsg.createdTicket && !pendingMsg.discarded ? pendingMsg : undefined;
    // "Yes, create it" with the review card open means the button, not another detail.
    const card = [...useAppStore.getState().aiMessages].reverse().find((m) => m.intake && !m.intake.done);
    if (card?.intake?.category && !pendingDraft && CONFIRM.test(trimmed)) {
      const gaps = missingRequired(card.intake);
      if (gaps.length && card.intake.priority !== "P0") {
        addAIMessage({ id: generateId("msg"), role: "assistant", content: `Almost there. I still need: ${gaps.join(", ")}.`, timestamp: new Date().toISOString(), variant: "default", source: "rules", rule: "Missing answers" });
      } else if (await createAgentDraft(card.id, draftFromIntake(card.intake))) {
        useAppStore.getState().updateAIMessage(card.id, { intake: { ...card.intake, done: true } });
      }
      setIsProcessing(false);
      isProcessingRef.current = false;
      return;
    }
    const ruled = await routeDeterministic(trimmed, {
      user: currentUser,
      pendingDraft: pendingDraft?.ticketDraft ?? null,
      fetchJson: (url) => api(url),
    }).catch(() => null);
    if (ruled) {
      if (ruled.action === "create_draft" && pendingDraft?.ticketDraft) {
        const needs = pendingDraft.ticketDraft.needs ?? [];
        const t = needs.length ? null : await createAgentDraft(pendingDraft.id, pendingDraft.ticketDraft);
        ruled.content = needs.length ? `The draft is ready, but I can't raise it yet. I still need: ${needs.join(", ").toLowerCase()}.` : t ? `Created **${t.ticketId}**. You'll find it under Tickets.` : "I couldn't create the ticket - see the error above and try again.";
      }
      addAIMessage({
        id: generateId("msg"),
        role: "assistant",
        content: ruled.content,
        timestamp: new Date().toISOString(),
        variant: "default",
        source: "rules",
        rule: ruled.rule,
      });
      // Keep Claude aware of what happened, without spending a call now.
      const { aiTranscript, setAiTranscript } = useAppStore.getState();
      setAiTranscript([
        ...aiTranscript,
        { role: "user", content: trimmed },
        { role: "assistant", content: [{ type: "text", text: `[Answered automatically] ${ruled.content}` }] },
      ]);
      logTurn("rules", ruled.rule);
      setIsProcessing(false);
      isProcessingRef.current = false;
      return;
    }

    try {
      // A form is open and the user typed more details → fold them in (no AI).
      const msgs = useAppStore.getState().aiMessages;
      const openIntake = [...msgs].reverse().find((m) => m.intake && !m.intake.done);
      // A draft is waiting and nothing newer is open: what they type is about that draft.
      const draftIsLatest = pendingDraft && (!openIntake || msgs.indexOf(pendingDraft) > msgs.indexOf(openIntake));
      const draftIntake = draftIsLatest ? msgs.find((m) => m.id === pendingDraft.intakeMessageId)?.intake : undefined;
      if (draftIsLatest && draftIntake && !looksLikeQuestion(trimmed) && (await addDetailsToIntake(pendingDraft.intakeMessageId!, { ...draftIntake, done: false }, trimmed, "reopen"))) {
        useAppStore.getState().updateAIMessage(pendingDraft.id, { discarded: true, superseded: true });
      } else if (draftIsLatest && !draftIntake && (CORRECTION.test(trimmed) || pendingDraft.ticketDraft?.needs?.length) && !looksLikeQuestion(trimmed)) {
        // Drafted by the AI agent: it still has the conversation, so it redrafts.
        await runAgent(trimmed);
        logTurn("ai", null);
      } else if (openIntake?.intake && !looksLikeQuestion(trimmed) && (await addDetailsToIntake(openIntake.id, openIntake.intake, trimmed))) {
        // folded into the open form
      } else if (await answerFromData(trimmed)) {
        // Answered from IRIS data (equipment, counts, history, trainers, knowledge) - no AI.
      } else if (looksLikeQuestion(trimmed)) {
        // Investigation / open question the data path couldn't answer → full agent.
        await runAgent(trimmed);
        logTurn("ai", null);
      } else {
        // New report → classify (rules + history; AI only if unsure) → structured form.
        await startIntake(trimmed);
        logTurn("intake", null);
      }
    } catch (e) {
      addAIMessage({
        id: generateId("msg"),
        role: "assistant",
        content: e instanceof Error ? e.message : "Something went wrong. Try again.",
        timestamp: new Date().toISOString(),
        variant: "error",
      });
    }

    setIsProcessing(false);
    isProcessingRef.current = false;
  };

  /** Full Claude agent with tools (Momence, ticket history, workload). Costs tokens. */
  const runAgent = async (message: string) => {
    const { aiTranscript, setAiTranscript } = useAppStore.getState();
    const out = await api<{
      transcript: unknown[];
      reply: string;
      draft: AgentTicketDraft | null;
      trace: Array<{ name: string; summary: string; ok: boolean }>;
    }>("/api/ai/chat", { method: "POST", json: { history: aiTranscript, message } });
    setAiTranscript(out.transcript);
    addAIMessage({
      id: generateId("msg"),
      role: "assistant",
      content: out.reply || (out.draft ? "I've drafted a ticket - review it below." : "Done."),
      timestamp: new Date().toISOString(),
      variant: "default",
      source: "ai",
      tools: out.trace.length
        ? out.trace.map((t) => ({ name: t.summary, status: "complete" as const, result: t.ok ? undefined : "failed" }))
        : undefined,
    });
    if (out.draft) {
      addAIMessage({ id: generateId("msg"), role: "assistant", content: "", timestamp: new Date().toISOString(), variant: "draft", ticketDraft: out.draft, source: "ai" });
    }
  };

  /** "Ask AI instead" on a data answer: same question, full agent. */
  React.useEffect(() => {
    const onAsk = (e: Event) => {
      const question = (e as CustomEvent<string>).detail;
      if (!question || isProcessingRef.current) return;
      isProcessingRef.current = true;
      setIsProcessing(true);
      runAgent(question)
        .then(() => logTurn("ai", "Asked AI instead", true))
        .catch((err) =>
          addAIMessage({ id: generateId("msg"), role: "assistant", content: err instanceof Error ? err.message : "Something went wrong.", timestamp: new Date().toISOString(), variant: "error" }),
        )
        .finally(() => {
          setIsProcessing(false);
          isProcessingRef.current = false;
        });
    };
    window.addEventListener("iris:ask-ai", onAsk);
    return () => window.removeEventListener("iris:ask-ai", onAsk);
  });

  /** What the attached photos show, in words. Each file is read once; files that can't be read are still attached. */
  const readPhotos = async (): Promise<string> => {
    const files = useAppStore.getState().pendingFiles.filter((f) => /^image\/|pdf$/.test(f.type) && !photosRead.current.has(f)).slice(0, 3);
    const said = await Promise.all(
      files.map(async (f) => {
        photosRead.current.add(f);
        const body = new FormData();
        body.append("file", f, f.name);
        const r = await api<{ outcome: string; text?: string }>("/api/intake/photo", { method: "POST", body }).catch(() => null);
        return r?.outcome === "read" ? r.text ?? "" : "";
      }),
    );
    return said.filter(Boolean).join("\n");
  };

  /** A photo with no words: describe it, then treat that as the report (or as more detail for the open one). */
  const reportFromPhotos = async () => {
    const shown = await readPhotos();
    if (!shown) {
      addAIMessage({
        id: generateId("msg"), role: "assistant", timestamp: new Date().toISOString(), variant: "default", source: "rules", rule: "Photo not readable",
        content: "I couldn't tell the issue from that file. Add a line about what's wrong and I'll attach it to the ticket.",
      });
      return;
    }
    const open = [...useAppStore.getState().aiMessages].reverse().find((m) => m.intake && !m.intake.done);
    if (open?.intake && (await addDetailsToIntake(open.id, open.intake, `Photo shows: ${shown}`))) return;
    await startIntake(`Photo shows: ${shown}`);
    logTurn("intake", null);
  };

  /** Classify a new report and open the review card. */
  const startIntake = async (typed: string) => {
    const shown = await readPhotos();
    const text = shown ? `${typed}\nPhoto shows: ${shown}` : typed;
    const r = await api<ClassifyResponse>("/api/intake/classify", { method: "POST", json: { text } });
    // A best guess the reporter can change beats sending them off to a list of categories.
    const top = r.confident || r.bestGuess ? r.candidates[0] : undefined;
    const f = r.fields ?? {};
    const intake = intakeFromClassify(text, r);
    const lead = top
      ? `${r.confident ? "Got it - this looks like" : "My best guess is"} **${issueTypeFor(top.category, top.subcategory)?.label ?? top.subcategory ?? top.category}**${f.studioCode ? ` at ${STUDIO_MAP[f.studioCode]?.name ?? f.studioCode}` : ""}. ` +
        (() => {
          const miss = missingRequired(intake);
          const unsure = r.confident ? "" : "If that's not right, tap Edit to change it. ";
          if (!miss.length) return `${unsure}Check it and create the ticket.`;
          return `${unsure}I just need ${miss.length === 1 ? "one more thing" : `${miss.length} more things`}.`;
        })()
      : r.question
        ? r.question
        : "I couldn't tell what kind of issue this is. Pick the closest type below, or add a bit more detail.";
    if (r.aiNotice) toast.warning(r.aiNotice, { duration: 8000 });
    addAIMessage({
      id: generateId("msg"),
      role: "assistant",
      content: r.aiNotice ? `${lead}\n\n**Note:** ${r.aiNotice}` : lead,
      timestamp: new Date().toISOString(),
      variant: "intake",
      intake,
      source: r.source,
      rule: r.source === "rules" ? "Classified from your message + similar tickets" : undefined,
    });
  };

  /** Extra details typed while a form is open: fill empty fields (no AI). */
  const addDetailsToIntake = async (messageId: string, state: IntakeState, text: string, mode: "open" | "reopen" = "open") => {
    const correcting = CORRECTION.test(text);
    // A clearly different issue starts a new report instead of being merged.
    const alone = await api<ClassifyResponse>("/api/intake/classify", { method: "POST", json: { text, allowAi: false } });
    const own = alone.confident ? alone.candidates[0] : undefined;
    if (!correcting && own && state.category && own.category !== state.category && text.split(/\s+/).length >= 5) return false;
    // Only re-read the whole report when it still has no category; otherwise the new text is enough.
    const r = state.category
      ? alone
      : await api<ClassifyResponse>("/api/intake/classify", { method: "POST", json: { text: `${state.text}\n${text}`, allowAi: false } });
    const f = r.fields ?? {};
    const top = r.confident || r.bestGuess ? r.candidates[0] : undefined;
    // A correction replaces what's there; plain extra detail only fills gaps.
    const pick = <T,>(cur: T | null | undefined, found: T | undefined): T | null => (correcting ? found ?? cur : cur ?? found) ?? null;
    const said = correcting || /\bp[0-3]\b/i.test(text) ? PRIORITY_WORDS.find(([re]) => re.test(text))?.[1] : undefined;
    const typed = detailsFromText(text);
    const kept = Object.fromEntries(Object.entries(state.details ?? {}).filter(([, v]) => v));
    const next: IntakeState = {
      ...state,
      done: false,
      text: `${state.text}\n${text}`,
      details: correcting ? { ...kept, ...typed } : { ...typed, ...kept },
      studioCode: pick(state.studioCode, f.studioCode),
      area: correcting && f.studioCode && f.studioCode !== state.studioCode ? f.area ?? null : pick(state.area, f.area),
      when: pick(state.when, f.when),
      classFormat: state.classFormat ?? f.classFormat ?? null,
      trainerNameHint: state.trainerNameHint ?? f.trainerName ?? null,
      priority: said ?? (f.urgent && state.prioritySuggested ? f.urgent : state.priority),
      prioritySuggested: said ? false : state.prioritySuggested,
      ...(state.category || !top ? {} : { category: top.category, subcategory: top.subcategory, department: top.department, routing: r.routing ?? null }),
      suggestions: state.category ? state.suggestions : r.candidates.map((c) => ({ category: c.category, subcategory: c.subcategory })),
    };
    useAppStore.getState().updateAIMessage(messageId, { intake: next });
    const changed = [
      !state.category && next.category && `category → ${next.subcategory ?? next.category}`,
      next.studioCode && next.studioCode !== state.studioCode && `studio → ${STUDIO_MAP[next.studioCode]?.name ?? next.studioCode}`,
      next.when && next.when !== state.when && `when → ${next.when}`,
      next.priority !== state.priority && `priority → ${next.priority}`,
    ].filter(Boolean);
    addAIMessage({
      id: generateId("msg"),
      role: "assistant",
      content:
        (changed.length ? `Updated the report: ${changed.join(", ")}.` : "Added that to the description.") +
        (mode === "reopen" ? " I've reopened the form above - check it, then review the ticket again." : ""),
      timestamp: new Date().toISOString(),
      variant: "default",
      source: "rules",
      rule: "Form update",
    });
    return true;
  };

  /** Form submitted → show the draft for confirmation (no AI). */
  const submitIntake = (draft: AgentTicketDraft, intakeMessageId: string) => {
    addAIMessage({ intakeMessageId, id: generateId("msg"), role: "assistant", content: "", timestamp: new Date().toISOString(), variant: "draft", ticketDraft: draft, source: "rules", rule: "Built from the form" });
  };

  /** Review card → ticket, in one step. */
  const createFromIntake = async (draft: AgentTicketDraft, intakeMessageId: string) => Boolean(await createAgentDraft(intakeMessageId, draft));

  /** User chose AI investigation for this report. */
  const askAiAbout = async (state: IntakeState) => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    setIsProcessing(true);
    const details = [
      state.text,
      state.category && `Category: ${state.category}${state.subcategory ? ` › ${state.subcategory}` : ""}`,
      state.studioCode && `Studio: ${state.studioCode}`,
      state.member && `Member: ${state.member.name} (${state.member.id})`,
      state.session && `Class: ${state.session.name} ${state.session.subtitle ?? ""} (${state.session.id})`,
      state.trainer && `Trainer: ${state.trainer.name}`,
      state.when && `When: ${state.when}`,
      `Priority so far: ${state.priority}`,
    ].filter(Boolean).join("\n");
    try {
      await runAgent(`Please investigate this report and draft the ticket:\n${details}`);
    } catch (e) {
      addAIMessage({ id: generateId("msg"), role: "assistant", content: e instanceof Error ? e.message : "Something went wrong.", timestamp: new Date().toISOString(), variant: "error" });
    }
    setIsProcessing(false);
    isProcessingRef.current = false;
  };

  const handleButtonClick = (value: string, label: string) => {
    handleSend(label);
  };

  const handleExportChat = (format: ExportFormat) => {
    const meta: ExportMeta = {
      user: currentUser.name,
      exportedAt: new Date().toISOString(),
      messageCount: aiMessages.length,
    };
    exportAndSave(aiMessages, meta, format);
  };

  const [copyStatus, setCopyStatus] = React.useState<"idle" | "ok" | "err">("idle");
  const handleCopyChat = async (format: ExportFormat) => {
    const meta: ExportMeta = {
      user: currentUser.name,
      exportedAt: new Date().toISOString(),
      messageCount: aiMessages.length,
    };
    const ok = await copyChatToClipboard(aiMessages, meta, format);
    setCopyStatus(ok ? "ok" : "err");
    setTimeout(() => setCopyStatus("idle"), 1800);
  };

  // Per-message copy handler - bubbles the copy state up so the button can
  // show a transient "Copied!" check mark.
  const handleMessageCopy = async (
    msg: AIMessage,
    format: ExportFormat,
    setMsgState: (s: "idle" | "ok" | "err") => void,
  ) => {
    const ok = await copySingleMessage(msg, format);
    setMsgState(ok ? "ok" : "err");
    setTimeout(() => setMsgState("idle"), 1800);
  };

  const handleReset = () => {
    // Clear everything in one go - no setTimeout, no manual welcome message
    // The useEffect on mount won't re-run, so we add the welcome directly here
    isProcessingRef.current = false;
    clearAIChat();
    setConversationState(createInitialState());
    // Add fresh welcome message directly (not via useEffect or setTimeout)
    const welcome = buildWelcome(currentUser);
    addAIMessage({
      id: generateId("msg"),
      role: "assistant",
      content: welcome.content,
      timestamp: new Date().toISOString(),
      variant: "default",
      buttons: welcome.buttons,
    });
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Main Chat Area */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Chat Header */}
        <div className="h-12 border-b border-border flex items-center px-3 sm:px-5 gap-2 sm:gap-3 shrink-0 bg-background min-w-0">
          <div className="relative shrink-0">
            <IrisAvatar size={34} className="shadow-[0_4px_14px_-4px_var(--primary)]" />
            <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-background" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold flex items-center gap-2 whitespace-nowrap">
              IRIS Assistant
              <span className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
                <span className="iris-live-dot" />
                Online
              </span>
            </div>
            <div className="text-[10px] text-muted-foreground truncate">
              Claude · live Momence & ticket data
            </div>
          </div>

          {/* Copy chat - dropdown with multiple formats */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] shrink-0" disabled={aiMessages.length === 0}>
                {copyStatus === "ok" ? (
                  <><Check className="w-3 h-3 mr-1 text-emerald-500" /> Copied</>
                ) : copyStatus === "err" ? (
                  <><AlertTriangle className="w-3 h-3 mr-1 text-amber-500" /> Failed</>
                ) : (
                  <><Copy className="w-3 h-3 sm:mr-1" /> <span className="hidden sm:inline">Copy</span> <ChevronDown className="w-2.5 h-2.5 ml-0.5 opacity-60" /></>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Copy chat to clipboard
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {EXPORT_FORMATS.filter((f) => f.value !== "html").map((f) => (
                <DropdownMenuItem
                  key={f.value}
                  onClick={() => handleCopyChat(f.value)}
                  className="text-[12px] flex items-start gap-2 py-2"
                >
                  {f.value === "txt" && <Hash className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "md" && <FileText className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "json" && <FileJson className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "csv" && <FileSpreadsheet className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{f.label}</div>
                    <div className="text-[10px] text-muted-foreground">{f.description}</div>
                  </div>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Export chat - dropdown with multiple formats (download / print) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] shrink-0" disabled={aiMessages.length === 0}>
                <Download className="w-3 h-3 sm:mr-1" /> <span className="hidden sm:inline">Export</span> <ChevronDown className="w-2.5 h-2.5 ml-0.5 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Export chat as file
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {EXPORT_FORMATS.map((f) => (
                <DropdownMenuItem
                  key={f.value}
                  onClick={() => handleExportChat(f.value)}
                  className="text-[12px] flex items-start gap-2 py-2"
                >
                  {f.value === "txt" && <Hash className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "md" && <FileText className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "json" && <FileJson className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "html" && <Printer className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  {f.value === "csv" && <FileSpreadsheet className="w-3 h-3 mt-0.5 text-muted-foreground" />}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{f.label}</div>
                    <div className="text-[10px] text-muted-foreground">{f.description}</div>
                  </div>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="ghost"
            size="sm"
            aria-label="Clear chat"
            className="h-7 px-2 shrink-0 text-[11px] text-rose-600 hover:text-rose-700 hover:bg-rose-500/5"
            onClick={() => { if (aiMessages.length <= 1 || window.confirm("Clear this chat? Drafts that weren't approved will be lost.")) handleReset(); }}
          >
            <Trash2 className="w-3 h-3 sm:mr-1" />
            <span className="hidden sm:inline">Clear chat</span>
          </Button>
        </div>

        {/* Context Bar - highlights fields as they're identified */}

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          <div className="max-w-5xl mx-auto px-5 py-5 space-y-3">
            {aiMessages.map((msg, idx) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                onButtonClick={handleButtonClick}
                onCopyMessage={handleMessageCopy}
                isLast={idx === aiMessages.length - 1}
                onIntakeCreate={createFromIntake}
                onIntakeSubmit={submitIntake}
                onIntakeAskAi={askAiAbout}
              />
            ))}
            {isProcessing && <ThinkingIndicator />}
            <div className="h-4" />
          </div>
        </div>

        {/* Input */}
        <div className="border-t border-border bg-background p-4 shrink-0">
          <div className="max-w-5xl mx-auto">
            {/* Momence hint - shown when the latest question expects a Momence
                search. Encourages the user to use the search field above
                instead of typing free-text into the regular input. */}
            {(() => {
              const lastQuestion = [...aiMessages].reverse().find(
                (m) => m.role === "assistant" && m.isQuestion,
              );
              const momenceType =
                lastQuestion?.inputType === "momence_member" ? "member" :
                lastQuestion?.inputType === "momence_session" ? "session" :
                lastQuestion?.inputType === "momence_trainer" ? "trainer" : null;
              if (!momenceType) return null;
              return (
                <div className="mb-2 px-2 py-1.5 rounded-md bg-violet-500/5 border border-violet-500/20 text-[10px] text-violet-600 dark:text-violet-400 flex items-center gap-1.5">
                  <Lightbulb className="w-3 h-3 shrink-0" />
                  Tip: use the {momenceType} search field above to pick a verified {momenceType} from Momence.
                  Typing here won't verify against Momence records.
                </div>
              );
            })()}
            <ContextBar state={conversationState} draft={input} intake={[...aiMessages].reverse().find((m) => m.intake && !m.intake.done)?.intake} />
            {pendingFiles.length > 0 && (
              <div className="mb-2 flex items-center gap-2 flex-wrap">
                <FileChips files={pendingFiles} onRemove={(i) => setPendingFiles(pendingFiles.filter((_, x) => x !== i))} />
                <span className="text-[11px] text-muted-foreground">Send it as is, or add a line. It&apos;s attached to the ticket too.</span>
              </div>
            )}
            <div
              data-tour="ai-input"
              onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
              onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void picker.add(e.dataTransfer.files); } }}
              className="flex items-end gap-1.5 p-1.5 bg-card border border-border rounded-xl focus-within:border-primary/40 transition-colors">
              {picker.input}
              <Button variant="ghost" size="icon" type="button" className="h-8 w-8 shrink-0 rounded-lg" aria-label="Attach a photo, PDF or video" title="Attach a photo, PDF or video" onClick={picker.open}>
                <Paperclip className="w-3.5 h-3.5" />
              </Button>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  // A pasted screenshot becomes an attachment; copied text still pastes as text.
                  if (e.clipboardData.files.length && !e.clipboardData.getData("text/plain")) { e.preventDefault(); void picker.add(e.clipboardData.files); }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend(input);
                  }
                }}
                placeholder={
                  conversationState.stage === "collecting"
                    ? "Type your answer..."
                    : conversationState.stage === "ready"
                    ? "Ask a follow-up..."
                    : "What happened? Type, speak, paste, or add a photo"
                }
                rows={1}
                className="flex-1 resize-none bg-transparent border-0 outline-none text-[13px] py-1.5 px-1 max-h-32 placeholder:text-muted-foreground placeholder:whitespace-nowrap placeholder:overflow-hidden placeholder:text-ellipsis"
                style={{ minHeight: "32px" }}
              />
              <Button
                variant="ghost"
                size="icon"
                type="button"
                title={dictation.listening ? "Stop voice typing" : "Speak your issue"}
                aria-pressed={dictation.listening}
                className={cn("h-8 w-8 shrink-0 rounded-lg", dictation.listening && "bg-red-500/15 text-red-600 animate-pulse")}
                onClick={() => (dictation.listening ? dictation.stop() : dictation.start(input))}
                disabled={isProcessing}
              >
                <Mic className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="icon"
                className="h-8 w-8 shrink-0 rounded-lg"
                onClick={() => handleSend(input)}
                aria-label="Send"
                disabled={(!input.trim() && !pendingFiles.length) || isProcessing}
              >
                {isProcessing ? <IrisLoader size="sm" /> : <Send className="w-3.5 h-3.5" />}
              </Button>
            </div>
            <div className="flex items-center justify-between mt-2 px-1">
              <div className="text-[9px] text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="w-2.5 h-2.5" />
                Protected · Audited
              </div>
              <div className="text-[9px] text-muted-foreground flex items-center gap-0.5">
                <CornerDownLeft className="w-2.5 h-2.5" />
                Enter to send
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sidebar - Conversation Intelligence */}
      <div className="w-72 border-l border-border hidden lg:flex flex-col bg-sidebar">
        <ConversationIntelligencePanel state={conversationState} onSend={handleSend} />
        <AIUsageFooter refreshKey={aiMessages.length} />
      </div>

    </div>
  );
}

function ThinkingIndicator() {
  return (
    <div className="flex gap-2.5 iris-fade-in">
      <IrisAvatar size={30} thinking />
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold">IRIS</span>
        <div className="bg-card border border-border rounded-xl rounded-tl-sm px-3.5 py-3">
          <IrisLoader size="sm" label="Investigating" />
        </div>
      </div>
    </div>
  );
}

