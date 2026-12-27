import { describe, expect, it } from "bun:test";
import { ISSUE_GROUPS, ISSUE_TYPES, issueTypeFor, issueTypeGaps, searchIssueTypes } from "../../src/lib/iris/issue-types";
import { essentialMissing } from "../../src/lib/iris/intake-schema";

describe("Issue types", () => {
  it("stand for every category and sub-category exactly once", () => {
    expect(issueTypeGaps()).toEqual({ missing: [], unknown: [], repeated: [] });
  });
  it("stay a short list with unique names", () => {
    expect(ISSUE_GROUPS.length).toBeLessThanOrEqual(12);
    expect(ISSUE_TYPES.length).toBeLessThanOrEqual(80);
    expect(new Set(ISSUE_TYPES.map((t) => t.id)).size).toBe(ISSUE_TYPES.length);
  });
  it("show an older sub-category as its type", () => {
    expect(issueTypeFor("Tech Issues", "Mic Not Working")?.label).toBe("Sound, mic or music");
    expect(issueTypeFor("Tech Issues", "Something renamed")).toBe(null);
  });
  it("are found by everyday words and by old names", () => {
    expect(searchIssueTypes("mic")[0].label).toBe("Sound, mic or music");
    expect(searchIssueTypes("odour")[0].label).toBe("Cleaning, hygiene or bad smell");
    expect(searchIssueTypes("late").map((t) => t.label)).not.toContain("Posters, print or branding");
    expect(searchIssueTypes("zzzz")).toEqual([]);
  });
});

describe("What a report must have", () => {
  it("never asks for more than four answers besides the type", () => {
    for (const t of ISSUE_TYPES) expect(essentialMissing({ category: t.category, subcategory: t.subcategory }).length).toBeLessThanOrEqual(4);
  });
  it("asks for the studio and the time of a repair, not the admin detail", () => {
    const s = { category: "Repair and Maintenance", subcategory: "AC & Ventilation Repairs" };
    expect(essentialMissing(s).map((f) => f.key)).toEqual(["studio", "when"]);
    expect(essentialMissing({ ...s, studioCode: "KH", when: "Today" })).toEqual([]);
  });
});
