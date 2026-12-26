import { describe, expect, it } from "bun:test";
import type { Ticket } from "../../src/lib/iris/sample-tickets";
import { accountableOwner, isOverseer, latePlan, makeLatePlan, overseersOf, ownersOf, reminderDue, safety, updateState } from "../../src/lib/iris/accountability";
import { UPDATES_COUNT_FROM, bestThisWeek, buildScoreboard, onTimePct } from "../../src/lib/iris/scoreboard";
import { buildToday } from "../../src/lib/iris/today";

const NAMES: Record<string, string> = { a: "Asha", b: "Bina", m: "Manager" };
const nameOf = (id: string) => NAMES[id] ?? null;
const at = (day: number, hour = 6) => new Date(Date.UTC(2027, 0, day, hour)).toISOString(); // Jan 2027; the 4th is a Monday
const comment = (author: string, timestamp: string) => ({ id: timestamp, author, content: "x", isInternal: true, timestamp });
const ticket = (over: Partial<Ticket> = {}) =>
  ({
    id: "t", ticketId: "P57-1", title: "Leak", priority: "P2", status: "in_progress", slaStatus: "on_track", tags: [], assigneeId: "a", assigneeIds: ["a"],
    escalationLevel: 0, createdAt: at(4), updatedAt: at(4), slaResolutionTarget: at(9), activities: [], comments: [], collectedInfo: {}, ...over,
  }) as unknown as Ticket;

describe("Owner and overseers", () => {
  const t = ticket({ escalationLevel: 1, assigneeIds: ["a", "b", "m"], collectedInfo: { _overseers: [{ id: "m", level: 1 }] } });
  it("keeps the owner, and tells an overseer apart from a co-owner", () => {
    expect(ownersOf(t)).toEqual(["a", "b"]);
    expect(overseersOf(t)).toEqual([{ id: "m", level: 1 }]);
    expect(isOverseer(t, "a")).toBe(false);
  });
  it("stops counting someone as overseeing once they take over or the level drops", () => {
    expect(ownersOf({ ...t, assigneeId: "m" })).toEqual(["m", "a", "b"]);
    expect(overseersOf({ ...t, escalationLevel: 0 })).toEqual([]);
  });
  it("keeps a delay on the record of whoever had it, for that deadline only", () => {
    const taken = { ...t, assigneeId: "m", collectedInfo: { _late_owner: { id: "a", target: at(9) } } };
    expect(accountableOwner(taken)).toBe("a");
    expect(accountableOwner({ ...taken, slaResolutionTarget: new Date(at(20)) })).toBe("m");
  });
});

describe("Updates", () => {
  it("counts the owner's own comments, not the manager's", () => {
    expect(updateState(ticket(), nameOf, null, new Date(at(6, 5)))).toMatchObject({ late: false, last: null });
    expect(updateState(ticket({ comments: [comment("Manager", at(6, 5))] }), nameOf, null, new Date(at(6, 7)))!.late).toBe(true);
    expect(updateState(ticket({ comments: [comment("Asha", at(6, 5))] }), nameOf, null, new Date(at(6, 7)))!.late).toBe(false);
  });
  it("waits for a promised date, but not for more than a week", () => {
    const promised = (day: number) => updateState(ticket({ comments: [comment("Asha", at(5))], collectedInfo: { _next: { followUpAt: `2027-01-${day}` } } }), nameOf, null, new Date(at(5, 7)))!.dueAt;
    expect(+promised(10)).toBeGreaterThan(+new Date(at(9)));
    expect(+promised(30)).toBeLessThan(+new Date(at(14)));
  });
  it("asks nothing of finished, paused, information-only or unowned tickets", () => {
    for (const over of [{ status: "resolved" }, { slaStatus: "paused" }, { tags: ["info-only"] }, { assigneeId: undefined, assigneeIds: [] }] as Partial<Ticket>[])
      expect(updateState(ticket(over), nameOf, null, new Date(at(30)))).toBeNull();
  });
  it("gives a P0 8 hours to be made safe and wants news every 4 until then", () => {
    const p0 = ticket({ priority: "P0" });
    expect(safety(p0)).toEqual({ dueAt: new Date(at(4, 14)), done: null });
    expect(updateState(p0, nameOf, null, new Date(at(4, 11)))!.late).toBe(true);
    const safe = ticket({ priority: "P0", collectedInfo: { _made_safe: { at: at(4, 7), by: "a", note: "off" } } });
    expect(updateState(safe, nameOf, null, new Date(at(4, 11)))!.late).toBe(false);
    expect(safety(ticket())).toBeNull();
  });
});

