import { decideOwnership, isRoutingRuleId, type PolicyDecision, type PolicyInput } from "./ownership-policy";
import { isAboutTrainer, trainerRouteFor, type StaffMember } from "./trainer-routing";

/**
 * Who should own a ticket after its category, sub-category or studio changed.
 * Used by the server when the change is saved and by the edit screen to show it first.
 * Pure: no I/O.
 */
export type RerouteFacts = {
  category: string;
  subcategory: string | null;
  title: string;
  description: string;
  studioCode: string | null;
  studioCity: string | null;
  departmentCode?: string | null;
  /** The trainer it is about, and the staff list to find their managers in. */
  trainerName?: string | null;
  staff?: readonly StaffMember[];
};

export type RerouteTicket = {
  before: RerouteFacts;
  after: RerouteFacts;
  assigneeId: string | null;
  escalationLevel: number;
  tags?: string[] | null;
  /** collected_info._routing */
  routing?: { rule?: string; also?: string[]; decided_by?: string } | null;
  locked?: boolean;
};

export type RerouteResult =
  | { change: true; decision: PolicyDecision }
  | { change: false; reason: "same" | "hand_picked" | "recurrence" | "locked" | "no_rule" };

const input = (f: RerouteFacts): PolicyInput => ({ ...f, reporterEmployeeId: null });

export function planReroute(t: RerouteTicket): RerouteResult {
  const { before, after } = t;
  const recategorised = before.category !== after.category || (before.subcategory ?? "") !== (after.subcategory ?? "");
  if (!recategorised && (before.studioCode ?? "") === (after.studioCode ?? "")) return { change: false, reason: "same" };
  // Now about a trainer: it never stays with someone who isn't one of their managers or an
  // admin, whoever chose them.
  const fresh = recategorised ? decideOwnership(input(after), undefined, null) : null;
  if (fresh && t.assigneeId && isAboutTrainer({ category: after.category, collectedInfo: { _routing: { rule: fresh.rule } } })) {
    const { allowed } = trainerRouteFor({ ...after, collectedInfo: after.trainerName ? { intake: { trainer: { name: after.trainerName } } } : null }, after.staff ?? []);
    if (!allowed.includes(t.assigneeId)) return { change: true, decision: fresh };
  }
  if (t.locked) return { change: false, reason: "locked" };
  // Re-check tickets belong to whoever reported the original problem.
  if ((t.tags ?? []).includes("recurrence-check")) return { change: false, reason: "recurrence" };
  if (t.routing?.decided_by?.startsWith("manual")) return { change: false, reason: "hand_picked" };

  const stored = isRoutingRuleId(t.routing?.rule) ? { rule: t.routing!.rule, also: t.routing!.also } : null;
  // Someone moved it by hand since it was routed: their choice stands. An escalated ticket
  // has moved up the chain by itself, so its owner is expected to differ.
  const old = decideOwnership(input(before), undefined, stored);
  if (stored && old && t.assigneeId && t.escalationLevel === 0 && old.assigneeId !== t.assigneeId) {
    return { change: false, reason: "hand_picked" };
  }
  // The kind of issue is the same when only the studio changed, so the stored rule still fits.
  const decision = decideOwnership(input(after), undefined, recategorised ? null : stored);
  if (!decision) return { change: false, reason: "no_rule" };
  const sameTeam =
    old && old.rule === decision.rule && old.assigneeId === decision.assigneeId && old.escalationChain.join() === decision.escalationChain.join();
  if (sameTeam) return { change: false, reason: "same" };
  return { change: true, decision };
}
