import { describe, expect, it } from "bun:test";
import { looksLikeZiteRow, normaliseZiteRow, sourceById } from "../../src/lib/server/trainer-reviews";

const source = sourceById("srq1c6n7br")!;
const common = {
  id: "row-1", trainerName: "Test Trainer", evaluatorName: "Test Evaluator", location: "Supreme HQ, Bandra",
  sessionName: "Strength Lab", classDate: "2026-12-20T07:00:00.000Z", totalScore: 88, performanceBand: "Good",
  areasForImprovement: "Names", coachingActionPlan: "Practise",
};
/** What the Zite app's webhook step posts. */
const webhook = { ...common, scores: { preClass: 5, useOfNames: 6.5, notes: null }, strengths: "Great energy" };
/** What the app's getAssessments endpoint returns for the same row. */
const polled = { ...common, scorePreClass: 5, scoreUseOfNames: 6.5, keyStrengths: "Great energy" };

describe("normaliseZiteRow", () => {
  it("keeps the scorecard and strengths of a webhook delivery", () => {
    const r = normaliseZiteRow(webhook, source)!;
    expect(r.strengths).toBe("Great energy");
    expect(r.rubric.map((x) => [x.category, x.score])).toEqual([["Pre Class", 5], ["Use Of Names", 6.5]]);
  });

  it("gives the same review by webhook and by poll", () => {
    expect(normaliseZiteRow(webhook, source)).toEqual(normaliseZiteRow(polled, source));
  });

  it("recognises a row that only has nested scores", () => {
    const { totalScore: _total, ...unscored } = webhook;
    expect(looksLikeZiteRow(unscored)).toBe(true);
  });
});
