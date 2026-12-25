import { describe, expect, it } from "bun:test";
import { NAV_SECTIONS, VIEW_LABELS, isLocked, sectionOf } from "../../src/lib/iris/nav";
import { VIEW_PATH } from "../../src/lib/iris/routes";
import { feedbackState, waitingOnMe } from "../../src/lib/iris/ticket-rules";

describe("Menu", () => {
  it("reaches every screen exactly once", () => {
    const views = NAV_SECTIONS.flatMap((s) => s.views.map((v) => v.view));
    expect([...views].sort()).toEqual((Object.keys(VIEW_PATH) as typeof views).sort());
    expect(Object.keys(VIEW_LABELS).length).toBe(views.length);
  });
  it("opens each section on a screen everyone can use", () => {
    for (const s of NAV_SECTIONS) expect(isLocked(s.views[0], "executive")).toBe(false);
  });
  it("keeps the role locks", () => {
    const v = (x: string) => NAV_SECTIONS.flatMap((s) => s.views).find((y) => y.view === x)!;
    expect([isLocked(v("trainers"), "manager"), isLocked(v("trainers"), "admin")]).toEqual([true, false]);
    expect([isLocked(v("email_templates"), "executive"), isLocked(v("email_templates"), "manager")]).toEqual([true, false]);
    expect(sectionOf("radar")?.id).toBe("insights");
  });
});

describe("Feedback state", () => {
  it("goes from shared, to read, to done", () => {
    expect(feedbackState([])).toBe("shared");
    expect(feedbackState([{ doneAt: null }])).toBe("read");
    expect(feedbackState([{ doneAt: null }, { doneAt: "2026-12-01" }])).toBe("done");
  });
});

describe("Waiting on me", () => {
  const t = { status: "open", assigneeId: "me", tags: [], slaResolutionTarget: "2099-01-01" };
  it("is work I own that has not started, or is late or close to it", () => {
    expect(waitingOnMe(t, "me")).toBe(true);
    expect(waitingOnMe(t, "you")).toBe(false);
    expect(waitingOnMe({ ...t, status: "in_progress" }, "me")).toBe(false);
    expect(waitingOnMe({ ...t, status: "in_progress", slaStatus: "at_risk" }, "me")).toBe(true);
    expect(waitingOnMe({ ...t, status: "closed" }, "me")).toBe(false);
  });
});
