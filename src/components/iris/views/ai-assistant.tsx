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
  AlertTriangle,
  Lightbulb,
  Plus,
  ArrowDown,
  Square,
  Slash,
  History as HistoryIcon,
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
import { archiveChat, clearRecentChats, openRecentChat, recentChats, restoreSavedChat, saveChat, type RecentChat } from "@/lib/iris/chat-persist";
import { greeting, type Starter } from "@/lib/iris/chat-starters";
import { handoverNote, matchCommands, planMyDay, type ChatCommand } from "@/lib/iris/chat-commands";
import { classifyQuestion } from "@/lib/iris/answer-intents";
import { matchStudio } from "@/lib/iris/aliases";
import { trainersNamed } from "@/lib/iris/trainer-routing";
import { ShuffleButton, StarterButton, chatContext, noteSeen, readSeen, shortStudio, useStarters } from "@/components/iris/chat-starters";
import { CommandMenu, ModePicker, StudioPicker } from "@/components/iris/chat-controls";
import { intakeFromClassify, type ClassifyResponse } from "@/lib/iris/report";
import { issueTypeFor } from "@/lib/iris/issue-types";
import { EMPLOYEES, STUDIOS, STUDIO_MAP } from "@/lib/iris/types";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { toast } from "sonner";
import { useDictation } from "@/components/iris/use-dictation";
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
import { ContextBar, AssistantPanel } from "@/components/iris/views/ai-assistant/context-panel";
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
    /^(why|how (many|often|come|do|does|to|can|should|would|long)|what (do|should|can) (i|we)|has |have |did |does |is there|are there|was there|what (happened|is the status|caused)|who (handled|resolved)|can you (check|investigate|find|look into|compare|summari)|investigate|analy[sz]e|compare|summari[sz]e|any (similar|previous|past))/.test(t) ||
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
    const intake: IntakeState = { ...intakeFromClassify(text, r), studioCode: f.studioCode ?? (where ? chatStudio : null) };
    const lead = top
      ? `${r.confident ? "Got it - this looks like" : "My best guess is"} **${issueTypeFor(top.category, top.subcategory)?.label ?? top.subcategory ?? top.category}**${intake.studioCode ? ` at ${STUDIO_MAP[intake.studioCode]?.name ?? intake.studioCode}` : ""}. ` +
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

