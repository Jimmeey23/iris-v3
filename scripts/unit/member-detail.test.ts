import { describe, expect, it } from "bun:test";
import { isVague, memberDetailGaps } from "../../src/lib/iris/intake-schema/member-detail";
import { missingRequired, withMemberDetail } from "../../src/lib/iris/template-ticket";
import type { TemplateField } from "../../src/lib/iris/template-types";

describe("memberDetailGaps", () => {
  it("asks who and how badly once members are affected", () => {
    expect(memberDetailGaps({ memberImpact: "Yes" }, false)).toEqual(["Members affected", "How badly was it disrupted?"]);
    expect(memberDetailGaps({ memberImpact: "Yes", affectedMembers: "About 12", disruption: "Class interrupted" }, false)).toEqual([]);
  });
  it("accepts a picked member unless several people were affected", () => {
    const d = { memberImpact: "Yes", disruption: "Class interrupted" };
    expect(memberDetailGaps(d, true)).toEqual([]);
    expect(memberDetailGaps({ ...d, impact: "Whole class" }, true)).toEqual(["Members affected"]);
  });
  it("asks nothing when members are not affected", () => {
    expect(memberDetailGaps({ memberImpact: "No" }, false)).toEqual([]);
    expect(memberDetailGaps({}, false)).toEqual([]);
  });
  it("does not count vague answers", () => {
    for (const v of ["Don't know", "not sure", "members", "-", "n/a"]) expect(isVague(v)).toBe(true);
    for (const v of ["3 members", "Asha R", "whole 7am class"]) expect(isVague(v)).toBe(false);
    expect(memberDetailGaps({ memberImpact: "Yes", affectedMembers: "not sure", disruption: "Class interrupted" }, false)).toEqual(["Members affected"]);
  });
});

describe("preset forms", () => {
  const fields: TemplateField[] = [{ id: "memberImpact", label: "Affecting members?", type: "select", required: true, options: ["Yes", "No"] }];
  const draft = (values: Record<string, unknown>) => ({ title: "Speaker crackling", summary: "Crackling since morning", studio: "Kwality House, Kemps Corner", values }) as unknown as Parameters<typeof missingRequired>[1];
  it("add the member questions only when members are affected", () => {
    expect(withMemberDetail(fields, { memberImpact: "No" }).map((f) => f.id)).toEqual(["memberImpact"]);
    const shown = withMemberDetail(fields, { memberImpact: "Yes" });
    expect(shown.map((f) => f.id)).toEqual(["memberImpact", "affectedMembers", "disruption"]);
    const missing = missingRequired({ fields: shown } as unknown as Parameters<typeof missingRequired>[0], draft({ memberImpact: "Yes", affectedMembers: "not sure" }));
    expect(missing).toContain("Members affected");
    expect(missing).toContain("How badly was it disrupted?");
  });
});
