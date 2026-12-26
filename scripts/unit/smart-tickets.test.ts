import { describe, expect, it } from "bun:test";
import { buildTimeline } from "../../src/lib/iris/timeline";
import type { Ticket } from "../../src/lib/iris/sample-tickets";
import { parseFollowUp, validFollowUp } from "../../src/lib/iris/follow-up";
import { cleanNextStep, nextStepFor } from "../../src/lib/iris/next-step";
import { cleanProposal, proposeByRules } from "../../src/lib/iris/ticket-update";
import { findDuplicates } from "../../src/lib/iris/duplicates";
import { buildToday } from "../../src/lib/iris/today";
import { findPatterns, ordinal, ROOT_CAUSE_TAG } from "../../src/lib/iris/patterns";
import { cleanQuery, inRange, isSearchOnly, matchesSearch, parseTicketQuery } from "../../src/lib/iris/nl-filters";
import { subjectOf } from "../../src/lib/iris/ticket-subject";

// Wednesday 16 Dec 2026, 3pm in Mumbai.
const NOW = new Date("2026-12-16T09:30:00Z");
const ago = (h: number) => new Date(+NOW - h * 3_600_000).toISOString();
let n = 0;
const ticket = (p: Partial<Ticket> = {}): Ticket => ({
  id: `t${++n}`, ticketId: `P57-${n}`, title: "AC not cooling", description: "", category: "Repair and Maintenance", subcategory: "HVAC",
  priority: "P2", status: "in_progress", studioCode: "KH", assigneeId: "e1", reporterId: "e9", slaStatus: "on_track",
  slaResolutionTarget: new Date(+NOW + 72 * 3_600_000), escalationLevel: 0, source: "manual", createdAt: ago(24), updatedAt: ago(1),
  tags: [], activities: [], comments: [], ...p,
} as Ticket);

describe("follow-up dates", () => {
  it("reads the next date, in studio time", () => {
    expect(parseFollowUp("Vendor came, part arrives Friday", NOW)).toBe("2026-12-18");
    expect(parseFollowUp("will call her tomorrow", NOW)).toBe("2026-12-17");
    expect(parseFollowUp("back in 2 weeks", NOW)).toBe("2026-12-30");
    expect(parseFollowUp("delivery on 3rd Jan", NOW)).toBe("2027-01-03");
    // 11:30pm UTC is already the next morning in Mumbai.
    expect(parseFollowUp("tomorrow", new Date("2026-12-16T23:30:00Z"))).toBe("2026-12-18");
  });
  it("ignores past mentions and impossible dates", () => {
    expect(parseFollowUp("vendor came on Monday", NOW)).toBeNull();
    expect(parseFollowUp("came Monday, returning Thursday", NOW)).toBe("2026-12-17");
    expect(parseFollowUp("bike 8 is clicking", NOW)).toBeNull();
    expect(validFollowUp("2026-02-31", NOW)).toBeNull();
    expect(validFollowUp("2026-12-15", NOW)).toBeNull();
    expect(validFollowUp("2028-01-01", NOW)).toBeNull();
  });
});

