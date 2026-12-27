"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ConversationState, createInitialState } from "./conversation-engine";

export type ViewName =
  | "today"
  | "overview"
  | "report"
  | "feedback"
  | "ai_assistant"
  | "all_tickets"
  | "my_tickets"
  | "department_queue"
  | "escalations"
  | "trainers"
  | "equipment"
  | "radar"
  | "analytics"
  | "knowledge_base"
  | "templates"
  | "reports"
  | "momence"
  | "email_templates"
  | "settings";

export type ChatMode = "auto" | "report" | "ask";

interface AppState {
  // Navigation
  currentView: ViewName;
  selectedTicketId: string | null;
  setCurrentView: (view: ViewName) => void;
  selectTicket: (ticketId: string | null) => void;
  /** Open a ticket from any screen. Its Back button returns there. `update` puts the cursor in the update box. */
  openTicket: (ticketId: string, opts?: { update?: boolean }) => void;
  returnView: ViewName | null;
  focusUpdate: boolean;
  closeTicket: () => void;

  // UI State
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;

  // Filters
  ticketFilters: {
    search: string;
    priority: string[];
    status: string[];
    studio: string[];
    department: string[];
    slaStatus: string[];
    category: string[];
    /** Created on or between, yyyy-mm-dd studio time. */
    from: string | null;
    to: string | null;
  };
  setTicketFilter: (key: string, value: any) => void;
  resetTicketFilters: () => void;

  // AI Chat state
  aiMessages: AIMessage[];
  /** Raw Claude transcript for the current chat (sent back to /api/ai/chat each turn). */
  aiTranscript: unknown[];
  setAiTranscript: (t: unknown[]) => void;
  addAIMessage: (msg: AIMessage) => void;
  updateAIMessage: (id: string, patch: Partial<AIMessage>) => void;
  clearAIChat: () => void;
  conversationState: ConversationState;
  setConversationState: (state: ConversationState | Partial<ConversationState>) => void;
  resetConversation: () => void;
  /** Text to start a report with (from the assistant or a member's page). */
  reportDraft: { text: string; member?: { id: string; name: string } } | null;
  /** Open the Report screen, optionally with something already filled in. */
  startReport: (draft?: { text: string; member?: { id: string; name: string } } | null) => void;
  /** Files waiting to be attached to the next ticket created from the chat. */
  pendingFiles: File[];
  setPendingFiles: (files: File[]) => void;
  /** Put a saved conversation back after a page refresh. */
  restoreChat: (messages: AIMessage[], transcript: any[]) => void;

  /** How the assistant treats messages, and the studio it assumes when none is named. */
  chatMode: ChatMode;
  chatStudio: string | null;
  setChatPrefs: (p: { chatMode?: ChatMode; chatStudio?: string | null }) => void;

  // Signed-in user (set by <AuthGate> from /api/auth/me)
  currentUser: CurrentUser;
  setCurrentUser: (user: CurrentUser) => void;

  // Live workspace settings hydrated from /api/reference and updated immediately from Settings
  workspaceName: string;
  workspaceSettings: Record<string, unknown>;
  setWorkspaceSettings: (patch: Record<string, unknown>) => void;

  // Bumped whenever live data changes so views re-read ALL_TICKETS etc.
  dataVersion: number;
  bumpData: () => void;

  // Templates page drill-down: Category → Sub-category → Template (preset ticket builder)
  templateNav: TemplateNav;
  setTemplateNav: (nav: TemplateNav) => void;
  /** Jump straight to a template's ticket builder (e.g. from search or a KB article). */
  openTemplate: (code: string) => void;

  // Knowledge Base drill-down: Category → Sub-category → Guide (an open guide implies its own place)
  kbSection: "guides" | "videos";
  setKbSection: (section: "guides" | "videos") => void;
  openKnowledgeVideos: () => void;
  kbNav: KnowledgeNav;
  setKbNav: (nav: KnowledgeNav) => void;
  // Knowledge base article to show when the Knowledge Base view is open
  kbArticleId: string | null;
  setKbArticleId: (id: string | null) => void;
  /** Navigate to the Knowledge Base with an article open. */
  openKnowledgeArticle: (id: string) => void;
}

