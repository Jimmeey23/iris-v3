import { expect, test } from "bun:test";
import { intakeFromClassify, similarOpenTickets, type ClassifyResponse } from "@/lib/iris/report";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";

const reply = (over: Partial<ClassifyResponse>): ClassifyResponse => ({
  candidates: [{ category: "Repair and Maintenance", subcategory: "AC & Ventilation Repairs", department: null, priority: "P2" }],
  confident: false,
  taxonomy: [],
  source: "ai",
  ...over,
});

test("a best guess fills in the type; an unsure answer only suggests it", () => {
  expect(intakeFromClassify("it is warm in there", reply({ bestGuess: true })).subcategory).toBe("AC & Ventilation Repairs");
  const unsure = intakeFromClassify("it is warm in there", reply({ bestGuess: false }));
  expect(unsure.category).toBe(null);
  expect(unsure.suggestions.length).toBe(1);
});

test("trainer feedback is never offered as already reported", () => {
  const t = { id: "t1", status: "open", tags: [], studioCode: "KH", createdAt: new Date().toISOString() };
  const ask = { studioCode: "KH", member: null };
  ALL_TICKETS.push(
    { ...t, category: "Trainer Feedback", subcategory: "Trainer Behaviour" } as never,
    { ...t, id: "t2", category: "Repair and Maintenance", subcategory: "AC & Ventilation Repairs" } as never,
  );
  try {
    expect(similarOpenTickets({ ...ask, category: "Trainer Feedback", subcategory: "Trainer Behaviour" })).toEqual([]);
    expect(similarOpenTickets({ ...ask, category: "Repair and Maintenance", subcategory: "AC & Ventilation Repairs" }).length).toBe(1);
  } finally {
    ALL_TICKETS.splice(-2);
  }
});
