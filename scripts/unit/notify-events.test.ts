import { describe, expect, it } from "bun:test";
import { RULE_EVENT, statusEvent, type NotifyEvent } from "../../src/lib/iris/notify-events";
import { renderNotificationEmail, type RecipientRole, type RenderNotificationInput } from "../../src/lib/iris/email-renderer";

describe("Notification status events", () => {
  it("maps the notifying stages", () => {
    expect(statusEvent("open", "in_progress")).toBe("status_in_progress");
    expect(statusEvent("in_progress", "awaiting_response")).toBe("status_awaiting_response");
    expect(statusEvent("in_progress", "resolved")).toBe("status_resolved");
    expect(statusEvent("resolved", "closed")).toBe("status_closed");
    expect(statusEvent("open", "escalated")).toBe("escalated");
  });

  it("detects a reopen from resolved or closed", () => {
    expect(statusEvent("resolved", "open")).toBe("status_reopened");
    expect(statusEvent("closed", "in_progress")).toBe("status_reopened");
    expect(statusEvent("closed", "open")).toBe("status_reopened");
  });

  it("ignores no-ops and non-notifying moves", () => {
    expect(statusEvent("open", "open")).toBe(null);
    expect(statusEvent(null, "open")).toBe(null);
    expect(statusEvent("open", "resolved")).toBe("status_resolved");
    expect(statusEvent("in_progress", "open")).toBe(null);
  });

  it("every event has a notification_rules name (Settings > Notifications stays complete)", () => {
    const events = [
      "ticket_created",
      "ticket_assigned",
      "owner_added",
      "department_added",
      "status_in_progress",
      "status_awaiting_response",
      "status_resolved",
      "status_closed",
      "status_reopened",
      "comment_added",
      "escalated",
      "sla_at_risk",
      "sla_breached",
      "update_due",
      "update_missed",
      "safety_overdue",
      "late_review",
      "sla_extension_requested",
      "sla_extension_decided",
    ] as const;
    expect(Object.keys(RULE_EVENT).sort()).toEqual([...events].sort());
    for (const name of Object.values(RULE_EVENT)) expect(typeof name).toBe("string");
  });
});

describe("Notification copy fits its reader", () => {
  const ticket = { id: "t1", ticketId: "P57-00001", title: "AC fault", priority: "P2", status: "open", assigneeName: "Arjun Pillai", ownerNames: ["Arjun Pillai"], slaResolutionTarget: "2026-12-30T12:00:00.000Z" };
  const render = (event: NotifyEvent, role: RecipientRole, extra: Partial<RenderNotificationInput> = {}) => renderNotificationEmail({ event, ticket, recipient: { name: "Aarav", role }, ...extra });

  it("only tells the new owner that a ticket is theirs", () => {
    expect(render("ticket_assigned", "owner").subject).toContain("Assigned to you");
    expect(render("ticket_assigned", "reporter").subject).not.toContain("to you");
    expect(render("ticket_assigned", "previous_owner").subject).toContain("Handed over");
    expect(render("owner_added", "watcher").text).not.toContain("You have been added");
  });

  it("keeps the owner responsible when a ticket escalates", () => {
    expect(render("escalated", "owner").text).toContain("You remain responsible");
    expect(render("escalated", "manager").text).toContain("Arjun Pillai remains responsible");
  });

  it("gives anyone who must act numbered steps, in the email and the plain text", () => {
    for (const event of ["ticket_created", "ticket_assigned", "sla_at_risk", "sla_breached", "update_due", "update_missed", "safety_overdue", "late_review", "escalated"] as const) {
      const out = render(event, "owner");
      expect(out.text).toContain("What you need to do:\n1. ");
      expect(out.html).toContain("What you need to do");
      expect(out.inAppBody).toContain("P57-00001: AC fault\n");
    }
  });

  it("shows the recorded next step and the owner's new date", () => {
    const out = render("escalated", "manager", { ticket: { ...ticket, nextStep: { next: "Part arrives", who: "Voltas", followUpAt: "2026-12-29" }, latePlan: { blocking: "Part out of stock", date: "2026-12-31" } } });
    for (const s of ["Part arrives", "Voltas", "29 Dec 2026", "Part out of stock", "31 Dec 2026"]) expect(out.text).toContain(s);
  });

  it("never claims a resolution that was not recorded", () => {
    expect(render("status_resolved", "reporter").text).toContain("No resolution summary was recorded.");
  });
});