export interface KnowledgeNav {
  category: string | null;
  subcategory: string | null;
}

export interface TemplateNav {
  category: string | null;
  subcategory: string | null;
  templateCode: string | null;
}

export interface CurrentUser {
  /** Employee id when linked, otherwise the user id. */
  id: string;
  userId: string;
  email: string;
  name: string;
  role: string;
  tier: "admin" | "manager" | "executive";
  departmentCode?: string | null;
  studioCodes?: string[];
  permissions?: string[];
  avatar?: string;
}

export interface AIButton {
  label: string;
  value: string;
  icon?: string;
  captures?: string;
}

export interface AITicketPreview {
  ticketId: string;
  title: string;
  description: string;
  priority: string;
  department: string;
  assigneeName: string;
  studio: string;
  estimatedResolution: string;
  slaResponse: string;
  slaResolution: string;
  category?: string;
  subcategory?: string;
  affectedClient?: string;
  businessImpact?: string;
  recommendedActions?: string;
  collectedFields?: Array<{ field: string; value: string }>;
}

export interface AgentTicketDraft {
  title: string;
  description: string;
  category: string;
  subcategory?: string;
  priority: "P0" | "P1" | "P2" | "P3";
  studioCode?: string;
  departmentCode?: string;
  assigneeId?: string;
  affectedClient?: string;
  clientMomenceId?: string;
  membershipId?: string;
  bookingId?: string;
  severity?: string;
  businessImpact?: string;
  recommendedResolution?: string;
  tags?: string[];
  /** Secondary departments that also need to act. */
  departmentCodes?: string[];
  /** Routing rulebook pick from intake, re-applied by POST /api/tickets. */
  routingRule?: string;
  routingAlso?: string[];
  /** True when the user changed department or owner by hand; the server keeps their choice. */
  manualRouting?: boolean;
  /** True when the user chose the priority; routing rules then leave it alone. */
  manualPriority?: boolean;
  /** Answers still missing. The draft can be read, but not raised until this is empty. */
  needs?: string[];
  /** Impact answers on an AI draft (intake drafts carry theirs in extras). */
  details?: Record<string, string>;
  /** Presentation-only details for the review card (owner, SLA, steps, member profile...). */
  extras?: import("./intake-details").DraftExtras;
}

export type IntakeTaxonomy = Array<{
  category: string;
  department: string | null;
  subcategories: Array<{ name: string; department: string | null; priority: "P0" | "P1" | "P2" | "P3"; n: number }>;
}>;

/** State of a structured intake (deterministic form filled from the user's message). */
export interface IntakeRouting {
  departmentCode: string | null;
  departmentName: string | null;
  owner: { id: string; name: string; source: "policy" | "ai" | "workload" | "head" } | null;
  sla: { priority: "P0" | "P1" | "P2" | "P3"; slaResponseTarget: string; slaResolutionTarget: string } | null;
  routedByRule: string | null;
  ownershipRule: string | null;
  /** Routing rulebook pick (lib/iris/ownership-policy.ts) and secondary teams. */
  ruleId?: string | null;
  alsoRuleIds?: string[];
  departmentCodes?: string[];
  decidedBy?: "ai" | "rules" | null;
}

