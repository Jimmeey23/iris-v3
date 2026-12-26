/**
 * "Already reported?": open tickets that look like the report being filed. Works on the
 * tickets the person can already see, so it never reveals one they can't open. Trainer
 * feedback is never offered: it is private, and two reports in the same words can be about
 * different trainers, so each stays its own ticket. Pure.
 */
import type { Ticket } from "./sample-tickets";
import { keyTerms } from "./answer-intents";
import { areaOf, sameSubject, subjectOf } from "./ticket-subject";
import { isDone, sinceLabel } from "./next-step";

export type NewReport = {
  text: string;
  title?: string | null;
  category?: string | null;
  subcategory?: string | null;
  studioCode?: string | null;
  area?: string | null;
  memberId?: string | null;
  memberName?: string | null;
};

export type DuplicateMatch = { ticket: Ticket; score: number; why: string };

const MAX_AGE_DAYS = 60;
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function findDuplicates(r: NewReport, tickets: readonly Ticket[], now: Date = new Date()): DuplicateMatch[] {
  if (r.category === "Trainer Feedback") return [];
  const subject = subjectOf(r.title ?? "", r.text);
  const words = new Set(keyTerms(`${r.title ?? ""} ${r.text}`));
  const out: DuplicateMatch[] = [];

  for (const t of tickets) {
    if (isDone(t.status) || t.legacy || t.category === "Trainer Feedback" || t.tags?.includes("info-only")) continue;
    if (+now - +new Date(t.createdAt) > MAX_AGE_DAYS * 86_400_000) continue;
    if (r.studioCode && t.studioCode && r.studioCode !== t.studioCode) continue;

    const theirs = subjectOf(t.title, (t.description ?? "").slice(0, 600));
    const sameThing = sameSubject(subject, theirs);
    // "Bike 3" is not "bike 8", however alike the words are.
    if (subject && theirs && subject.key === theirs.key && !sameThing) continue;
    const anyMember = Boolean(r.memberId || r.memberName || t.affectedClient || t.clientMomenceId);
    const sameMember = Boolean(
      (r.memberId && t.clientMomenceId === r.memberId) || (norm(r.memberName) && norm(r.memberName) === norm(t.affectedClient)),
    );
    const sameSub = Boolean(r.subcategory && r.subcategory === t.subcategory);
    const shared = keyTerms(`${t.title} ${(t.description ?? "").slice(0, 300)}`).filter((w) => words.has(w)).length;
    // Same thing, same person's problem, or (when nobody is named) the same kind of issue in the same words.
    if (!sameThing && !(sameMember && sameSub) && !(!anyMember && sameSub && shared >= 2)) continue;
    // Without a studio on both sides, "the AC" could be anywhere.
    if (!sameMember && !(r.studioCode && t.studioCode)) continue;

    const area = r.area ?? null;
    const theirArea = areaOf(t);
    const sameArea = Boolean(area && theirArea && norm(area) === norm(theirArea));
    if (sameThing && !sameMember && area && theirArea && !sameArea) continue;

    const score = (sameThing ? 5 : 0) + (sameMember ? 4 : 0) + (sameSub ? 3 : 0) + (sameArea ? 2 : 0) + Math.min(3, shared);
    const why = [
      sameThing ? `Same ${(theirs!.number ? theirs! : subject!).label}` : sameMember ? "Same member, same issue" : "Same kind of issue",
      sameArea && "same room",
      `reported ${sinceLabel(t.createdAt, now)}`,
    ].filter(Boolean).join(", ");
    out.push({ ticket: t, score, why });
  }
  return out.sort((a, b) => b.score - a.score || +new Date(b.ticket.createdAt) - +new Date(a.ticket.createdAt)).slice(0, 3);
}
