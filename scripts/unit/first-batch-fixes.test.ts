import { afterEach, describe, expect, it } from "bun:test";
import { ASSESSMENT_TAG, INFO_ONLY_TAG, fileHostedClassFeedback, isSafetyReport, releaseInfoOnly } from "../../src/lib/server/info-only";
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

describe("Only form assessments are information only", () => {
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
  it("reopens older feedback with a new SLA once it is recategorised", async () => {
    const c = client({ category: "Trainer Feedback", priority: "P2", tags: [INFO_ONLY_TAG] });
    expect(await releaseInfoOnly(c as never, "t1")).toBe(true);
    const upd = c.calls.find((x) => x.sql.startsWith("update tickets"))!;
    expect(upd.vals[3]).toBe(true);
    expect(new Date(String(upd.vals[5])).getTime()).toBeGreaterThan(Date.now());
  });
  it("leaves form assessments and ordinary tickets alone", async () => {
    for (const row of [
      { category: "Trainer Feedback", priority: "P3", tags: [ASSESSMENT_TAG, INFO_ONLY_TAG] },
      { category: "Scheduling", priority: "P3", tags: [ASSESSMENT_TAG, INFO_ONLY_TAG] },
      { category: "Scheduling", priority: "P3", tags: [] },
    ]) expect(await releaseInfoOnly(client(row) as never, "t1")).toBe(false);
  });
  it("files hosted class feedback without closing it or taking it off the SLA", async () => {
    const c = client({});
    expect(await fileHostedClassFeedback(c as never, "t1")).toBe(true);
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].sql).not.toMatch(/info-only|set[^]*status\s*=/);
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
