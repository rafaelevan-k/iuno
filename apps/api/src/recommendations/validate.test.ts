import { randomUUID } from "node:crypto";

import type { RecommendationRecord } from "@iuno/db";
import { describe, expect, it } from "vitest";

import { JobError } from "../jobs/job.js";
import { assertPublishable } from "./validate.js";

const [bought, spare, rejected] = [randomUUID(), randomUUID(), randomUUID()] as const;
type Outcome = Parameters<typeof assertPublishable>[0];

function outcomeOf({ recommendation, ...changes }: Partial<Omit<Outcome, "recommendation">> & { recommendation?: Partial<RecommendationRecord["recommendation"]> } = {}): Outcome {
  const claims = [{ code: "available_cash", text: "Uangnya cukup.", factIds: [randomUUID()] }];
  return {
    recommendation: {
      action: "CONSIDER_BUY",
      explanation: { reasons: claims, risks: claims, confidence: claims, saving: null, reviewOn: "2027-03-24", freshUntil: null, fallback: "not_configured", disclaimer: { version: "1", text: "Bukan nasihat." } },
      assumptions: claims, invalidationTriggers: claims, alternatives: [{ instrumentId: spare, text: "Juga cocok.", factIds: [] }],
      investableCash: "200000", unallocatedCash: "48500.5", ...recommendation,
    } as unknown as RecommendationRecord["recommendation"],
    candidates: [{ instrumentId: bought, eligible: true }, { instrumentId: spare, eligible: true }, { instrumentId: rejected, eligible: false }] as RecommendationRecord["candidates"],
    allocations: [{ instrumentId: bought, amount: "150000", feeAmount: "1000", priceBufferAmount: "499.5" }] as RecommendationRecord["allocations"],
    ...changes,
  };
}
const allocation = (changes: object) => [{ ...outcomeOf().allocations[0]!, ...changes }] as RecommendationRecord["allocations"];

describe("assertPublishable", () => {
  it("lets through what adds up", () => {
    expect(() => assertPublishable(outcomeOf())).not.toThrow();
    expect(() => assertPublishable(outcomeOf({ allocations: [], recommendation: { action: "HOLD", unallocatedCash: "200000" } }))).not.toThrow();
  });

  it.each<[string, string, Outcome]>([
    ["buys nothing after all", "ACTION", outcomeOf({ allocations: [], recommendation: { unallocatedCash: "200000" } })],
    ["buys while it says to wait", "ACTION", outcomeOf({ recommendation: { action: "HOLD" } })],
    ["buys what was rejected", "ELIGIBILITY", outcomeOf({ allocations: allocation({ instrumentId: rejected }) })],
    ["buys what was never judged", "ELIGIBILITY", outcomeOf({ allocations: allocation({ instrumentId: randomUUID() }) })],
    ["suggests what was rejected", "ELIGIBILITY", outcomeOf({ recommendation: { alternatives: [{ instrumentId: rejected, text: "Cocok.", factIds: [] }] } })],
    ["loses money", "CASH", outcomeOf({ recommendation: { unallocatedCash: "48500" } })],
    ["spends more than there is", "CASH", outcomeOf({ allocations: allocation({ amount: "250000" }), recommendation: { unallocatedCash: "-51499.5" } })],
    ["cites a fact that has no ID", "SHAPE", outcomeOf({ recommendation: { assumptions: [{ code: "x", text: "Karangan.", factIds: ["unit_price:x"] }] } })],
    ["says nothing in a sentence", "SHAPE", outcomeOf({ recommendation: { invalidationTriggers: [{ code: "x", text: "", factIds: [] }] } })],
    ["has no disclaimer", "SHAPE", outcomeOf({ recommendation: { explanation: { reasons: [] } } })],
  ])("refuses an outcome that %s, for good", (_name, problem, outcome) => {
    expect(() => assertPublishable(outcome)).toThrow(expect.objectContaining({ code: `INVALID_OUTCOME_${problem}`, retry: false }) as JobError);
  });
});
