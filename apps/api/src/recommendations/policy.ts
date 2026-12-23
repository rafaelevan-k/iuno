import { RecommendationPolicyRepository, type IunoDatabase, type RecommendationPolicyRecord, type RecommendationPolicyRow } from "@iuno/db";
import { CANDIDATE_KINDS } from "@iuno/domain/eligibility";
import { assertUsablePolicy, MEASURE_NAMES, SCORE_COMPONENTS, type RecommendationPolicy } from "@iuno/domain/scoring";
import { z } from "zod";

const Decimal = z.string().regex(/^-?\d{1,18}(\.\d{1,4})?$/u);
const Kind = z.enum(CANDIDATE_KINDS);
const Component = z.enum(SCORE_COMPONENTS);
const Days = z.number().int().nonnegative();

/** The same shape as `RecommendationPolicy`; what the numbers must add up to is checked in the domain. */
const StoredPolicySchema = z.strictObject({
  version: z.string(),
  weights: z.record(Component, z.number()),
  measures: z.partialRecord(Kind, z.record(Component, z.array(z.strictObject({ measure: z.enum(MEASURE_NAMES), weight: z.number(), worst: Decimal, best: Decimal })))),
  confidence: z.strictObject({ medium: z.number(), high: z.number() }),
  periodicAccessDays: z.number(),
  eligibility: z.strictObject({
    enabledKinds: z.array(Kind),
    emergencyFundFloorMonths: z.number(),
    singleCompanyKnowledge: z.number(),
    priceMaxAgeDays: z.strictObject({ money_market_fund: Days, bond_fund: Days, equity_fund: Days, equity: Days, government_bond: Days, corporate_bond: Days }),
  }),
  exposureLimits: z.strictObject({ maxAssetClassExposure: z.record(z.string(), Decimal), maxIssuerExposure: Decimal }),
});

/** Refuses a stored policy that this version of the code cannot follow to the letter. */
export function toPolicy(row: RecommendationPolicyRow): RecommendationPolicy {
  const { version, weights, normalization, staleThresholds, exposureLimits, eligibility } = row;
  const policy = StoredPolicySchema.parse({ version, weights, ...normalization, eligibility: { ...eligibility, priceMaxAgeDays: staleThresholds }, exposureLimits });
  assertUsablePolicy(policy);
  return policy;
}

function toRecord({ version, weights, measures, confidence, periodicAccessDays, eligibility: { priceMaxAgeDays, ...eligibility }, exposureLimits }: RecommendationPolicy): RecommendationPolicyRecord {
  return { version, weights, normalization: { measures, confidence, periodicAccessDays }, staleThresholds: priceMaxAgeDays, exposureLimits, eligibility };
}

/** How candidates are judged now. */
export async function loadActivePolicy(db: IunoDatabase): Promise<RecommendationPolicy> {
  const row = await new RecommendationPolicyRepository(db).findActive();
  if (row === undefined) throw new Error("There is no active recommendation policy");
  return toPolicy(row);
}

/** How candidates were judged when a recommendation was made. */
export async function loadPolicy(db: IunoDatabase, version: string): Promise<RecommendationPolicy> {
  const row = await new RecommendationPolicyRepository(db).find(version);
  if (row === undefined) throw new Error(`There is no recommendation policy ${version}`);
  return toPolicy(row);
}

/** Stores another version, which counts from the moment it is activated. */
export async function addPolicy(db: IunoDatabase, policy: RecommendationPolicy): Promise<void> {
  assertUsablePolicy(policy);
  await new RecommendationPolicyRepository(db).add(toRecord(policy));
}
