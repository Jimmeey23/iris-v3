import { expect, test } from "bun:test";
import { essentialMissing, type SchemaState } from "@/lib/iris/intake-schema";
import { planReroute, type RerouteTicket } from "@/lib/iris/reroute";
import type { StaffMember } from "@/lib/iris/trainer-routing";

// Trainer and front desk names are invented; the managers are the real routing rulebook ids.
const staff: StaffMember[] = [
  { id: "emp_anisha", name: "Anisha S", departmentCode: "TRN" },
  { id: "emp_mitali", name: "Mitali K", departmentCode: "MGT", isAdmin: true },
  { id: "emp_mrigakshi", name: "Mrigakshi J", departmentCode: "TRN", reportingManager: "Anisha S" },
  { id: "emp_vivaran", name: "Vivaran D", departmentCode: "TRN", reportingManager: "Anisha S" },
  { id: "emp_tara", name: "Tara Test", departmentCode: "TRN", reportingManager: "Vivaran D" },
  { id: "emp_desk", name: "Dev Desk", departmentCode: "SCS" },
];
const facts = { title: "Late start", description: "Tara was late", studioCode: "KH", studioCity: "Mumbai", staff, trainerName: null };
const move = (over: Partial<RerouteTicket>) =>
  planReroute({
    before: { ...facts, category: "Customer Service", subcategory: null },
    after: { ...facts, category: "Trainer Feedback", subcategory: null },
    assigneeId: "emp_desk", escalationLevel: 0, routing: { decided_by: "manual" }, ...over,
  });

test("a ticket that becomes about a trainer leaves staff, even when they were picked by hand", () => {
  const plan = move({});
  expect(plan.change && plan.decision.assigneeId).toBe("emp_vivaran");
  expect(move({ assigneeId: "emp_tara", locked: true }).change).toBe(true);
});

test("a manager or admin picked by hand stays", () => {
  expect(move({ assigneeId: "emp_mitali" })).toEqual({ change: false, reason: "hand_picked" });
});

const report = (details: Record<string, string>, over: Partial<SchemaState> = {}): SchemaState => ({
  category: "Repair and Maintenance", subcategory: "AC & Ventilation Repairs", studioCode: "KH", when: "Today", details, ...over,
});
const keys = (s: SchemaState) => essentialMissing(s).map((f) => f.key).sort();

test("filing waits for who was affected and how badly, and nothing else optional", () => {
  expect(keys(report({ memberImpact: "No" }))).toEqual([]);
  expect(keys(report({ memberImpact: "Yes, slightly" }))).toEqual(["affectedMembers", "disruption"]);
  expect(keys(report({ memberImpact: "Yes, slightly", affectedMembers: "not sure", disruption: "Class interrupted" }))).toEqual(["affectedMembers"]);
  expect(keys(report({ memberImpact: "Yes, slightly", affectedMembers: "About 4", disruption: "Class interrupted" }))).toEqual([]);
});

test("a complaint needs a name unless the people are already known", () => {
  expect(keys(report({ memberImpact: "No", membersComplained: "Yes" }))).toEqual(["complaintWho"]);
  expect(keys(report({ memberImpact: "No", membersComplained: "Yes", complaintWho: "Two regulars" }))).toEqual([]);
  expect(keys(report({ memberImpact: "No", membersComplained: "Yes" }, { member: { id: "1" } }))).toEqual([]);
});