describe("next step", () => {
  const stored = cleanNextStep({ waitingOn: "vendor", who: "Voltas", next: "Ops confirms the visit.", followUpAt: "2026-12-18" }, { by: "ai", status: "in_progress", now: new Date(ago(26)) })!;
  it("shows the stored line until something newer happens", () => {
    const t = ticket({ collectedInfo: { _next: stored } });
    expect(nextStepFor(t, "Asha", NOW)).toMatchObject({ waiting: "Waiting on Voltas since yesterday", next: "Ops confirms the visit.", tone: "wait", external: true, source: "ai" });
    const newer = ticket({ collectedInfo: { _next: stored }, comments: [{ author: "A", content: "x", isInternal: true, timestamp: ago(1) }] });
    expect(nextStepFor(newer, "Asha", NOW)).toMatchObject({ source: "rules", followUpAt: "2026-12-18" });
    expect(nextStepFor(ticket({ status: "awaiting_response", collectedInfo: { _next: stored } }), null, NOW).source).toBe("rules");
    expect(nextStepFor(ticket({ status: "escalated", collectedInfo: { _next: stored } }), null, NOW).source).toBe("ai");
  });
  it("always has an answer without AI", () => {
    expect(nextStepFor(ticket({ assigneeId: undefined }), null, NOW).waiting).toBe("Nobody owns this yet");
    expect(nextStepFor(ticket({ status: "resolved", resolvedAt: new Date(ago(2)) }), "Asha", NOW).tone).toBe("done");
    expect(nextStepFor(ticket({ tags: ["info-only"], status: "closed", collectedInfo: { _next: stored } }), "Asha", NOW).tone).toBe("info");
    expect(nextStepFor(ticket({ createdAt: ago(200) }), "Asha", NOW).waiting).toStartWith("No update since");
  });
  it("keeps the start of an ongoing wait and rejects junk", () => {
    const again = cleanNextStep({ waitingOn: "vendor", who: null, next: "Chase again." }, { by: "ai", status: "in_progress", now: NOW, previous: stored })!;
    expect(again.since).toBe(stored.since);
    expect(cleanNextStep({ waitingOn: "aliens", next: "x" }, { by: "ai", status: "open", now: NOW })).toBeNull();
    expect(cleanNextStep({ waitingOn: "owner", next: " " }, { by: "ai", status: "open", now: NOW })).toBeNull();
  });
});

describe("talk to update", () => {
  it("proposes waiting, working and done", () => {
    expect(proposeByRules("Vendor came, part arrives Friday", "in_progress", NOW)).toMatchObject({ status: "awaiting_response", waitingOn: "vendor", followUpAt: "2026-12-18" });
    expect(proposeByRules("Looking into it", "open", NOW)).toMatchObject({ status: "in_progress", waitingOn: "owner" });
    expect(proposeByRules("Replaced the pedal, working fine", "in_progress", NOW)).toMatchObject({ status: "resolved", waitingOn: "nobody", followUpAt: null });
  });
  it("does not call unfinished work done", () => {
    expect(proposeByRules("still not fixed", "in_progress", NOW).status).toBeNull();
    expect(proposeByRules("will be fixed tomorrow by the technician", "in_progress", NOW).status).toBe("awaiting_response");
  });
  it("never lets the AI close, escalate or reprioritise", () => {
    const p = cleanProposal({ status: "closed", priority: "P3", note: "", waitingOn: "x", next: "", followUpAt: "2020-01-01" }, { text: "Looking into it", currentStatus: "in_progress", source: "ai", now: NOW });
    expect(p).toMatchObject({ status: null, note: "Looking into it", waitingOn: "owner", followUpAt: null });
    expect(p).not.toHaveProperty("priority");
  });
});

describe("already reported?", () => {
  const report = { text: "The AC in Studio 2 is not cooling", category: "Repair and Maintenance", subcategory: "HVAC", studioCode: "KH", area: "Studio 2" };
  it("finds the same thing in the same place", () => {
    const hit = ticket({ title: "AC not working in Studio 2" });
    expect(findDuplicates(report, [hit], NOW).map((m) => m.ticket.id)).toEqual([hit.id]);
  });
  it("skips other rooms, studios, numbers and finished tickets", () => {
    expect(findDuplicates(report, [ticket({ title: "AC warm in Studio 1" }), ticket({ studioCode: "SHQ" }), ticket({ status: "resolved" }), ticket({ createdAt: ago(24 * 90) })], NOW)).toEqual([]);
    expect(findDuplicates({ text: "bike 3 pedal loose", studioCode: "KH", subcategory: "Bike" }, [ticket({ title: "Bike 8 pedal loose", subcategory: "Bike" })], NOW)).toEqual([]);
  });
  it("never offers trainer or hosted-class feedback", () => {
    const t = ticket({ category: "Trainer Feedback", title: "AC comment by trainer" });
    expect(findDuplicates(report, [t, ticket({ tags: ["info-only"] })], NOW)).toEqual([]);
    expect(findDuplicates({ ...report, category: "Trainer Feedback" }, [ticket()], NOW)).toEqual([]);
  });
  it("does not join two different members' problems", () => {
    const other = ticket({ title: "Refund not received", category: "Pricing and Memberships", subcategory: "Refund", affectedClient: "Riya Shah" });
    const mine = { text: "Refund not received", category: "Pricing and Memberships", subcategory: "Refund", studioCode: "KH" };
    expect(findDuplicates({ ...mine, memberName: "Tara Mehta" }, [other], NOW)).toEqual([]);
    expect(findDuplicates({ ...mine, memberName: "riya shah" }, [other], NOW)).toHaveLength(1);
  });
});