export interface IntakeState {
  text: string;
  /** AI write-up of pasted raw text (email, chat, notes); leads the ticket description. */
  summary?: string | null;
  category: string | null;
  subcategory: string | null;
  department: string | null;
  priority: "P0" | "P1" | "P2" | "P3";
  prioritySuggested: boolean;
  studioCode: string | null;
  when: string | null;
  classFormat: string | null;
  /** Room/area on the studio plan, e.g. "PowerCycle Studio". */
  area?: string | null;
  title: string | null;
  member: { id: string; name: string } | null;
  session: { id: string; name: string; subtitle?: string; startsAt?: string; teacher?: string | null; location?: string | null } | null;
  trainer: { id: string; name: string } | null;
  clientNameHint: string | null;
  trainerNameHint: string | null;
  suggestions: Array<{ category: string; subcategory: string | null }>;
  taxonomy: IntakeTaxonomy;
  detectedBy: "rules" | "ai";
  /** Server routing preview for the picked category: owner and SLA. Cleared when the category changes. */
  routing?: IntakeRouting | null;
  done: boolean;
  /** Answers to the per-type questions (client's words, mood, impact...). */
  details?: Record<string, string>;
  /** Momence profile, memberships and visits of the picked member. */
  memberSnapshot?: import("./intake-details").MemberSnapshot | null;
  /** Questions the AI chose when the subcategory has no intake spec. */
  aiFields?: import("./intake-schema").AiFields | null;
  /** The reporter said the matching open tickets are a different issue. */
  notDuplicate?: boolean;
  /** Added to a ticket that was already open instead of filing a new one. */
  joined?: { id: string; ticketId: string };
  /** Department / owner the user picked over IRIS's routing. Null fields keep IRIS's pick. */
  manualRouting?: { departmentCode: string | null; ownerId: string | null } | null;
}

