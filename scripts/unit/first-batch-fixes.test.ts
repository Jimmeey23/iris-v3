import { afterEach, describe, expect, it } from "bun:test";
import { INFO_ONLY_TAG, isInfoOnlySubcategory, isSafetyReport, releaseInfoOnly } from "../../src/lib/server/info-only";
import { isStaffRecipient } from "../../src/lib/server/mail-recipient";
import { sendMail } from "../../src/lib/server/mail-core";

describe("Safety words", () => {
  it("does not mistake praise for a safety report", () => {
    for (const t of [
      "Loved the warm hospitality of the team",
      "Trainer handled my old knee injury so well",
      "She collapsed the routine into 30 minutes",
      "Great modifications for a previous injury",
    ]) {
      expect(isSafetyReport(t)).toBe(false);
      expect(isInfoOnlySubcategory("Hosted Class Feedback", "Brand Feedback", t)).toBe(true);
    }
  });
  it("still catches real incidents", () => {
    for (const t of [
      "Member was taken to hospital",
      "Client was hospitalised after class",
      "She collapsed during the class",
      "He collapsed the moment class ended",
      "A member collapsed the next day",
      "The adjustment aggravated my old knee injury",
      "The trainer made my old back injury worse",
      "Member injured her knee",
      "The previous class injury was ignored",
      "She had a nosebleed",
    ]) expect(isSafetyReport(t)).toBe(true);
  });
});

describe("Leaving an information-only category", () => {
  const client = (row: Record<string, unknown>) => {
    const calls: { sql: string; vals: unknown[] }[] = [];
    return {
      calls,
      query: async (sql: string, vals: unknown[] = []) => {
        calls.push({ sql, vals });
        if (sql.startsWith("select category")) return { rows: [row] };
        if (sql.includes("sla_definitions")) {
          return { rows: [{ response_target_mins: 240, resolution_target_mins: 2520, response_target_days: null, resolution_target_days: 3, business_hours_only: true }] };
        }
        return { rows: [], rowCount: 1 };
      },
    };
  };
  it("reopens the ticket with a new SLA", async () => {
    const c = client({ category: "Scheduling", subcategory: null, priority: "P2", tags: [INFO_ONLY_TAG] });
    expect(await releaseInfoOnly(c as never, "t1")).toBe(true);
    const upd = c.calls.find((x) => x.sql.startsWith("update tickets"))!;
    expect(upd.vals[3]).toBe(true);
    expect(new Date(String(upd.vals[5])).getTime()).toBeGreaterThan(Date.now());
  });
  it("leaves feedback and ordinary tickets alone", async () => {
    for (const row of [
      { category: "Trainer Feedback", subcategory: "Engagement with Clients", priority: "P3", tags: [INFO_ONLY_TAG] },
      { category: "Brand Feedback", subcategory: "Hosted Class Feedback", priority: "P3", tags: [INFO_ONLY_TAG] },
      { category: "Scheduling", subcategory: null, priority: "P3", tags: [] },
    ]) expect(await releaseInfoOnly(client(row) as never, "t1")).toBe(false);
  });
});

describe("IRIS emails staff only", () => {
  const before = process.env.ALLOWED_EMAILS;
  afterEach(() => { if (before === undefined) delete process.env.ALLOWED_EMAILS; else process.env.ALLOWED_EMAILS = before; });
  it("allows staff addresses and listed exceptions", () => {
    process.env.ALLOWED_EMAILS = "coach@example.org";
    expect(isStaffRecipient("Someone@physique57india.com")).toBe(true);
    expect(isStaffRecipient("coach@example.org")).toBe(true);
  });
  it("refuses members, lookalikes and injected addresses", async () => {
    delete process.env.ALLOWED_EMAILS;
    for (const a of ["member@example.com", "x@physique57india.com.evil.com", "x@notphysique57india.com", "a@physique57india.com>\r\nRCPT TO:<b@example.com", "", null]) {
      expect(isStaffRecipient(a)).toBe(false);
    }
    let error = "";
    await sendMail({ to: "member@example.com", subject: "s", html: "h", text: "t" }).catch((e: Error) => { error = e.message; });
    expect(error).toContain("not a staff address");
  });
});