describe("Late tickets", () => {
  const base = { blocking: "Part delayed", date: "2027-01-20", by: "a", priority: "P2", target: at(9), previous: null };
  it("holds once per deadline, for at most 3 working days", () => {
    const first = makeLatePlan(base, new Date(at(11)));
    expect(first.holdUntil).toBe(at(14));
    const second = makeLatePlan({ ...base, previous: first }, new Date(at(14)));
    expect(second.holdUntil).toBe(first.holdUntil);
    expect(makeLatePlan({ ...base, priority: "P0" }, new Date(at(11))).holdUntil).toBeNull();
    expect(latePlan({ collectedInfo: { _late_plan: first }, slaResolutionTarget: at(9) })).toEqual(first);
    expect(latePlan({ collectedInfo: { _late_plan: first }, slaResolutionTarget: at(25) })).toBeNull();
  });
  it("reminds at half time and the day before", () => {
    const r = (day: number, hour = 6) => reminderDue(new Date(at(4)), new Date(at(9)), new Date(at(day, hour)));
    expect([r(5), r(7), r(8, 7), r(9, 7)]).toEqual([null, "half", "day", null]);
  });
});

describe("Scoreboard and Today", () => {
  const now = new Date(at(11));
  it("scores the owner who let it go late, not whoever finished it", () => {
    const rows = buildScoreboard(
      [
        ticket({ status: "resolved", resolvedAt: new Date(at(10)) as never, assigneeId: "m", collectedInfo: { _late_owner: { id: "a", target: at(9) } } }),
        ticket({ id: "2", assigneeId: "b", assigneeIds: ["b"], status: "resolved", resolvedAt: new Date(at(5)) as never }),
      ],
      { nameOf, now },
    );
    expect(rows.map((r) => [r.id, onTimePct(r)])).toEqual([["b", 100], ["a", 0]]);
    expect(bestThisWeek(rows).map((r) => r.id)).toEqual(["b"]);
  });
  it("doesn't count silence from before updates were expected", () => {
    const old = ticket({ createdAt: "2026-12-01T06:00:00Z" as never, slaResolutionTarget: undefined });
    expect(buildScoreboard([old], { nameOf, now: UPDATES_COUNT_FROM })[0].updatesMissed).toBe(0);
    expect(buildScoreboard([old], { nameOf, now })[0].updatesMissed).toBeGreaterThan(0);
  });
  it("asks the owner for a date, and the overseer to get one", () => {
    const late = ticket({ slaStatus: "breached", status: "escalated", escalationLevel: 1, assigneeIds: ["a", "m"], collectedInfo: { _overseers: [{ id: "m", level: 1 }] } });
    const reason = (me: string, t = late) => {
      const l = buildToday([t], { me, scope: "mine", canAssign: false, ownerName: nameOf, now });
      return [l.now[0]?.reason, l.waiting[0]?.reason];
    };
    expect(reason("a")[0]).toContain("Say what's holding it up and give a new date");
    expect(reason("m")[0]).toBe("You're overseeing. Asha hasn't given a new date yet");
    const plan = makeLatePlan({ blocking: "Part delayed", date: "2027-01-13", by: "a", priority: "P2", target: at(9), previous: null }, now);
    expect(reason("m", { ...late, collectedInfo: { ...late.collectedInfo, _late_plan: plan } })[1]).toContain("Part delayed");
  });
});
