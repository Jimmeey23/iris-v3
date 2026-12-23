import { kbFor } from "../../src/lib/iris/intake-details";
import { describe, expect, it } from "bun:test";
import { classify, extractFields } from "../../src/lib/server/intake";
import { isInfoOnlySubcategory, isSafetyReport } from "../../src/lib/server/info-only";
import { matchStudio, matchTrainer } from "../../src/lib/iris/aliases";
import { buildRichDraft, detailsFromText } from "../../src/lib/iris/intake-details";
import { inferPriority, IRIS_STUDIOS } from "../../src/lib/iris/iris-constants";
import { realMomenceId } from "../../src/lib/iris/momence-id";
import { slaPreview } from "../../src/lib/iris/sla-display";
import { pinWhen } from "../../src/lib/iris/when";

const db = { query: async () => ({ rows: [] }) } as never;
const top = async (t: string) => (await classify(db, t)).candidates[0]?.subcategory ?? null;

describe("Keyword classifier matches whole words", () => {
  it("does not read account / accident / actually / active as AC", async () => {
    for (const t of ["Client's account was charged twice", "There was an accident at reception", "She actually wants to upgrade her plan", "Member can't access her account", "Active pack not visible"]) {
      expect(await top(t)).not.toBe("AC & Ventilation Repairs");
    }
    expect(await top("Client's account was charged twice")).toBe("Stripe and Razorpay");
  });
  it("does not read lighter / follow ups as lights / UPS", async () => {
    expect(await top("Client wants lighter weights in class")).not.toBe("Studio Lighting Malfunction & Repairs");
    expect(await top("Follow ups pending for leads")).not.toBe("Electrical & Power Issues");
  });
  it("still recognises real faults", async () => {
    expect(await top("AC not cooling at Kwality")).toBe("AC & Ventilation Repairs");
    expect(await top("ac nt wrkng at kh")).toBe("AC & Ventilation Repairs");
    expect(await top("Two lights flickering in studio 1")).toBe("Studio Lighting Malfunction & Repairs");
    expect(await top("Toilet is leaking")).toBe("Washroom & Plumbing Repairs");
    expect(await top("Towels ran out")).toBe("Towel Availability Issues");
    expect(await top("Client fainted during class")).toBe("Handling of Medical Emergencies");
    expect(await top("mic not working in the 7pm class")).toBe("Audio Issues");
    expect(await top("Member refund pending since Monday")).toBe("Stripe and Razorpay");
    expect(await top("Main door lock is jammed")).toBe("Doors, Locks & Fixture Repairs");
  });
  it("raises P0 for real emergencies only", () => {
    const urgent = (t: string) => extractFields(t, []).urgent;
    expect(urgent("Two staff fired after an argument")).toBeUndefined();
    expect(urgent("Nobody was injured")).toBeUndefined();
    expect(urgent("Client injured her knee")).toBe("P0");
    expect(urgent("There is a fire in the pantry")).toBe("P0");
    expect(urgent("Phone stolen from the locker room")).toBe("P0");
  });
});

describe("Safety beats the information-only rule", () => {
  it("keeps injuries, harassment and P0 open", () => {
    expect(isInfoOnlySubcategory("Hands-on Adjustments", "Trainer Feedback", "Member was injured by the adjustment")).toBe(false);
    expect(isInfoOnlySubcategory("Trainer Behaviour", "Trainer Feedback", "Trainer harassed a member")).toBe(false);
    expect(isInfoOnlySubcategory("Trainer Behaviour", "Trainer Feedback", "rude", "P0")).toBe(false);
  });
  it("still files ordinary trainer feedback for information", () => {
    expect(isInfoOnlySubcategory("Trainer Punctuality Issues", "Trainer Feedback", "Trainer was 5 minutes late")).toBe(true);
    expect(isInfoOnlySubcategory("Injury Prevention and Safety", "Trainer Feedback", "Great cueing on injury prevention. Injury: No injury")).toBe(true);
    expect(isSafetyReport("Client mood: Threatening to leave")).toBe(false);
  });
});

