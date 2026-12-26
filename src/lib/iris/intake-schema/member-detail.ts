/**
 * When a report says members are affected, the ticket can't be raised until it says who (names
 * or a rough number) and how badly their experience was disrupted. A draft can still be made
 * without them. One rule for the intake card, preset forms, AI drafts and the server. Pure.
 */
import { UNKNOWN } from "./fields";

export type MemberDetailAnswers = Record<string, unknown>;

export const MEMBERS_AFFECTED = "Members affected";
export const DISRUPTION = "How badly was it disrupted?";

/** Answers that name nobody and measure nothing, so they don't count for a must-know question. */
export const isVague = (v: string) =>
  v.trim() === UNKNOWN || /^(n\/?a|none|nil|no idea|not sure|unsure|unknown|(i )?(don.?t|do not) know|tbd|tbc|yes|members?|clients?|some( members| clients)?|[-.?–—\s]+)$/i.test(v.trim());

const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const membersImpacted = (d: MemberDetailAnswers) => d.memberImpact === true || /^yes\b/i.test(text(d.memberImpact));
/** More people than one member record can cover. */
export const severalMembers = (d: MemberDetailAnswers) => ["Several clients", "Whole class"].includes(text(d.impact));

/** What still has to be said about the members before the ticket can be raised. */
export function memberDetailGaps(d: MemberDetailAnswers, hasMember: boolean): string[] {
  const known = (k: string) => Boolean(text(d[k])) && !isVague(text(d[k]));
  const out: string[] = [];
  const affected = membersImpacted(d) || severalMembers(d) || text(d.impact) === "One client";
  if (affected && !known("affectedMembers") && !(hasMember && !severalMembers(d))) out.push(MEMBERS_AFFECTED);
  if (membersImpacted(d) && !known("disruption")) out.push(DISRUPTION);
  if (text(d.membersComplained) === "Yes" && !known("complaintWho") && !known("affectedMembers") && !hasMember) out.push("Who complained");
  return out;
}