export interface AIMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  buttons?: AIButton[];
  inputType?: "text" | "select" | "multiselect" | "date" | "none" | "momence_member" | "momence_session" | "momence_trainer";
  inputPlaceholder?: string;
  isQuestion?: boolean;
  isAcknowledgment?: boolean;
  isTransition?: boolean;
  thinkingDuration?: number;
  ticketPreview?: AITicketPreview;
  agentActivity?: { agent: string; action: string; status: "pending" | "active" | "complete" }[];
  tools?: { name: string; status: "running" | "complete"; result?: string; duration?: number }[];
  attachments?: { name: string; type: string }[];
  metadata?: {
    investigationSteps?: string[];
    confidenceScore?: number;
    capturedFields?: Array<{ field: string; value: string }>;
  };
  variant?: "default" | "question" | "info" | "success" | "investigation" | "ticket" | "draft" | "error" | "intake";
  /** Ticket proposed by the AI agent, awaiting the user's confirmation. */
  ticketDraft?: AgentTicketDraft;
  /** The intake form this draft was built from, so it can be reopened and edited. */
  intakeMessageId?: string;
  /** Set when the user discarded the draft. */
  discarded?: boolean;
  /** Discarded because it was reopened for changes, not thrown away. */
  superseded?: boolean;
  /** Set once the draft has been created. */
  createdTicket?: { id: string; ticketId: string };
  /** Structured intake form shown in this message. */
  intake?: IntakeState;
  /** Who produced this reply: Claude ("ai") or a deterministic rule ("rules"). */
  source?: "ai" | "rules";
  /** Name of the rule that answered (when source is "rules"). */
  rule?: string;
  /** The opening line. Quick starts show under it until the person says something. */
  welcome?: boolean;
  /** On an error: the message that failed, so it can be sent again. */
  retry?: string;
  /** The question a data answer replied to, so "Ask AI instead" can re-send it to the agent. */
  askAi?: string;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      currentView: "today",
      selectedTicketId: null,
      returnView: null,
      focusUpdate: false,
      // Navigating to a view always lands on its root: no open ticket, article or template step.
      // (openTemplate / openKnowledgeArticle deep-link instead.)
      setCurrentView: (view) =>
        set({
          currentView: view,
          kbSection: "guides",
          selectedTicketId: null,
          returnView: null,
          focusUpdate: false,
          kbArticleId: null,
          kbNav: { category: null, subcategory: null },
          templateNav: { category: null, subcategory: null, templateCode: null },
        }),
      selectTicket: (ticketId) => set({ selectedTicketId: ticketId }),
      closeTicket: () => {
        const { returnView, setCurrentView } = get();
        if (returnView) setCurrentView(returnView);
        else set({ selectedTicketId: null, focusUpdate: false });
      },
      openTicket: (ticketId, opts) =>
        set((s) => ({
          currentView: "all_tickets",
          selectedTicketId: ticketId,
          // Opened from another ticket: keep going back to where the first one was opened.
          returnView: s.currentView === "all_tickets" ? s.returnView : s.currentView,
          focusUpdate: opts?.update === true,
          kbArticleId: null,
          kbNav: { category: null, subcategory: null },
          templateNav: { category: null, subcategory: null, templateCode: null },
        })),

      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

      ticketFilters: {
        search: "",
        priority: [],
        status: [],
        studio: [],
        department: [],
        slaStatus: [],
        category: [],
        from: null,
        to: null,
      },
      setTicketFilter: (key, value) =>
        set((s) => ({
          ticketFilters: { ...s.ticketFilters, [key]: value },
        })),
      resetTicketFilters: () =>
        set({
          ticketFilters: {
            search: "",
            priority: [],
            status: [],
            studio: [],
            department: [],
            slaStatus: [],
            category: [],
            from: null,
            to: null,
          },
        }),

      aiMessages: [],
      addAIMessage: (msg) => set((s) => ({ aiMessages: [...s.aiMessages, msg] })),
      updateAIMessage: (id, patch) => set((s) => ({ aiMessages: s.aiMessages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
      chatMode: "auto",
      chatStudio: null,
      setChatPrefs: (p) => set(p),
      clearAIChat: () => set({ chatMode: "auto", pendingFiles: [], aiMessages: [], aiTranscript: [], conversationState: createInitialState() }),
      reportDraft: null,
      startReport: (draft) => {
        useAppStore.getState().setCurrentView("report");
        set({ reportDraft: draft ?? null });
      },
      pendingFiles: [],
      setPendingFiles: (files) => set({ pendingFiles: files }),
      restoreChat: (messages, transcript) => set({ aiMessages: messages, aiTranscript: transcript as never }),
      aiTranscript: [],
      setAiTranscript: (t) => set({ aiTranscript: t }),
      conversationState: createInitialState(),
      setConversationState: (state) =>
        set((s) => ({
          conversationState:
            typeof state === "object" && state !== null
              ? { ...s.conversationState, ...(state as Partial<ConversationState>) }
              : s.conversationState,
        })),
      resetConversation: () => set({ aiMessages: [], aiTranscript: [], conversationState: createInitialState() }),

      currentUser: { id: "", userId: "", email: "", name: "", role: "", tier: "executive" },
      setCurrentUser: (user) => set({ currentUser: user }),

      workspaceName: "Physique 57 India",
      workspaceSettings: {},
      setWorkspaceSettings: (patch) =>
        set((s) => {
          const next = { ...s.workspaceSettings, ...patch };
          const orgName =
            typeof next["org.name"] === "string" && next["org.name"].trim()
              ? next["org.name"].trim()
              : s.workspaceName;
          return { workspaceSettings: next, workspaceName: orgName };
        }),

      dataVersion: 0,
      bumpData: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),

      templateNav: { category: null, subcategory: null, templateCode: null },
      setTemplateNav: (nav) => set({ templateNav: nav }),
      openTemplate: (code) =>
        set({ currentView: "templates", selectedTicketId: null, templateNav: { category: null, subcategory: null, templateCode: code } }),

      kbNav: { category: null, subcategory: null },
      kbSection: "guides",
      setKbSection: (kbSection) => set({ kbSection }),
      openKnowledgeVideos: () => set({ currentView: "knowledge_base", selectedTicketId: null, kbSection: "videos" }),
      setKbNav: (nav) => set({ kbNav: nav }),
      kbArticleId: null,
      setKbArticleId: (id) => set({ kbArticleId: id }),
      openKnowledgeArticle: (id) =>
        set({ currentView: "knowledge_base", kbSection: "guides", selectedTicketId: null, kbArticleId: id, kbNav: { category: null, subcategory: null } }),
    }),
    {
      name: "iris-app-state-v2",
      partialize: (state) => ({
        currentView: state.currentView,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    }
  )
);