describe("Names, studios and moods", () => {
  it("maps the Bengaluru areas to the right studio", () => {
    expect(matchStudio("AC broken at Indiranagar")).toBe("CCB");
    expect(matchStudio("Lavelle Road")).toBe("KHB");
    expect(matchStudio("Kenkere House")).toBe("KHB");
  });
  it("only treats everyday words as nicknames when used as a name", () => {
    expect(matchTrainer("She had chai at the desk")).toBeNull();
    expect(matchTrainer("rich client unhappy")).toBeNull();
    expect(matchTrainer("trainer rich was late")).toBe("Richard D'Costa");
    expect(matchTrainer("Karan was late")).toBe("Karan Bhatia");
  });
  it("does not mark a client as leaving for leaving early", () => {
    expect(detailsFromText("Member wants to leave early on Friday").sentiment).toBe(undefined as never);
    expect(detailsFromText("The review meeting is on Monday").sentiment).toBe(undefined as never);
    expect(detailsFromText("She wants to cancel her membership").sentiment).toBe("Threatening to leave");
  });
  it("offers every studio in forms and rates injuries as critical", () => {
    expect(IRIS_STUDIOS.map((s) => s.name)).toContain("Pop Up Studio");
    expect(inferPriority("Member Injury During Class")).toBe("critical");
  });
});

describe("Dates, SLA and draft payload", () => {
  const now = new Date("2026-12-23T04:00:00Z"); // Wed 23 Dec, 9:30am IST
  it("pins relative dates", () => {
    expect(pinWhen("Today", now)).toBe("Today (23 Dec 2026)");
    expect(pinWhen("yesterday 7pm", now)).toBe("yesterday 7pm (22 Dec 2026)");
    expect(pinWhen("monday", now)).toBe("monday (21 Dec 2026)");
    expect(pinWhen("22 Dec 2026", now)).toBe("22 Dec 2026");
    expect(pinWhen("", now)).toBe("");
  });
  it("shows the same SLA the server applies", () => {
    expect(slaPreview("P0", now)).toMatchObject({ response: "30 min", resolution: "8 hours" });
    const p3 = slaPreview("P3", now);
    expect(p3.resolution).toBe("5 business days");
    expect(p3.resolveBy.toISOString()).toBe("2026-12-28T04:00:00.000Z");
  });
  it("never stores the hand-typed marker as an identity, and keeps a chosen priority", () => {
    expect(realMomenceId("manual")).toBeUndefined();
    expect(realMomenceId("mum:12")).toBe("mum:12");
    const state = {
      text: "Billing query", category: "Pricing and Memberships", subcategory: null, department: "SCS", priority: "P1", prioritySuggested: false,
      studioCode: "KH", when: "Today", classFormat: null, title: "Billing", member: { id: "manual", name: "Asha" }, session: null, trainer: null,
      clientNameHint: null, trainerNameHint: null, suggestions: [], taxonomy: [], detectedBy: "rules", done: false, details: {},
    } as never;
    const { draft } = buildRichDraft(state, { id: "u", userId: "u", email: "", name: "T", role: "R", tier: "admin" });
    expect(draft.clientMomenceId).toBe(undefined as never);
    expect(draft.affectedClient).toBe("Asha");
    expect(draft.manualPriority).toBe(true);
    expect(draft.description).not.toContain("manual");
    expect(draft.description).toMatch(/When: Today \(\d/);
  });
});

describe("Suggested guides", () => {
  it("never offers a guide just because the category matches", () => {
    expect(kbFor("Repair and Maintenance", "AC & Ventilation Repairs")?.subcategory).toBe("AC & Ventilation");
    expect(kbFor("Repair and Maintenance", "PowerCycle Bike Malfunction & Repairs")?.id).toBe("KB-010");
    expect(kbFor("Safety and Security", "Security Guard Issues")).toBeUndefined();
    expect(kbFor("Repair and Maintenance", null)).toBeUndefined();
  });
});
