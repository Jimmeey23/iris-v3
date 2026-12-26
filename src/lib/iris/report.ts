import { ALL_TICKETS, type Ticket } from "./sample-tickets";
import type { AgentTicketDraft, IntakeRouting, IntakeState, IntakeTaxonomy } from "./store";
import type { AiFields } from "./intake-schema";
import { detailsFromText, WHEN_CHIPS } from "./intake-details";
import { matchStudio } from "./aliases";
import { CATEGORY_MAP } from "./constants";
import { inferPriority } from "./iris-constants";
import { issueTypeFor } from "./issue-types";
import { ticketsApi } from "./live-data";
import { isInfoOnly, isOpen } from "./ticket-rules";

/** Shared by the Report screen and the assistant, so both read, route and file a report the same way. */

type P = IntakeState["priority"];
const FORM_TO_P: Record<string, P> = { critical: "P0", high: "P1", medium: "P2", low: "P3" };

export type ClassifyResponse = {
  candidates: Array<{ category: string; subcategory: string | null; department: string | null; priority: P }>;
  confident: boolean;
  /** Not certain, but good enough to start from. */
  bestGuess?: boolean;
  taxonomy: IntakeTaxonomy;
  fields?: {
    studioCode?: string; area?: string; when?: string; classFormat?: string; trainerName?: string; clientName?: string;
    title?: string; summary?: string; memberEmail?: string; memberPhone?: string; urgent?: "P0" | "P1";
    answers?: Record<string, string>; aiFields?: AiFields;
  };
  question?: string | null;
  routing?: IntakeRouting | null;
  source: "rules" | "ai";
  /** Set when a new report was sorted by keywords because AI was unavailable. */
  aiNotice?: string;
};

/** A report with nothing read from it yet. */
export function blankIntake(text: string): IntakeState {
  return {
    text, summary: null, category: null, subcategory: null, department: null, priority: "P2", prioritySuggested: true,
    studioCode: null, area: null, when: null, classFormat: null, title: null, member: null, session: null, trainer: null,
    clientNameHint: null, trainerNameHint: null, suggestions: [], taxonomy: [], detectedBy: "rules", routing: null,
    done: false, details: detailsFromText(text), memberSnapshot: null, aiFields: null,
  };
}

export function intakeFromClassify(text: string, r: ClassifyResponse): IntakeState {
  // A best guess the reporter can change beats sending them off to a list of categories.
  const top = r.confident || r.bestGuess ? r.candidates[0] : undefined;
  const f = r.fields ?? {};
  return {
    ...blankIntake(text),
    // Pasted emails/chats/notes: the AI's clean write-up leads the ticket, the raw text follows.
    summary: f.summary
      ? [f.summary, [f.memberEmail && `Member email: ${f.memberEmail}`, f.memberPhone && `Member phone: ${f.memberPhone}`].filter(Boolean).join(" · ")]
          .filter(Boolean)
          .join("\n")
      : null,
    category: top?.category ?? null,
    subcategory: top?.subcategory ?? null,
    department: top?.department ?? null,
    // History votes can over-rate a category (e.g. bikes) so they never set P0 alone; the AI reads the report itself.
    priority: f.urgent ?? (top?.priority === "P0" && r.source !== "ai" ? "P1" : top?.priority) ?? "P2",
    prioritySuggested: !f.urgent,
    studioCode: f.studioCode ?? null,
    area: f.area ?? null,
    when: WHEN_CHIPS.find((w) => w.toLowerCase() === f.when?.trim().toLowerCase()) ?? f.when ?? null,
    classFormat: f.classFormat ?? null,
    title: f.title ?? null,
    clientNameHint: f.clientName ?? null,
    trainerNameHint: f.trainerName ?? null,
    suggestions: r.candidates.map((c) => ({ category: c.category, subcategory: c.subcategory })),
    taxonomy: r.taxonomy,
    detectedBy: r.source,
    routing: top ? r.routing ?? null : null,
    // AI answers win over the regex guesses; both only pre-fill, the reporter can edit.
    details: { ...detailsFromText(text), ...(f.answers ?? {}) },
    aiFields: f.aiFields ?? null,
  };
}

