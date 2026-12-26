import { expect, test } from "bun:test";
import type { PoolClient } from "pg";
import { classify } from "@/lib/server/intake";

const db = { query: async () => ({ rows: [] }) } as unknown as PoolClient;
const top = async (text: string) => {
  const r = await classify(db, text);
  return r.confident ? `${r.candidates[0].category} > ${r.candidates[0].subcategory}` : null;
};

test("trainer conduct is recognised however it is worded", async () => {
  for (const s of ["member reported trainer misbehaviour in class today", "rude trainer at bandra", "trainers misbehaving with clients"]) {
    expect(await top(s)).toBe("Trainer Feedback > Trainer Behaviour");
  }
  expect(await top("trainer said a member was rude to front desk")).not.toBe("Trainer Feedback > Trainer Behaviour");
});

test("physical misconduct is a safety report, never information-only trainer feedback", async () => {
  expect(await top("trainer touched a member inappropriately during class")).toBe("Safety and Security > Client Harassment Reports");
});
