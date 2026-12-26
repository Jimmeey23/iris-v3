"use client";

import * as React from "react";
import { TrainerAvatar } from "@/components/iris/trainer-photo";
import { useVisibleInterval } from "@/lib/iris/use-visible-interval";
import { useAppStore, AIMessage } from "@/lib/iris/store";
import { createInitialState, type ConversationState } from "@/lib/iris/conversation-engine";
import { MomenceSearchField, MomenceEntity } from "@/components/iris/momence-search-field";
import { IrisLoader } from "@/components/iris/iris-loader";
import { cn } from "@/lib/utils";
import { STUDIOS, EMPLOYEES } from "@/lib/iris/types";
import { generateId, getInitials, getAvatarColor } from "@/lib/iris/utils";
import {
  Sparkles,
  Send,
  Paperclip,
  Mic,
  Brain,
  Cpu,
  Search,
  CheckCircle2,
  Loader2,
  ArrowRight,
  Trash2,
  Ticket as TicketIcon,
  User,
  Building2,
  Zap,
  ShieldCheck,
  AlertTriangle,
  Lightbulb,
  ChevronRight,
  Wand2,
  RefreshCw,
  Activity,
  Target,
  Clock,
  TrendingUp,
  Plus,
  ArrowDown,
  Square,
  Slash,
  RotateCcw,
  X,
  CornerDownLeft,
  Cog,
  Layers,
  Edit2,
  FileText,
  Download,
  Copy,
  ChevronDown,
  Printer,
  FileJson,
  FileSpreadsheet,
  Hash,
  Check,
  CreditCard,
  Calendar,
  Users,
  History as HistoryIcon,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { IrisAvatar } from "@/components/iris/iris-avatar";
import { Button } from "@/components/ui/button";
import { api, ticketsApi } from "@/lib/iris/live-data";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import type { AgentTicketDraft } from "@/lib/iris/store";
import { routeDeterministic } from "@/lib/iris/intent-router";
import type { IntakeState, IntakeTaxonomy } from "@/lib/iris/store";
import { DuplicatePrompt, joinTicket, useDuplicates } from "@/components/iris/duplicate-prompt";
import { IntakeCard, draftFromIntake, missingRequired } from "@/components/iris/intake-card";
import { slaPreview } from "@/lib/iris/sla-display";
import { uploadAttachments } from "@/lib/iris/attachments";
import { FileChips, useFilePicker } from "@/components/iris/attachment-picker";
import { archiveChat, clearRecentChats, openRecentChat, recentChats, restoreSavedChat, saveChat, type RecentChat } from "@/lib/iris/chat-persist";
import { greeting, type Starter } from "@/lib/iris/chat-starters";
import { handoverNote, matchCommands, planMyDay, type ChatCommand } from "@/lib/iris/chat-commands";
import { classifyQuestion } from "@/lib/iris/answer-intents";
import { matchStudio } from "@/lib/iris/aliases";
import { trainersNamed } from "@/lib/iris/trainer-routing";
import { ShuffleButton, StarterButton, chatContext, noteSeen, readSeen, shortStudio, useStarters } from "@/components/iris/chat-starters";
import { CommandMenu, ModePicker, StudioPicker } from "@/components/iris/chat-controls";

type ClassifyResponse = {
  candidates: Array<{ category: string; subcategory: string | null; department: string | null; priority: "P0" | "P1" | "P2" | "P3" }>;
  confident: boolean;
  /** Not certain, but good enough to start the card from. */
  bestGuess?: boolean;
  taxonomy: IntakeTaxonomy;
  fields?: { studioCode?: string; area?: string; when?: string; classFormat?: string; trainerName?: string; clientName?: string; title?: string; summary?: string; memberEmail?: string; memberPhone?: string; urgent?: "P0" | "P1"; answers?: Record<string, string>; aiFields?: import("@/lib/iris/intake-schema").AiFields };
  question?: string | null;
  routing?: import("@/lib/iris/store").IntakeRouting | null;
  source: "rules" | "ai";
  /** Set when a new report was sorted by keywords because AI was unavailable. */
  aiNotice?: string;
};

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
    /^(why|how (many|often|come|do|does|to|can|should|would|long)|what (do|should|can) (i|we)|has |have |did |does |is there|are there|was there|what (happened|is the status|caused)|who (handled|resolved)|can you (check|investigate|find|look into|compare|summari)|investigate|analy[sz]e|compare|summari[sz]e|any (similar|previous|past))/.test(t) ||
    (/\?$/.test(t) && t.split(/\s+/).length > 3 && /\b(before|again|similar|history|pattern|trend|usually|recurring|last time)\b/.test(t))
  );
}
import { PRIORITY_CONFIG, DEPT_MAP, STUDIO_MAP, EMPLOYEE_MAP } from "@/lib/iris/types";
import { toast } from "sonner";
import { useDictation } from "@/components/iris/use-dictation";
import { detectLiveContext } from "@/lib/iris/chat-welcome";
import { detailsFromText, memberLines } from "@/lib/iris/intake-details";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  exportAndSave,
  copyChatToClipboard,
  copySingleMessage,
  EXPORT_FORMATS,
  ExportFormat,
  ExportMeta,
} from "@/lib/iris/chat-export";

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
  /** The turn being worked on, so it can be stopped. Replaced by the next one. */
  const turnRef = React.useRef<AbortController | null>(null);
  const [canStop, setCanStop] = React.useState(false);
  const chatMode = useAppStore((s) => s.chatMode);
  const chatStudio = useAppStore((s) => s.chatStudio);
  const manages = currentUser.tier !== "executive";
  const fresh = !aiMessages.some((m) => m.role === "user");
  const starters = useStarters(8, fresh && !input.trim());

  /** A new opening line every time, worked out from what this person has on. */
  const addWelcome = () => {
    const text = greeting(chatContext(), readSeen("greeting")[0] ?? null);
    noteSeen("greeting", [text], 1);
    addAIMessage({ id: generateId("msg"), role: "assistant", content: text, timestamp: new Date().toISOString(), variant: "default", welcome: true });
  };

  // Initialize with welcome message ONCE on mount only
  // Using a ref guard + empty dep array ensures it never duplicates
  React.useEffect(() => {
    // Only add welcome if truly empty (fresh mount or after clear)
    if (restoreSavedChat()) {
      setHasInitialized(true);
      return;
    }
    // Back on this screen without having said anything: greet again with what's true now.
    const cur = useAppStore.getState().aiMessages;
    if (cur.length === 1 && cur[0].welcome) useAppStore.getState().restoreChat([], []);
    if (cur.length <= 1 && !cur.some((m) => !m.welcome) && !hasInitialized) {
      addWelcome();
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
    const signal = turnRef.current?.signal;
    // Counts and history can be narrowed to the studio picked below the box.
    const narrows = chatStudio && !matchStudio(message) && ["stats", "history", "equipment"].includes(classifyQuestion(message, STUDIOS)?.kind ?? "");
    const r = await api<{ answered: boolean; content?: string; rule?: string }>("/api/ai/answer", {
      method: "POST",
      signal,
      json: { message: narrows ? `${message.replace(/[?.!\s]+$/, "")} at ${shortStudio(chatStudio)}?` : message },
    }).catch(() => ({ answered: false }) as { answered: boolean; content?: string; rule?: string });
    signal?.throwIfAborted();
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

  /** Marks the start of a turn. Everything it does checks this signal, so Stop and New chat both end it. */
  const beginTurn = (stoppable = true) => {
    isProcessingRef.current = true;
    setIsProcessing(true);
    setCanStop(stoppable);
    return (turnRef.current = new AbortController());
  };
  const endTurn = (turn: AbortController) => {
    if (turnRef.current !== turn) return; // a new chat has started since
    turnRef.current = null;
    isProcessingRef.current = false;
    setIsProcessing(false);
    setCanStop(false);
  };
  const failTurn = (turn: AbortController, e: unknown, retry?: string) => {
    if (turnRef.current !== turn) return;
    const stopped = turn.signal.aborted;
    addAIMessage({
      id: generateId("msg"), role: "assistant", timestamp: new Date().toISOString(), source: "rules", retry,
      variant: stopped ? "info" : "error",
      content: stopped ? "Stopped." : e instanceof Error ? e.message : "Something went wrong. Try again.",
    });
  };

  const handleSend = async (text: string, as?: "auto") => {
    const mode = as ?? chatMode;
    dictation.stop();
    const trimmed = text.trim();
    const files = useAppStore.getState().pendingFiles;
    // A photo on its own is a report too.
    const photoOnly = !trimmed && files.length > 0;
    // Use BOTH the ref (synchronous, prevents race) AND state (for UI feedback)
    if ((!trimmed && !photoOnly) || isProcessingRef.current) return;
    const turn = beginTurn(photoOnly);
    setInput("");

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
        failTurn(turn, e);
      }
      endTurn(turn);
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
      endTurn(turn);
      return;
    }
    // Told it's a report: only a "yes" to the waiting draft is anything else.
    const ruled = mode === "report" && !(pendingDraft && CONFIRM.test(trimmed)) ? null : await routeDeterministic(trimmed, {
      user: currentUser,
      pendingDraft: pendingDraft?.ticketDraft ?? null,
      studioCode: chatStudio,
      fetchJson: (url) => api(url, { signal: turn.signal }),
    }).catch(() => null);
    if (turnRef.current !== turn) return; // a new chat was started meanwhile
    if (ruled) {
      if (ruled.action === "create_draft" && pendingDraft?.ticketDraft) {
        const needs = pendingDraft.ticketDraft.needs ?? [];
        const t = needs.length ? null : await createAgentDraft(pendingDraft.id, pendingDraft.ticketDraft);
        ruled.content = needs.length ? `The draft is ready, but I can't raise it yet. I still need: ${needs.join(", ").toLowerCase()}.` : t ? `Created **${t.ticketId}**. You'll find it under All Tickets.` : "I couldn't create the ticket - see the error above and try again.";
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
      endTurn(turn);
      return;
    }

    setCanStop(true);
    const asks = mode === "ask" || (mode === "auto" && looksLikeQuestion(trimmed));
    try {
      // A form is open and the user typed more details → fold them in (no AI).
      const msgs = useAppStore.getState().aiMessages;
      const openIntake = [...msgs].reverse().find((m) => m.intake && !m.intake.done);
      // A draft is waiting and nothing newer is open: what they type is about that draft.
      const draftIsLatest = pendingDraft && (!openIntake || msgs.indexOf(pendingDraft) > msgs.indexOf(openIntake));
      const draftIntake = draftIsLatest ? msgs.find((m) => m.id === pendingDraft.intakeMessageId)?.intake : undefined;
      if (draftIsLatest && draftIntake && !asks && (await addDetailsToIntake(pendingDraft.intakeMessageId!, { ...draftIntake, done: false }, trimmed, "reopen"))) {
        useAppStore.getState().updateAIMessage(pendingDraft.id, { discarded: true, superseded: true });
      } else if (draftIsLatest && !draftIntake && (CORRECTION.test(trimmed) || pendingDraft.ticketDraft?.needs?.length) && !asks) {
        // Drafted by the AI agent: it still has the conversation, so it redrafts.
        await runAgent(trimmed);
        logTurn("ai", null);
      } else if (openIntake?.intake && !asks && (await addDetailsToIntake(openIntake.id, openIntake.intake, trimmed))) {
        // folded into the open form
      } else if (mode !== "report" && (await answerFromData(trimmed))) {
        // Answered from IRIS data (equipment, counts, history, trainers, knowledge) - no AI.
      } else if (asks) {
        // Investigation / open question the data path couldn't answer → full agent.
        await runAgent(trimmed);
        logTurn("ai", null);
      } else {
        // New report → classify (rules + history; AI only if unsure) → structured form.
        await startIntake(trimmed);
        logTurn("intake", null);
      }
    } catch (e) {
      failTurn(turn, e, trimmed);
    }
    endTurn(turn);
  };

  /** Full Claude agent with tools (Momence, ticket history, workload). Costs tokens. */
  const runAgent = async (message: string) => {
    const { aiTranscript, setAiTranscript } = useAppStore.getState();
    const signal = turnRef.current?.signal;
    if (chatStudio && !matchStudio(message)) message += `\n(Studio: ${shortStudio(chatStudio)})`;
    const out = await api<{
      transcript: unknown[];
      reply: string;
      draft: AgentTicketDraft | null;
      trace: Array<{ name: string; summary: string; ok: boolean }>;
    }>("/api/ai/chat", { method: "POST", signal, json: { history: aiTranscript, message } });
    signal?.throwIfAborted();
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
      const turn = beginTurn();
      runAgent(question)
        .then(() => logTurn("ai", "Asked AI instead", true))
        .catch((err) => failTurn(turn, err))
        .finally(() => endTurn(turn));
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
    const signal = turnRef.current?.signal;
    // Only for sorting and routing; the ticket keeps the words as typed.
    const where = chatStudio && !matchStudio(text) ? `\nStudio: ${shortStudio(chatStudio)}` : "";
    const r = await api<ClassifyResponse>("/api/intake/classify", { method: "POST", signal, json: { text: text + where } });
    signal?.throwIfAborted();
    // A best guess the reporter can change beats sending them off to a list of categories.
    const top = r.confident || r.bestGuess ? r.candidates[0] : undefined;
    const f = r.fields ?? {};
    const intake: IntakeState = {
      text,
      // Pasted emails/chats/notes: the AI's clean write-up leads the ticket, the raw text follows.
      summary: f.summary
        ? [f.summary, [f.memberEmail && `Member email: ${f.memberEmail}`, f.memberPhone && `Member phone: ${f.memberPhone}`].filter(Boolean).join(" · ")]
            .filter(Boolean)
            .join("\n")
        : null,
      category: top?.category ?? null,
      subcategory: top?.subcategory ?? null,
      department: top?.department ?? null,
      // History can over-rate a category (e.g. bikes); only explicit urgency signals justify P0.
      // History votes can over-rate a category (e.g. bikes) so they never set P0 alone; the AI reads the report itself.
      priority: f.urgent ?? (top?.priority === "P0" && r.source !== "ai" ? "P1" : top?.priority) ?? "P2",
      prioritySuggested: !f.urgent,
      studioCode: f.studioCode ?? (where ? chatStudio : null),
      area: f.area ?? null,
      when: f.when ?? null,
      classFormat: f.classFormat ?? null,
      title: f.title ?? null,
      member: null,
      session: null,
      trainer: null,
      clientNameHint: f.clientName ?? null,
      trainerNameHint: f.trainerName ?? null,
      suggestions: r.candidates.map((c) => ({ category: c.category, subcategory: c.subcategory })),
      taxonomy: r.taxonomy,
      detectedBy: r.source,
      routing: top ? r.routing ?? null : null,
      done: false,
      // AI answers win over the regex guesses; both only pre-fill, the reporter can edit.
      details: { ...detailsFromText(text), ...(f.answers ?? {}) },
      memberSnapshot: null,
      aiFields: f.aiFields ?? null,
    };
    const lead = top
      ? `${r.confident ? "Got it - this looks like" : "My best guess is"} **${top.subcategory ?? top.category}**${intake.studioCode ? ` at ${STUDIO_MAP[intake.studioCode]?.name ?? intake.studioCode}` : ""}. ` +
        (() => {
          const miss = missingRequired(intake);
          const unsure = r.confident ? "" : "If that's not right, tap Edit to change it. ";
          if (!miss.length) return `${unsure}Check it and create the ticket.`;
          return `${unsure}I just need ${miss.length === 1 ? "one more thing" : `${miss.length} more things`}.`;
        })()
      : r.question
        ? r.question
        : "I couldn't tell what kind of issue this is. Pick the closest category below, or add a bit more detail.";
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
    const turn = beginTurn();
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
      failTurn(turn, e);
    }
    endTurn(turn);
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

  /** Ends whatever is running, so a late reply can't land in another chat. */
  const dropTurn = () => {
    const turn = turnRef.current;
    turnRef.current = null;
    turn?.abort();
    isProcessingRef.current = false;
    setIsProcessing(false);
    setCanStop(false);
  };
  const newChat = () => {
    dropTurn();
    archiveChat();
    clearAIChat();
    setConversationState(createInitialState());
    setInput("");
    addWelcome();
    starters.shuffle();
    inputRef.current?.focus();
  };
  const [recents, setRecents] = React.useState<RecentChat[]>([]);

  // Notes written from ticket data on this device: instant, no tokens.
  const writeNote = (id: "plan" | "handover") => {
    if (isProcessingRef.current) return;
    const c = chatContext();
    const at = new Date().toISOString();
    const studio = chatStudio ?? (c.studios.length === 1 || !manages ? c.studios[0] ?? null : null);
    const staff = EMPLOYEES.map((e) => ({ id: e.id, name: e.name, departmentCode: e.departmentCode }));
    const [ask, content] =
      id === "plan"
        ? ["Plan my day", planMyDay(c.today)]
        : [
            `Handover note${studio ? ` for ${shortStudio(studio)}` : ""}`,
            handoverNote(ALL_TICKETS, {
              studio,
              studioName: studio ? shortStudio(studio) : "all studios",
              ownerName: c.ownerName,
              aboutTrainer: (t) => t.departmentCode === "TRN" || Boolean(t.departmentCodes?.includes("TRN")) || /trainer|instructor/i.test(`${t.category} ${t.subcategory ?? ""} ${t.title}`) || trainersNamed(t.title, staff).length > 0,
            }),
          ];
    addAIMessage({ id: generateId("msg"), role: "user", content: ask, timestamp: at });
    addAIMessage({ id: generateId("msg"), role: "assistant", content, timestamp: at, variant: "default", source: "rules", rule: id === "plan" ? "Your Today list" : "Ticket data, trainer tickets left out" });
    const { aiTranscript, setAiTranscript } = useAppStore.getState();
    setAiTranscript([...aiTranscript, { role: "user", content: ask }, { role: "assistant", content: [{ type: "text", text: `[Answered automatically] ${content}` }] }]);
    logTurn("rules", ask.slice(0, 60));
  };

  const fillInput = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      el?.focus();
      el?.setSelectionRange(text.length, text.length);
    });
  };
  const runStarter = (s: Starter) => {
    if (!starters.settled()) return;
    const a = s.act;
    if (a.kind === "ticket") useAppStore.getState().openTicket(a.id, { update: true });
    else if (a.kind === "article") useAppStore.getState().openKnowledgeArticle(a.id);
    else if (a.kind === "fill") fillInput(a.text);
    else if (a.kind === "command") writeNote(a.id);
    else void handleSend(a.text, "auto");
  };

  // "/" shortcuts
  const [cmdAt, setCmdAt] = React.useState(0);
  const [cmdClosed, setCmdClosed] = React.useState(false);
  const commands = React.useMemo(() => matchCommands(input, manages), [input, manages]);
  const cmdOpen = input.startsWith("/") && !input.includes("\n") && !cmdClosed;
  React.useEffect(() => { setCmdAt(0); if (!input.startsWith("/")) setCmdClosed(false); }, [input]);
  const runCommand = (c: ChatCommand) => {
    setInput("");
    if (c.fill) fillInput(c.fill);
    else if (c.send) void handleSend(c.send, "auto");
    else if (c.id === "new") newChat();
    else if (c.id === "plan" || c.id === "handover") writeNote(c.id);
  };

  /** Send a failed message again in place of the failed attempt. */
  const retry = (m: AIMessage) => {
    if (!m.retry || isProcessingRef.current) return;
    const store = useAppStore.getState();
    const at = store.aiMessages.findIndex((x) => x.id === m.id);
    const asked = store.aiMessages.slice(0, at).findLastIndex((x) => x.role === "user");
    store.restoreChat(store.aiMessages.filter((_, i) => i !== at && i !== asked), store.aiTranscript as never[]);
    void handleSend(m.retry);
  };

  // The box grows with what's typed.
  React.useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const [scrolledUp, setScrolledUp] = React.useState(false);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) setScrolledUp(el.scrollHeight - el.scrollTop - el.clientHeight > 240);
  };
  // Not while a report or draft is waiting: that is the thing to finish.
  const finishing = aiMessages.some((m) => (m.intake && !m.intake.done) || (m.ticketDraft && !m.createdTicket && !m.discarded));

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
              <span className="hidden sm:flex text-[10px] font-medium text-muted-foreground items-center gap-1">
                <span className="iris-live-dot" />
                Online
              </span>
            </div>
            <div className="text-[10px] text-muted-foreground truncate">
              Claude · live Momence & ticket data
            </div>
          </div>
          <DropdownMenu onOpenChange={(open) => { if (open) setRecents(recentChats()); }}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="Recent chats" className="h-8 px-2 text-[12px] shrink-0">
                <HistoryIcon className="w-3.5 h-3.5 sm:mr-1" /><span className="hidden sm:inline">Recent</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">Earlier chats in this tab. Cleared when you sign out.</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {recents.length === 0 && <div className="px-2 py-3 text-[12px] text-muted-foreground">None yet. When you start a new chat, this one is kept here.</div>}
              {recents.map((c) => (
                <DropdownMenuItem key={c.id} className="py-2" onClick={() => { dropTurn(); openRecentChat(c.id); }}>
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium truncate">{c.title}</span>
                    <span className="block text-[11px] text-muted-foreground">{new Date(c.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {c.messages.length} messages</span>
                  </span>
                </DropdownMenuItem>
              ))}
              {recents.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-[12px] text-rose-600" onClick={clearRecentChats}><Trash2 className="w-3.5 h-3.5" />Delete all of these</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* Copy chat - dropdown with multiple formats */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="hidden sm:inline-flex h-8 px-2 text-[11px] shrink-0" disabled={aiMessages.length === 0}>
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
              <Button variant="ghost" size="sm" className="hidden sm:inline-flex h-8 px-2 text-[11px] shrink-0" disabled={aiMessages.length === 0}>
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

          <Button variant="outline" size="sm" aria-label="New chat" className="h-8 px-2.5 shrink-0 text-[12px]" onClick={newChat} disabled={fresh}>
            <Plus className="w-3.5 h-3.5 sm:mr-1" /><span className="hidden sm:inline">New chat</span>
          </Button>
        </div>

        {/* Context Bar - highlights fields as they're identified */}

        {/* Messages */}
        <div className="relative flex-1 min-h-0">
        <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto">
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
                onEdit={fillInput}
                onRetry={retry}
              />
            ))}
            {fresh && starters.list.length > 0 && (
              <div className="pl-10" {...starters.hold}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {starters.list.slice(0, 4).map((s) => <StarterButton key={s.id} starter={s} onPick={runStarter} />)}
                </div>
                <div className="mt-1.5 -ml-2"><ShuffleButton onClick={starters.shuffle} /></div>
              </div>
            )}
            {isProcessing && <ThinkingIndicator />}
            <div className="h-4" />
          </div>
        </div>
        {scrolledUp && (
          <button type="button" onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-popover text-[12px] font-medium shadow-md hover:bg-accent">
            <ArrowDown className="w-3.5 h-3.5" />Latest
          </button>
        )}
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
            {!fresh && !finishing && !isProcessing && !input && (
              <div className="mb-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none]" aria-label="Suggestions" {...starters.hold}>
                {starters.list.slice(0, 4).map((s) => <StarterButton key={s.id} compact starter={s} onPick={runStarter} />)}
              </div>
            )}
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
              className="relative p-1.5 bg-card border border-border rounded-xl focus-within:border-primary/40 transition-colors">
              {picker.input}
              {cmdOpen && <CommandMenu items={commands} active={Math.min(cmdAt, Math.max(0, commands.length - 1))} onHover={setCmdAt} onPick={runCommand} />}
              <textarea
                ref={inputRef}
                aria-label="Message IRIS"
                aria-controls={cmdOpen ? "iris-commands" : undefined}
                aria-activedescendant={cmdOpen && commands[cmdAt] ? `iris-cmd-${commands[cmdAt].id}` : undefined}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  // A pasted screenshot becomes an attachment; copied text still pastes as text.
                  if (e.clipboardData.files.length && !e.clipboardData.getData("text/plain")) { e.preventDefault(); void picker.add(e.clipboardData.files); }
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (cmdOpen && commands.length) {
                    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                    if (step) { e.preventDefault(); setCmdAt((cmdAt + step + commands.length) % commands.length); return; }
                    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); runCommand(commands[Math.min(cmdAt, commands.length - 1)]); return; }
                  }
                  if (cmdOpen && e.key === "Escape") { e.preventDefault(); setCmdClosed(true); return; }
                  if (e.key === "ArrowUp" && !input) {
                    const said = [...aiMessages].reverse().find((m) => m.role === "user");
                    if (said) { e.preventDefault(); fillInput(said.content); }
                    return;
                  }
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
                    : chatMode === "ask"
                    ? "Ask about tickets, members, classes or how to do something"
                    : "What happened? Type, speak, paste, or add a photo"
                }
                rows={1}
                className="block w-full resize-none bg-transparent border-0 !outline-none !shadow-none text-[13.5px] leading-relaxed py-1.5 px-2 placeholder:text-muted-foreground placeholder:whitespace-nowrap placeholder:overflow-hidden placeholder:text-ellipsis"
                style={{ minHeight: "34px" }}
              />
              <div className="flex items-center gap-1 mt-0.5">
              <Button variant="ghost" size="icon" type="button" className="h-8 w-8 shrink-0 rounded-lg" aria-label="Attach a photo, PDF or video" title="Attach a photo, PDF or video" onClick={picker.open}>
                <Paperclip className="w-3.5 h-3.5" />
              </Button>
              <Button variant="ghost" size="icon" type="button" className="h-8 w-8 shrink-0 rounded-lg" aria-label="Shortcuts" title="Shortcuts (type /)" onClick={() => { setCmdClosed(false); fillInput(cmdOpen ? "" : "/"); }}>
                <Slash className="w-3.5 h-3.5" />
              </Button>
              <ModePicker />
              <StudioPicker />
              <span className="flex-1" />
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
              {canStop ? (
                <Button size="icon" variant="outline" className="h-8 w-8 shrink-0 rounded-lg" onClick={() => turnRef.current?.abort()} aria-label="Stop" title="Stop">
                  <Square className="w-3 h-3 fill-current" />
                </Button>
              ) : (
                <Button size="icon" className="h-8 w-8 shrink-0 rounded-lg" onClick={() => handleSend(input)} aria-label="Send" title="Send (Enter)" disabled={(!input.trim() && !pendingFiles.length) || isProcessing}>
                  {isProcessing ? <IrisLoader size="sm" /> : <Send className="w-3.5 h-3.5" />}
                </Button>
              )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sidebar - Conversation Intelligence */}
      <div className="w-72 border-l border-border hidden lg:flex flex-col bg-sidebar">
        <AssistantPanel starters={starters.list.slice(4)} onPick={runStarter} onShuffle={starters.shuffle} hold={starters.hold} onPlan={() => writeNote("plan")} />
        <AIUsageFooter refreshKey={aiMessages.length} />
      </div>

    </div>
  );
}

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
function ContextBar({ state, draft, intake }: { state: ConversationState; draft: string; intake?: IntakeState }) {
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

/** Beside the chat: what needs this person now, and more to try. */
function AssistantPanel({ starters, onPick, onShuffle, hold, onPlan }: { starters: Starter[]; onPick: (s: Starter) => void; onShuffle: () => void; hold: React.HTMLAttributes<HTMLElement>; onPlan: () => void }) {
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
          <h2 className="text-[12.5px] font-semibold">Try next</h2>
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

function MessageBubble({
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

type UsageSummary = {
  model: string;
  priced: boolean;
  today: { tokens: number; billableTokens?: number; inputTokens: number; outputTokens: number; cachedTokens: number; costUsd: number; calls: number; myCostUsd: number };
  month: { tokens: number; costUsd: number };
  limits: { dailyTokens: number | null; monthlyBudgetUsd: number | null; alertPct: number };
  withoutAi?: { today: { answered: number; total: number }; month: { answered: number; total: number } };
};

const fmtUsd = (n: number) => (n === 0 ? "$0.00" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const fmtTokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString("en-IN");

/** Real Claude usage recorded from every assistant call (org-wide; IST day and month). */
function AIUsageFooter({ refreshKey }: { refreshKey: number }) {
  const [u, setU] = React.useState<UsageSummary | null>(null);
  const [error, setError] = React.useState(false);
  const [updatedAt, setUpdatedAt] = React.useState<number | null>(null);
  const [tick, setTick] = React.useState(0);

  // Live: refresh after every AI turn (refreshKey), every 30s, and when the tab regains focus.
  React.useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    let settled = false;
    // Abort defensively: some fetch wrappers (extensions, dev tooling) throw
    // synchronously from abort(), which React surfaces as a runtime error.
    const abort = (reason: string) => {
      if (settled || ac.signal.aborted) return;
      try { ac.abort(new DOMException(reason, "AbortError")); } catch { /* ignore */ }
    };
    const timeout = window.setTimeout(() => abort("usage request timed out"), 15_000);
    api<UsageSummary>("/api/ai/usage", { signal: ac.signal })
      .then((d) => {
        if (cancelled) return;
        setU(d);
        setError(false);
        setUpdatedAt(Date.now());
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => { settled = true; window.clearTimeout(timeout); });
    return () => {
      cancelled = true;
      abort("component unmounted");
      window.clearTimeout(timeout);
    };
  }, [refreshKey, tick]);
  // Refresh every 30s while visible; a hidden tab makes no requests and catches up on return.
  useVisibleInterval(() => setTick((t) => t + 1), 30_000);

  const dayPct = u?.limits.dailyTokens ? Math.min(100, ((u.today.billableTokens ?? u.today.tokens) / u.limits.dailyTokens) * 100) : null;
  const monthPct = u?.limits.monthlyBudgetUsd ? Math.min(100, (u.month.costUsd / u.limits.monthlyBudgetUsd) * 100) : null;
  const warn = (pct: number | null) => pct !== null && u !== null && pct >= u.limits.alertPct;

  return (
    <div className="p-3 border-t border-sidebar-border shrink-0">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
        <Zap className="w-3 h-3 text-amber-500" />
        AI usage today
        {u && <span className="ml-auto font-mono normal-case tracking-normal text-[9px]">{u.model}</span>}
      </div>
      {error && !u ? (
        <div className="text-[10px] text-muted-foreground flex items-center gap-2">
          Couldn&apos;t load usage.
          <button onClick={() => setTick((t) => t + 1)} className="text-primary hover:underline">Retry</button>
        </div>
      ) : !u ? (
        <div className="text-[10px] text-muted-foreground flex items-center gap-1.5">
          <Loader2 className="w-3 h-3 animate-spin" />
          Loading…
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[18px] font-semibold tabular-nums">{u.priced ? fmtUsd(u.today.costUsd) : "-"}</span>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {fmtTokens(u.today.tokens)} tokens · {u.today.calls} call{u.today.calls === 1 ? "" : "s"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-[9px] text-muted-foreground tabular-nums">
            <div>
              <div className="text-foreground font-medium text-[10px]">{fmtTokens(u.today.inputTokens)}</div>input
            </div>
            <div>
              <div className="text-foreground font-medium text-[10px]">{fmtTokens(u.today.cachedTokens)}</div>from cache
            </div>
            <div>
              <div className="text-foreground font-medium text-[10px]">{fmtTokens(u.today.outputTokens)}</div>output
            </div>
          </div>
          {dayPct !== null && (
            <div>
              <div className="h-1 rounded-full bg-muted overflow-hidden">
                <div
                  className={cn("h-full transition-all duration-500", warn(dayPct) ? "bg-rose-500" : "bg-gradient-to-r from-violet-500 to-indigo-500")}
                  style={{ width: `${dayPct}%` }}
                />
              </div>
              <div className="text-[9px] text-muted-foreground mt-1 tabular-nums">
                {dayPct < 1 && u.today.tokens > 0 ? "<1" : Math.round(dayPct)}% of {fmtTokens(u.limits.dailyTokens!)} daily token limit
              </div>
            </div>
          )}
          {u.withoutAi && u.withoutAi.month.total > 0 && (
            <div className="flex items-center justify-between text-[9px] text-emerald-600 dark:text-emerald-400 tabular-nums" title="Turns answered by rules, IRIS data or a form - no tokens spent">
              <span className="flex items-center gap-1"><Zap className="w-2.5 h-2.5" />Answered without AI</span>
              <span>
                {Math.round((100 * u.withoutAi.month.answered) / u.withoutAi.month.total)}% this month ({u.withoutAi.month.answered}/{u.withoutAi.month.total})
              </span>
            </div>
          )}
          <div className="pt-1.5 border-t border-border text-[9px] text-muted-foreground tabular-nums space-y-0.5">
            <div className="flex justify-between">
              <span>This month</span>
              <span className={cn(warn(monthPct) && "text-rose-500 font-semibold")}>
                {u.priced ? fmtUsd(u.month.costUsd) : "-"}
                {u.limits.monthlyBudgetUsd ? ` of $${u.limits.monthlyBudgetUsd}` : ""}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Your share today</span>
              <span>{u.priced ? fmtUsd(u.today.myCostUsd) : "-"}</span>
            </div>
            {!u.priced && <div>No price on file for this model, so cost isn&apos;t shown.</div>}
            <div className="flex justify-between">
              <span>{error ? "Offline, showing last numbers" : "Live"}</span>
              <span>{updatedAt ? `updated ${new Date(updatedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : ""}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}


/** Ticket proposed by the agent; nothing is saved until the user clicks Create. */
/** Create a ticket from an agent draft and mark that draft message as done. */
async function createAgentDraft(messageId: string, draft: AgentTicketDraft) {
  try {
    // The structured answers travel with the ticket however it was approved (button or typing "yes").
    const { extras: x, needs, details, ...body } = draft;
    if (needs?.length) {
      toast.error(`Before this can be raised, add: ${needs.join(", ").toLowerCase()}`);
      return null;
    }
    const intake = x
      ? { details: x.details, when: x.when, reporter: x.reporter, kbArticle: x.kbArticle, member: x.member, area: x.area, classFormat: x.classFormat, trainer: x.trainer, session: x.session, related: x.related.map((r) => r.ticketId) }
      : details && Object.keys(details).length ? { details } : undefined;
    const t = await ticketsApi.create({
      ...body,
      source: "ai_assistant",
      collectedInfo: { ...(intake ? { intake } : {}), agentDraft: true },
      // One key per draft: retrying after a timeout returns the first ticket instead of filing a second.
      idempotencyKey: `draft-${messageId}`.padEnd(16, "-"),
    });
    const store = useAppStore.getState();
    store.updateAIMessage(messageId, { createdTicket: { id: t.id, ticketId: t.ticketId } });
    const files = store.pendingFiles;
    if (files.length) {
      store.setPendingFiles([]);
      const up = await uploadAttachments(t.id, files);
      if (up.links.length) {
        const live = ALL_TICKETS.find((y) => y.id === t.id);
        if (live) { live.attachments = [...(live.attachments ?? []), ...up.links]; store.bumpData(); }
      }
      up.failed.forEach((m) => toast.error(`Ticket created, but a file wasn't attached. ${m}`, { duration: 10000 }));
    }
    toast.success(`Ticket ${t.ticketId} created`);
    return t;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Couldn't create the ticket");
    return null;
  }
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