describe("today", () => {
  const opts = { me: "e1", scope: "mine" as const, canAssign: true, ownerName: () => "Asha", now: NOW };
  const next = (followUpAt: string | null) => ({ _next: { waitingOn: "vendor", who: null, since: ago(48), next: "Chase", followUpAt, by: "person", at: ago(2), status: "in_progress" } });
  it("sorts tickets into do now, waiting and watch", () => {
    const crit = ticket({ priority: "P0" });
    const late = ticket({ slaStatus: "breached", slaResolutionTarget: new Date(ago(50)) });
    const waiting = ticket({ collectedInfo: next("2026-12-20") });
    const due = ticket({ collectedInfo: next("2026-12-16") });
    const fine = ticket();
    const orphan = ticket({ assigneeId: undefined });
    const r = buildToday([fine, waiting, due, late, crit, orphan], opts);
    expect(r.now.map((i) => i.ticket.id)).toEqual([crit.id, orphan.id, due.id, late.id]);
    expect(r.now[3].reason).toBe("Overdue by 2d. Say what's holding it up and give a new date");
    expect(r.now[1].action.kind).toBe("assign");
    expect(r.waiting.map((i) => i.ticket.id)).toEqual([waiting.id]);
    expect(r.watch.map((i) => i.ticket.id)).toEqual([fine.id]);
  });
  it("leaves out finished, imported, info-only and other people's tickets", () => {
    const r = buildToday([ticket({ status: "closed" }), ticket({ legacy: true }), ticket({ tags: ["info-only"] }), ticket({ assigneeId: "e2" })], opts);
    expect([...r.now, ...r.waiting, ...r.watch]).toEqual([]);
    expect(buildToday([ticket({ assigneeId: "e2" })], { ...opts, scope: "all" }).watch).toHaveLength(1);
  });
});

describe("patterns", () => {
  const name = () => "Kwality House, Kemps Corner";
  const ac = (h: number, p: Partial<Ticket> = {}) => ticket({ title: "AC not cooling in Studio 2", createdAt: ago(h), ...p });
  it("names the thing, the place and the count", () => {
    const [p] = findPatterns([ac(10), ac(100, { status: "resolved" }), ac(200), ac(300)], name, NOW);
    expect(p.headline).toBe("4th AC issue at Studio 2, Kwality House in 30 days");
    expect(p.openCount).toBe(3);
  });
  it("needs three, inside the window, and stops once a root-cause ticket is open", () => {
    expect(findPatterns([ac(1), ac(2), ac(24 * 40)], name, NOW)).toEqual([]);
    const three = [ac(1), ac(2), ac(3)];
    const [p] = findPatterns(three, name, NOW);
    expect(findPatterns([...three, ticket({ title: "Fix the root cause", tags: [ROOT_CAUSE_TAG], collectedInfo: { patternKey: p.key } })], name, NOW)).toEqual([]);
    expect(findPatterns([1, 2, 3].map((h) => ac(h, { tags: ["info-only"] })), name, NOW)).toEqual([]);
  });
  it("counts correctly", () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]));
  it("reads the subject", () => {
    expect(subjectOf("Bike #8 clicking")).toMatchObject({ key: "bike", number: 8 });
    expect(subjectOf("Member was sent back twice")).toBeNull();
  });
});

