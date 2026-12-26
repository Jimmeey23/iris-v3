import { describe, expect, test } from "bun:test";
import { parseSteps, ticketFacts } from "@/lib/iris/ticket-facts";
import { detailsFromText } from "@/lib/iris/intake-details";
import { missingFields } from "@/lib/iris/intake-schema";

const speaker = {
  title: "Speaker fault reported by instructor",
  description:
    "Facing issue with speaker, raised by Instructor.\n\nDetails captured\nDevice: Speakers\nAudio problem: Battery / charging\nClasses affected: Don't know\nAffecting member experience?: Yes, slightly\nTemporary workaround: Still in use and Instructor Meera got her own speaker for the class\n\nContext\nWhen: Earlier this week\nStudio: Test Studio · Main Floor",
  collectedInfo: {
    _ai: { summary: "x", facts: [{ label: "Fault", value: "Battery / charging" }, { label: "Informed", value: "Vikram" }] },
    intake: {
      when: "Earlier this week",
      details: { audioDevice: "Speakers", audioIssue: "Battery / charging", classesAffected: "Don't know", memberImpact: "Yes, slightly", workaround: "Still in use and Instructor Meera got her own speaker for the class", expectedResolution: "2026-12-31" },
    },
    agentDraft: true,
  },
};
const rows = (f: ReturnType<typeof ticketFacts>) => Object.fromEntries(f.groups.flatMap((g) => g.rows.map((r) => [r.label, r.value])));

describe("ticket facts", () => {
  test("shows nested intake answers once each, and pulls the instructor's name out of the text", () => {
    const f = ticketFacts(speaker);
    const r = rows(f);
    expect(r["Instructor mentioned"]).toBe("Meera");
    expect(r["Audio problem"]).toBe("Battery / charging");
    expect(r["Expected resolution date"]).toBe("31 Dec 2026");
    expect(r.Informed).toBe("Vikram");
    expect(r.Fault).toBeUndefined();
    const labels = f.groups.flatMap((g) => g.rows.map((x) => x.label));
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).not.toContain("Agent draft");
  });
  test("says which people were never named, and what the reporter didn't know", () => {
    expect(ticketFacts(speaker).unnamed.map((u) => u.label)).toEqual(["Members affected"]);
    expect(ticketFacts(speaker).notKnown).toEqual(["Classes affected"]);
    const bare = ticketFacts({ title: "Mic issue", description: "Mic cutting out, reported by the instructor.", collectedInfo: {} });
    expect(bare.unnamed.map((u) => u.label)).toEqual(["Instructor"]);
    const filled = ticketFacts({ ...speaker, comments: [{ content: "Members affected: Riya, Tara" }] });
    expect(filled.unnamed).toEqual([]);
    expect(rows(filled)["Members affected"]).toBe("Riya, Tara");
  });
  test("older flat form answers still show, and named members are not flagged", () => {
    const f = ticketFacts({ title: "Refund", description: "The member asked for a refund.", affectedClient: "Riya Shah", collectedInfo: { paymentAmount: "4500", affectedClient: "Riya Shah", memberContact: "N/A", title: "Refund" } });
    expect(rows(f)).toEqual({ Member: "Riya Shah", "Amount (₹)": "4500" });
    expect(f.unnamed).toEqual([]);
  });
  test("numbered text becomes steps; prose does not", () => {
    expect(parseSteps("1. Check it.\n2. Mixer: channel not muted")).toEqual([{ lead: null, text: "Check it." }, { lead: "Mixer", text: "Channel not muted" }]);
    expect(parseSteps("Call the vendor and wait.")).toBeNull();
  });
});

describe("who raised it", () => {
  const state = (details: Record<string, string>) => ({ category: "Repair and Maintenance", subcategory: "Audio, Mic & Headphone Malfunction", studioCode: "KH", area: "Studio 1", when: "Today", details });
  test("a report raised by an instructor asks for the name; one I noticed does not", () => {
    expect(detailsFromText("Speaker issue raised by instructor").reportedBy).toBe("Trainer");
    expect(detailsFromText("member reported trainer misbehaviour in class today").observedBy).toBe("Member");
    expect(missingFields(state({ reportedBy: "Trainer" })).map((f) => f.key)).toContain("raisedByName");
    expect(missingFields(state({ reportedBy: "I noticed it" })).map((f) => f.key)).not.toContain("raisedByName");
    expect(missingFields(state({ memberImpact: "Yes, slightly" })).map((f) => f.key)).toContain("affectedMembers");
  });
});