/** What changes when the reporter picks another type: its usual team and priority, unless they set the priority. */
export function chooseIssueType(s: IntakeState, category: string, subcategory: string | null): Partial<IntakeState> {
  const c = s.taxonomy.find((x) => x.category === category);
  const sub = subcategory ? c?.subcategories.find((x) => x.name === subcategory) : undefined;
  const known = subcategory && (sub || CATEGORY_MAP[category]?.includes(subcategory)) ? subcategory : null;
  return {
    category,
    subcategory: known,
    department: sub?.department ?? c?.department ?? null,
    priority: s.prioritySuggested ? sub?.priority ?? (known ? FORM_TO_P[inferPriority(known)] : s.priority) : s.priority,
    routing: null,
    manualRouting: null,
  };
}

/** A picked class fills what it already knows: date, time, trainer, location, studio, headcount. */
export function sessionPatch(
  s: IntakeState,
  e: { id: string; name: string; subtitle?: string; session?: { startsAt: string; teacher?: string | null; location?: string | null; durationMins?: number | null; booked?: number | null } },
): Partial<IntakeState> {
  const x = e.session;
  const patch: Partial<IntakeState> = {
    session: { id: e.id, name: e.name, subtitle: e.subtitle, startsAt: x?.startsAt, teacher: x?.teacher ?? null, location: x?.location ?? null },
  };
  if (!x) return patch;
  const filled: Record<string, string> = { eventName: e.name };
  const d = new Date(x.startsAt);
  if (!isNaN(+d)) {
    patch.when = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    filled.eventDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    filled.eventTime = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) + (x.durationMins ? ` (${x.durationMins} min)` : "");
  }
  if (x.teacher) patch.trainer = { id: x.teacher, name: x.teacher };
  const studio = x.location ? matchStudio(x.location) : null;
  if (studio) patch.studioCode = studio;
  if (x.location) filled.classLocation = x.location;
  if (x.booked) filled.headcount = String(x.booked);
  // Class facts win over earlier guesses; typed answers to other fields are kept.
  patch.details = { ...(s.details ?? {}), ...filled };
  return patch;
}

const RECENT_DAYS = 21;

/** Open tickets that look like the same problem: same type at the same studio, or for the same member.
 * Never trainer feedback: it is private, and two reports in the same words can be about different trainers. */
export function similarOpenTickets(s: Pick<IntakeState, "category" | "subcategory" | "studioCode" | "member">, now = Date.now()): Ticket[] {
  const type = issueTypeFor(s.category, s.subcategory);
  if (!s.category || s.category === "Trainer Feedback") return [];
  return ALL_TICKETS.filter((t) => {
    if (!isOpen(t) || isInfoOnly(t) || now - new Date(t.createdAt).getTime() > RECENT_DAYS * 86_400_000) return false;
    const same = type ? issueTypeFor(t.category, t.subcategory)?.id === type.id : t.category === s.category && (t.subcategory ?? null) === s.subcategory;
    if (!same) return false;
    if (s.member?.id && t.clientMomenceId) return t.clientMomenceId === s.member.id;
    return !!s.studioCode && t.studioCode === s.studioCode;
  })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 3);
}

/** Files a draft. The key makes a retry return the first ticket instead of a second one. */
export function fileReport(draft: AgentTicketDraft, opts: { source: "form_intake" | "ai_assistant"; key: string }) {
  // The structured answers travel with the ticket however it was approved.
  const { extras: x, needs, details, ...body } = draft;
  if (needs?.length) throw new Error(`Before this can be raised, add: ${needs.join(", ").toLowerCase()}`);
  const intake = x
    ? { details: x.details, when: x.when, reporter: x.reporter, kbArticle: x.kbArticle, member: x.member, area: x.area, classFormat: x.classFormat, trainer: x.trainer, session: x.session, related: x.related.map((r) => r.ticketId) }
    : details && Object.keys(details).length ? { details } : undefined;
  return ticketsApi.create({
    ...body,
    source: opts.source,
    collectedInfo: { ...(intake ? { intake } : {}), ...(opts.source === "ai_assistant" ? { agentDraft: true } : {}) },
    idempotencyKey: opts.key.padEnd(16, "-"),
  });
}
