import { describe, expect, it } from "bun:test";
import { isEscalated, isPastSla, needsEscalationView, slaView } from "../../src/lib/iris/ticket-rules";
import { planReroute, type RerouteTicket } from "../../src/lib/iris/reroute";
import { decideOwnership } from "../../src/lib/iris/ownership-policy";
import { newReplyText, replyReferences, ticketNumberInReply } from "../../src/lib/iris/email-intake";

const now = Date.parse("2026-12-25T10:00:00Z");
const past = "2026-12-25T08:00:00Z";
const later = "2026-12-26T08:00:00Z";

describe("Shared ticket rules", () => {
  it("counts only open tickets as escalated or past SLA", () => {
    expect(isEscalated({ status: "in_progress", escalationLevel: 1 })).toBe(true);
    expect(isEscalated({ status: "closed", escalationLevel: 2 })).toBe(false);
    expect(isPastSla({ status: "resolved", slaStatus: "breached" }, now)).toBe(false);
    expect(isPastSla({ status: "open", slaStatus: "breached" }, now)).toBe(true);
    // The sweep has not marked it yet, but the badge would already say overdue.
    expect(isPastSla({ status: "open", slaStatus: "on_track", slaResolutionTarget: past }, now)).toBe(true);
    expect(isPastSla({ status: "open", slaStatus: "paused", slaResolutionTarget: past }, now)).toBe(false);
    expect(needsEscalationView({ status: "closed", slaStatus: "breached", escalationLevel: 3 }, now)).toBe(false);
  });
  it("never shows a running clock on finished or information-only tickets", () => {
    expect(slaView({ status: "closed", slaStatus: "breached", slaResolutionTarget: past, resolvedAt: "2026-12-25T07:00:00Z" }, now).kind).toBe("met");
    expect(slaView({ status: "resolved", slaResolutionTarget: past, resolvedAt: "2026-12-25T09:00:00Z" }, now)).toEqual({ kind: "late", lateMs: 3_600_000 });
    expect(slaView({ status: "closed", tags: ["info-only"], slaResolutionTarget: past }, now).kind).toBe("none");
    expect(slaView({ status: "closed", legacy: true, slaResolutionTarget: past, resolvedAt: later }, now).kind).toBe("none");
    expect(slaView({ status: "open", slaStatus: "on_track", slaResolutionTarget: later }, now).kind).toBe("running");
  });
});

describe("Routing again after an edit", () => {
  const facts = { category: "Repair and Maintenance", subcategory: "Plumbing Issues", title: "Leak", description: "", studioCode: "KH", studioCity: "Mumbai" };
  const ticket = (x: Partial<RerouteTicket>): RerouteTicket => ({
    before: facts, after: facts, assigneeId: "emp_zahur", escalationLevel: 0, routing: { rule: "facilities", also: [], decided_by: "rules" }, ...x,
  });
  it("moves to the new city's owner when the studio changes", () => {
    const r = planReroute(ticket({ after: { ...facts, studioCode: "KHB", studioCity: "Bengaluru" } }));
    expect(r.change && r.decision.assigneeId).toBe("emp_prathap");
  });
  it("moves to the new team when the category changes", () => {
    const r = planReroute(ticket({ after: { ...facts, category: "Scheduling", subcategory: "Class Timings" } }));
    expect(r.change && r.decision.rule).toBe("scheduling");
  });
  it("keeps an owner someone picked", () => {
    const after = { ...facts, studioCode: "KHB", studioCity: "Bengaluru" };
    expect(planReroute(ticket({ after, routing: { rule: "facilities", decided_by: "manual" } }))).toEqual({ change: false, reason: "hand_picked" });
    expect(planReroute(ticket({ after, assigneeId: "emp_shifa" }))).toEqual({ change: false, reason: "hand_picked" });
    // Escalated tickets moved up by themselves, so a different owner is not a choice.
    expect(planReroute(ticket({ after, assigneeId: "emp_saachi", escalationLevel: 1 })).change).toBe(true);
  });
  it("leaves re-checks and same-team moves alone", () => {
    const after = { ...facts, studioCode: "SHQ" };
    expect(planReroute(ticket({ after }))).toEqual({ change: false, reason: "same" });
    expect(planReroute(ticket({ after: { ...facts, studioCode: "KHB" }, tags: ["recurrence-check"] })).change).toBe(false);
  });
  it("gives customer service issues a standing owner", () => {
    const p = decideOwnership({ category: "Customer Service and Communication", subcategory: "Call Handling Etiquette", title: "", description: "", studioCode: "SHQ", studioCity: null, reporterEmployeeId: null });
    expect(p?.rule).toBe("member_sales");
  });
});

describe("Email replies", () => {
  it("reads the thread ids, nearest first", () => {
    expect(replyReferences({ "In-Reply-To": "<c@x>", References: "<a@x> <b@x> <c@x>" })).toEqual(["<c@x>", "<b@x>", "<a@x>"]);
    expect(replyReferences(null)).toEqual([]);
  });
  it("takes a ticket number only from a reply", () => {
    expect(ticketNumberInReply("Re: [P57-01234] New Ticket: AC")).toBe("P57-01234");
    expect(ticketNumberInReply("Fwd: [P57-01234] New Ticket: AC")).toBe(null);
  });
  it("drops the quoted conversation", () => {
    expect(newReplyText("Fixed now.\n\nOn Fri, 25 Dec 2026 at 10:00, IRIS <a@b.c> wrote:\n> old")).toBe("Fixed now.");
    expect(newReplyText("On Monday the AC failed\nand again today")).toBe("On Monday the AC failed\nand again today");
  });
});
