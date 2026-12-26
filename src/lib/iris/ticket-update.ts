/**
 * "Vendor came, part arrives Friday" → a proposed status, note and follow-up date.
 * The AI drafts it when available; these rules are the fallback and the training-mode
 * answer. Either way it is only a proposal: a person confirms before anything is saved,
 * and resolving always goes through the close-out questions. Pure.
 */
import { followUpLabel, parseFollowUp, validFollowUp } from "./follow-up";
import { WAITING_ON, type WaitingOn } from "./next-step";

export const PROPOSABLE_STATUS = ["in_progress", "awaiting_response", "resolved"] as const;
export type ProposedStatus = (typeof PROPOSABLE_STATUS)[number];

export type UpdateProposal = {
  note: string;
  /** Null keeps the current status. "resolved" opens the close-out questions, never closes by itself. */
  status: ProposedStatus | null;
  waitingOn: WaitingOn;
  who: string | null;
  next: string;
  followUpAt: string | null;
  source: "ai" | "rules";
};

const FUTURE = /\b(will|tomorrow|arriv(?:es|ing)|coming|expected|once|until|till|waiting|awaiting|pending|scheduled|next week|due|not yet|yet to|need(?:s|ed)? to|still)\b/;
const NOT_DONE = /\b(?:not|isn'?t|wasn'?t|hasn'?t|haven'?t|didn'?t|couldn'?t|can'?t|never|still|un)\s*(?:been\s+|get\s+|fully\s+|yet\s+)?(?:fixed|resolved|sorted|done|working|repaired|replaced|completed)\b/;
const DONE = /\b(fixed|resolved|sorted(?: out)?|repaired|replaced|completed|all done|refund(?:ed)? (?:processed|done|issued)|working (?:again|fine|now|properly)|closed the loop)\b/;
const PARTIES: Array<[WaitingOn, RegExp]> = [
  ["approval", /\b(approval|approve|sign[- ]?off|go[- ]ahead|permission)\b/],
  ["vendor", /\b(vendor|technician|electrician|plumber|engineer|supplier|contractor|spare|parts?|quote|quotation|service (?:team|guy|centre))\b/],
  ["member", /\b(member|client|customer|her reply|his reply|their reply|called (?:her|him|them)|messaged (?:her|him|them)|emailed (?:her|him|them))\b/],
  ["team", /\b(accounts|finance|it team|hq|front desk|marketing|ops team|momence support)\b/],
];

export function proposeByRules(text: string, currentStatus: string, now: Date = new Date()): UpdateProposal {
  const note = text.replace(/\s+/g, " ").trim().slice(0, 2000);
  const t = note.toLowerCase();
  const followUpAt = parseFollowUp(note, now);
  const waits = Boolean(followUpAt) || FUTURE.test(t);
  const done = DONE.test(t) && !NOT_DONE.test(t) && !waits;
  const party = PARTIES.find(([, re]) => re.test(t))?.[0] ?? "owner";
  const status: ProposedStatus = done ? "resolved" : waits && party !== "owner" ? "awaiting_response" : "in_progress";
  const waitingOn: WaitingOn = done ? "nobody" : waits ? party : "owner";
  const when = followUpAt ? followUpLabel(followUpAt, now) : null;
  const check: Record<WaitingOn, string> = {
    vendor: "Check with the vendor", member: "Check for the member's reply", approval: "Check on the approval",
    team: "Check with the other team", owner: "Post an update", nobody: "Confirm the fix and close it",
  };
  return {
    note,
    status: status === currentStatus ? null : status,
    waitingOn,
    who: null,
    next: `${check[waitingOn]}${when && !done ? ` ${when}` : ""}.`,
    followUpAt: done ? null : followUpAt,
    source: "rules",
  };
}

/** Checks a proposal from the AI or a client. The note is always kept from the person's own words when blank. */
export function cleanProposal(raw: unknown, ctx: { text: string; currentStatus: string; source: "ai" | "rules"; now?: Date }): UpdateProposal {
  const fallback = proposeByRules(ctx.text, ctx.currentStatus, ctx.now);
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[ \t]+/g, " ").trim().slice(0, n) : "");
  const status = PROPOSABLE_STATUS.includes(r.status as ProposedStatus) && r.status !== ctx.currentStatus ? (r.status as ProposedStatus) : null;
  return {
    note: str(r.note, 2000) || fallback.note,
    status,
    waitingOn: WAITING_ON.includes(r.waitingOn as WaitingOn) ? (r.waitingOn as WaitingOn) : fallback.waitingOn,
    who: str(r.who, 60) || null,
    next: str(r.next, 160) || fallback.next,
    followUpAt: status === "resolved" ? null : validFollowUp(r.followUpAt, ctx.now),
    source: ctx.source,
  };
}
