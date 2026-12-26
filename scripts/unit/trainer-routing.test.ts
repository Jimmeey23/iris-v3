import { describe, expect, it } from "bun:test";
import { decideOwnership, type PolicyInput } from "../../src/lib/iris/ownership-policy";
import { allowedSentence, isAboutTrainer, trainerRouteFor, trainerSubjects, type StaffMember } from "../../src/lib/iris/trainer-routing";

// Trainer and front desk names are invented; the managers are the real routing rulebook ids.
const staff: StaffMember[] = [
  { id: "emp_mitali", name: "Mitali K", departmentCode: "MGT", isAdmin: true },
  { id: "emp_saachi", name: "Saachi S", departmentCode: "OPS", isAdmin: true },
  { id: "emp_jimmeey", name: "Jimmeey G", departmentCode: "SCS", isAdmin: true },
  { id: "emp_anisha", name: "Anisha S", departmentCode: "TRN", reportingManager: "Owner" },
  { id: "emp_mrigakshi", name: "Mrigakshi J", departmentCode: "TRN", reportingManager: "Anisha S" },
  { id: "emp_vivaran", name: "Vivaran D", departmentCode: "TRN", reportingManager: "Anisha S" },
  { id: "emp_pushyank", name: "Pushyank N", departmentCode: "TRN", reportingManager: "Anisha S" },
  { id: "emp_tara", name: "Tara Test", departmentCode: "TRN", reportingManager: "Vivaran D" },
  { id: "emp_noor", name: "Noor Test", departmentCode: "TRN", reportingManager: "Pushyank N" },
  { id: "emp_desk", name: "Dev Desk", departmentCode: "SCS", reportingManager: "Jimmeey G" },
];
const base: PolicyInput = { category: "Trainer Feedback", subcategory: "Trainer Behaviour", title: "Trainer was rude", description: "", studioCode: "KH", studioCity: null, reporterEmployeeId: null, staff };

describe("tickets about a trainer", () => {
  it("lead with the trainer's own reporting manager, then Anisha, then Mitali", () => {
    const d = decideOwnership({ ...base, trainerName: "Tara Test" })!;
    expect(d.ownerIds).toEqual(["emp_vivaran", "emp_mrigakshi"]);
    expect(d.assigneeId).toBe("emp_vivaran");
    expect(d.escalationChain).toEqual(["emp_anisha", "emp_mitali"]);
    expect(d.departmentCodes).toEqual(["TRN"]);
  });
  it("follow the manager, not the studio, when the trainer is known", () => {
    expect(decideOwnership({ ...base, description: "Noor was late", studioCode: "KH" })!.ownerIds).toEqual(["emp_pushyank"]);
  });
  it("use the city's head trainers when no trainer is named", () => {
    expect(decideOwnership(base)!.ownerIds).toEqual(["emp_mrigakshi", "emp_vivaran"]);
    expect(decideOwnership({ ...base, studioCode: "KHB" })!.ownerIds).toEqual(["emp_pushyank"]);
  });
  it("about a head trainer go to Anisha, and about Anisha go to Mitali", () => {
    const head = decideOwnership({ ...base, trainerName: "Vivaran" })!;
    expect([head.ownerIds, head.escalationChain]).toEqual([["emp_anisha"], ["emp_mitali"]]);
    const lead = decideOwnership({ ...base, trainerName: "Anisha S" })!;
    expect([lead.ownerIds, lead.escalationChain]).toEqual([["emp_mitali"], []]);
  });
  it("ignore an AI pick of a staff team and any extra teams", () => {
    const d = decideOwnership({ ...base, trainerName: "Tara" }, undefined, { rule: "member_sales", also: ["facilities", "trainer"] })!;
    expect(d).toMatchObject({ rule: "trainer", alsoRules: [], ownerIds: ["emp_vivaran", "emp_mrigakshi"] });
    const other = decideOwnership({ ...base, category: "Class Experience", subcategory: null, title: "Instructor ignored a member" }, undefined, { rule: "member_sales" })!;
    expect(other.rule).toBe("trainer");
  });
  it("keep safety with the admins, with no staff added", () => {
    const d = decideOwnership(base, undefined, { rule: "safety_legal", also: ["facilities"] })!;
    expect(d.ownerIds).toEqual(["emp_saachi"]);
  });
});

describe("who may own one", () => {
  const route = trainerRouteFor({ title: "Feedback", description: "Trainer: Tara Test", studioCode: "KH" }, staff);
  it("allows their managers, Anisha and any admin only", () => {
    expect([...route.allowed].sort()).toEqual(["emp_anisha", "emp_jimmeey", "emp_mitali", "emp_mrigakshi", "emp_saachi", "emp_vivaran"]);
    for (const id of ["emp_tara", "emp_noor", "emp_desk", "emp_pushyank"]) expect(route.allowed).not.toContain(id);
    expect(allowedSentence(route, staff)).toBe("Vivaran D, Mrigakshi J, Anisha S or an admin");
  });
  it("takes the trainer as the subject, not the head trainer who was told", () => {
    expect(trainerSubjects({ description: "I told Vivaran that Tara was rude" }, staff)).toEqual(["emp_tara"]);
    expect(trainerSubjects({ trainerName: "Vivaran D", description: "Tara saw it" }, staff)).toEqual(["emp_vivaran"]);
    expect(trainerSubjects({ description: "Guitar tarantella" }, staff)).toEqual([]);
  });
  it("knows which tickets are about a trainer", () => {
    expect(isAboutTrainer({ category: "Trainer Feedback" })).toBe(true);
    expect(isAboutTrainer({ category: "Class Experience", collectedInfo: { _routing: { rule: "trainer" } } })).toBe(true);
    expect(isAboutTrainer({ category: "Scheduling", collectedInfo: { _routing: { rule: "scheduling" } } })).toBe(false);
  });
});