describe("plain-language search", () => {
  const parse = (s: string) => parseTicketQuery(s, { categories: ["Repair and Maintenance"], departments: [{ code: "FAC", name: "Facilities" }], now: NOW });
  it("turns a sentence into filters", () => {
    expect(parse("Unresolved bike issues in Bandra this month")).toMatchObject({ sure: true, query: { scope: "open", search: "bike", studio: ["SHQ"], from: "2026-12-01", to: null } });
    expect(parse("my overdue tickets")).toMatchObject({ sure: true, query: { scope: "open", search: "", quick: ["breached", "mine"] } });
    expect(parse("resolved P1 at Kemps last week").query).toMatchObject({ scope: "done", priority: ["P1"], studio: ["KH"], from: "2026-12-07", to: "2026-12-13", search: "" });
    expect(parse("last month").query).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(parse("facilities team in the last 10 days").query).toMatchObject({ department: ["FAC"], from: "2026-12-06", search: "" });
  });
  it("knows when it is out of its depth", () => expect(parse("members angry because their credits vanished after freezing").sure).toBe(false));
  it("keeps only real options from the AI", () => {
    expect(cleanQuery({ scope: "x", studio: ["KH", "ZZ"], quick: ["mine", "drop"], from: "soon", search: "  ac  " }, { studios: ["KH"], departments: [], categories: [] }))
      .toMatchObject({ scope: "all", studio: ["KH"], quick: ["mine"], from: null, search: "ac" });
  });
  it("matches words, not fragments", () => {
    expect(matchesSearch(["Pedal loose on bike 4"], "bike pedal")).toBe(true);
    expect(matchesSearch(["Member asked for her money back"], "ac")).toBe(false);
    expect(matchesSearch(["Aircon warm in studio 2"], "ac")).toBe(true);
    expect(matchesSearch(["Locker jammed", "P57-00142"], "0014")).toBe(true);
    expect(matchesSearch(["Shower cold"], "bike shower")).toBe(false);
    expect(inRange("2026-12-15T20:00:00Z", "2026-12-16", null)).toBe(true);
  });
});

it("timeline merges notes and changes, newest first, without saying a comment twice", () => {
  const rows = buildTimeline({
    comments: [
      { id: "c1", author: "Asha", content: "[follow up] Called the vendor", isInternal: true, timestamp: "2026-12-20T10:00:00Z" },
      { id: "c2", author: "Asha", content: "Part ordered", isInternal: true, timestamp: "2026-12-22T10:00:00Z" },
    ],
    activities: [
      { type: "created", description: "Ticket created", timestamp: "2026-12-19T10:00:00Z" },
      { type: "comment", description: "Comment added", timestamp: "2026-12-22T10:00:00Z" },
      { type: "status_changed", description: "Status changed", timestamp: "2026-12-21T10:00:00Z" },
    ],
  } as unknown as Parameters<typeof buildTimeline>[0]);
  expect(rows.map((r) => r.text)).toEqual(["Part ordered", "Status changed", "Called the vendor", "Ticket created"]);
  // The marker stays available so an admin edit writes it back.
  expect(rows[2]).toMatchObject({ label: "Follow up", prefix: "[follow up] " });
});

it("plain words are only a search, so they never clear other filters", () => {
  expect(isSearchOnly(parseTicketQuery("bike").query)).toBe(true);
  expect(isSearchOnly(parseTicketQuery("P57-00142").query)).toBe(true);
  expect(isSearchOnly(parseTicketQuery("bike this month").query)).toBe(false);
  expect(isSearchOnly(parseTicketQuery("overdue refunds").query)).toBe(false);
});
