import { CandidateKindSchema, PurchaseLimitSchema, ScoreComponentSchema, ScoreMeasureSchema } from "@iuno/contracts";
import { PLAN_CONSTRAINTS } from "@iuno/domain/allocation";
import { CANDIDATE_KINDS } from "@iuno/domain/eligibility";
import { MEASURE_NAMES, SCORE_COMPONENTS } from "@iuno/domain/scoring";
import { describe, expect, it } from "vitest";

/** A word that the contract lacks would only fail once a recommendation with it is read. */
describe("the terms of a recommendation", () => {
  it.each([
    ["kinds", CANDIDATE_KINDS, CandidateKindSchema.options],
    ["components", SCORE_COMPONENTS, ScoreComponentSchema.options],
    ["measures", MEASURE_NAMES, ScoreMeasureSchema.options],
    ["purchase limits", PLAN_CONSTRAINTS, PurchaseLimitSchema.options],
  ] as const)("has every one of the %s that the rules use", (_name, used, known) => {
    expect(known).toEqual(expect.arrayContaining([...used]));
  });
});
