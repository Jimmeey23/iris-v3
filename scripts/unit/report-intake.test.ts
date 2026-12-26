import { expect, test } from "bun:test";
import { intakeFromClassify, type ClassifyResponse } from "@/lib/iris/report";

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
