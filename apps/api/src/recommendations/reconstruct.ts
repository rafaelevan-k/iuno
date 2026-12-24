import { RecommendationRepository, type IunoDatabase, type RecommendationRecord } from "@iuno/db";
import { decide, toDecisionInput } from "@iuno/domain/recommendation";

import { canonicalJson } from "../canonical-json.js";
import { moneyToMinor, parseUnitPrice, quantityToMicros } from "../portfolio/amounts.js";
import { explain } from "./explanation.js";
import { loadPolicy } from "./policy.js";
import { FORMULA_VERSIONS, readSnapshot, StoredReasonsSchema, toRecord } from "./record.js";

export type Reconstruction = {
  matches: boolean;
  /** What came out differently; empty when it matches. */
  differences: ("formula" | "action" | "confidence" | "cash" | "candidates" | "purchases")[];
};

type Comparable = Pick<RecommendationRecord, "allocations" | "candidates"> & { recommendation: Pick<RecommendationRecord["recommendation"], "action" | "confidence" | "confidenceReasons" | "investableCash" | "unallocatedCash" | "feasibilityGap"> };

const compareText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const byInstrument = <Item extends { instrumentId: string }>(items: readonly Item[]) => [...items].sort((left, right) => compareText(left.instrumentId, right.instrumentId));

/** Words are not compared, so it does not matter who wrote them. */
const BY_IUNO = { writtenBy: "iuno", reason: "not_configured" } as const;

/** The parts that follow from the calculation, written the same way whether or not they went through the database. */
const partsOf = ({ recommendation, candidates, allocations }: Comparable) => ({
  action: recommendation.action,
  confidence: [recommendation.confidence, recommendation.confidenceReasons],
  cash: [recommendation.investableCash, recommendation.unallocatedCash, recommendation.feasibilityGap ?? "0"].map((amount) => String(moneyToMinor(amount))),
  candidates: byInstrument(candidates).map(({ instrumentId, eligible, reasons, metrics }) => ({ instrumentId, eligible, metrics, reasons: StoredReasonsSchema.parse(reasons).map(({ code, actual, limit }) => ({ code, actual, limit })) })),
  purchases: byInstrument(allocations).map(({ instrumentId, amount, quantity, feeAmount, priceBufferAmount, unitPrice, limitedBy }) => ({
    instrumentId, limitedBy,
    amounts: [amount, feeAmount ?? "0", priceBufferAmount].map((value) => String(moneyToMinor(value))),
    quantity: String(quantityToMicros(quantity)),
    unitPrice: String(parseUnitPrice(unitPrice)),
  })),
});

/**
 * Decides again on what was stored, and tells whether the same comes out. What
 * has changed since, such as prices or the profile, plays no part in it.
 * Undefined when the user has no such recommendation.
 */
export async function reconstruct(db: IunoDatabase, userId: string, recommendationId: string): Promise<Reconstruction | undefined> {
  const recommendations = new RecommendationRepository(db, userId);
  const stored = await recommendations.get(recommendationId);
  if (stored === undefined) return undefined;
  const frozen = await recommendations.findSnapshot(stored.request.id);
  if (frozen === undefined) throw new Error("The recommendation has no snapshot");

  const snapshot = readSnapshot(frozen);
  const decision = decide(toDecisionInput(snapshot), await loadPolicy(db, stored.recommendation.policyVersion));
  const [before, now] = [partsOf(stored), partsOf(toRecord(snapshot, decision, explain(snapshot, decision), BY_IUNO, stored.recommendation.createdAt))];
  const differences: Reconstruction["differences"] = [
    ...(stored.recommendation.formulaVersion === FORMULA_VERSIONS ? [] : ["formula" as const]),
    ...(Object.keys(before) as (keyof typeof before)[]).filter((part) => canonicalJson(before[part]) !== canonicalJson(now[part])),
  ];
  return { matches: differences.length === 0, differences };
}
