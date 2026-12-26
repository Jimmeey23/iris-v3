import { describe, expect, it } from "bun:test";
import type { Ticket } from "../../src/lib/iris/sample-tickets";
import { greeting, pickStarters, relevantStudios, starterPool, type ChatContext } from "../../src/lib/iris/chat-starters";
import { handoverNote, matchCommands, planMyDay } from "../../src/lib/iris/chat-commands";
import { buildToday } from "../../src/lib/iris/today";
import { routeDeterministic } from "../../src/lib/iris/intent-router";
import type { CurrentUser } from "../../src/lib/iris/store";

const now = new Date("2027-01-06T05:00:00Z"); // Wednesday 10:30 in the studio
const ago = (h: number) => new Date(+now - h * 3_600_000).toISOString();
let n = 100;
const ticket = (o: Partial<Ticket> = {}) =>
  ({ id: `t${++n}`, ticketId: `P57-00${n}`, title: "AC warm", category: "Repair", subcategory: "HVAC", priority: "P2", status: "in_progress", slaStatus: "on_track", tags: [], studioCode: "KH",
    assigneeId: "x", assigneeIds: ["x"], reporterId: "y", escalationLevel: 0, createdAt: ago(100), updatedAt: ago(1), activities: [], comments: [], collectedInfo: {}, ...o }) as unknown as Ticket;
const user = (o: Partial<CurrentUser> = {}) => ({ id: "me", userId: "u", email: "", name: "Dev Mehta", role: "", tier: "manager", studioCodes: [], ...o }) as CurrentUser;
const context = (tickets: Ticket[], u = user(), at = now): ChatContext => ({
  user: u, tickets, now: at, ownerName: (id) => (id === "x" ? "Asha Rao" : null), studioName: (c) => (c === "KH" ? "Kwality House" : c),
  studios: relevantStudios(u, tickets), today: buildToday(tickets, { me: u.id, scope: "mine", canAssign: u.tier !== "executive", ownerName: () => null, now: at }),
});
const mine = (o: Partial<Ticket> = {}) => ticket({ assigneeId: "me", assigneeIds: ["me"], ...o });

describe("Opening line", () => {
  const late = mine({ title: "Refund missing", slaStatus: "breached", slaResolutionTarget: new Date(ago(50)) });
  it("leads with the ticket that matters most, by name, and stays short", () => {
    const g = greeting(context([late]), null, () => 0);
    expect(g).toContain("Dev");
    expect(g).toContain(late.ticketId);
    expect(g.split(/\s+/).length).toBeLessThan(28);
  });
  it("never repeats the last one, and differs between people", () => {
    const c = context([late]);
    for (let i = 0; i < 40; i++) expect(greeting(c, greeting(c, null, () => 0))).not.toBe(greeting(c, null, () => 0));
    expect(greeting(context([late], user({ id: "z", name: "Nina Paul" })), null, () => 0)).not.toContain(late.ticketId);
  });
  it("tells someone with nothing due where their report is", () => {
    const seen = new Set(Array.from({ length: 60 }, () => greeting(context([ticket({ reporterId: "me" })]))));
    expect([...seen].some((g) => /is with Asha/.test(g))).toBe(true);
  });
});

describe("Quick starts", () => {
  const tickets = [mine({ slaStatus: "breached", slaResolutionTarget: new Date(ago(50)) }), ...["HVAC", "HVAC", "HVAC", "Refund", "Audio"].map((subcategory) => ticket({ subcategory })), ticket({ assigneeId: undefined, assigneeIds: [] })];
  it("shows four different things and replaces what was seen before", () => {
    const pool = starterPool(context(tickets));
    const a = pickStarters(pool, 4);
    expect(new Set(a.map((s) => s.family)).size).toBe(4);
    const b = pickStarters(pool, 4, { recent: a.map((s) => s.id) });
    expect(b.some((s) => a.some((x) => x.id === s.id))).toBe(false);
  });
  it("only ever starts a new ticket, and never sends anything", () => {
    for (const tier of ["manager", "executive"] as const) {
      for (const s of starterPool(context(tickets, user({ tier })))) {
        expect(s.label).toStartWith("Report: ");
        expect(s.fill).toEndWith(": ");
        expect(Object.keys(s).sort()).toEqual(["family", "fill", "id", "label", "weight"]);
      }
    }
  });
  it("still has enough to keep changing when there are no tickets", () => {
    const pool = starterPool(context([]));
    const shown = pickStarters(pool, 8);
    expect(shown.length).toBe(8);
    expect(pickStarters(pool, 8, { not: shown }).length).toBe(8);
  });
});

describe("Shortcuts", () => {
  it("finds commands and hides manager ones", () => {
    expect(matchCommands("/over", true)[0].id).toBe("overdue");
    expect(matchCommands("/unas", false)).toEqual([]);
    expect(matchCommands("over", true)).toEqual([]);
  });
  it("plans the day from the ranked list", () => {
    expect(planMyDay(context([mine({ priority: "P0" })]).today)).toMatch(/1\. \*\*P57-/);
    expect(planMyDay(context([]).today)).toBe("Nothing needs you right now.");
  });
  it("writes a handover without trainer tickets or other studios", () => {
    const note = handoverNote([ticket({ priority: "P0", title: "Leak" }), ticket({ priority: "P0", title: "SECRET", departmentCode: "TRN" }), ticket({ priority: "P0", title: "ELSEWHERE", studioCode: "SHQ" })], {
      studio: "KH", studioName: "Kwality House", ownerName: () => null, aboutTrainer: (t) => t.departmentCode === "TRN", now,
    });
    expect(note).toContain("Leak");
    expect(note).not.toMatch(/SECRET|ELSEWHERE/);
  });
});

describe("Routing quick starts", () => {
  const route = (text: string) => routeDeterministic(text, { user: user(), pendingDraft: null, fetchJson: async () => ({}) as never });
  it("lists overdue tickets but leaves counts by date and summaries to the server", async () => {
    expect((await route("Overdue tickets at Kwality House"))?.rule).toBe("Ticket queue");
    expect(await route("How many tickets this week at Kwality House?")).toBeNull();
    expect(await route("Summarise the open tickets at Kwality House: what to fix first")).toBeNull();
  });
});
