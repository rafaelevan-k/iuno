import type { RecommendationRecord } from "@iuno/db";
import type { z } from "zod";

import { JobError } from "../jobs/job.js";
import { moneyToMinor } from "../portfolio/amounts.js";
import { StoredAlternativesSchema, StoredExplanationSchema, StoredStatementsSchema } from "./record.js";

/**
 * Refuses an outcome that contradicts itself, so that nobody ever sees it.
 * Trying again would give the same, so that does not happen either. That every
 * fact exists is up to the database.
 */
export function assertPublishable({ recommendation, candidates, allocations }: Pick<RecommendationRecord, "recommendation" | "candidates" | "allocations">): void {
  const refuse = (problem: string): never => {
    throw new JobError(`INVALID_OUTCOME_${problem}`, { retry: false });
  };
  const assertShape = (schema: z.ZodType, value: unknown) => {
    if (!schema.safeParse(value).success) refuse("SHAPE");
  };
  assertShape(StoredExplanationSchema, recommendation.explanation);
  assertShape(StoredStatementsSchema, recommendation.assumptions);
  assertShape(StoredStatementsSchema, recommendation.invalidationTriggers);
  assertShape(StoredAlternativesSchema, recommendation.alternatives);

  if ((recommendation.action === "CONSIDER_BUY") !== allocations.length > 0) refuse("ACTION");
  const eligible = new Set(candidates.filter((candidate) => candidate.eligible).map(({ instrumentId }) => instrumentId));
  const named = [...allocations, ...StoredAlternativesSchema.parse(recommendation.alternatives)];
  if (named.some(({ instrumentId }) => !eligible.has(instrumentId))) refuse("ELIGIBILITY");

  const remaining = moneyToMinor(recommendation.unallocatedCash);
  const spent = allocations.flatMap(({ amount, feeAmount, priceBufferAmount }) => [amount, feeAmount ?? "0", priceBufferAmount]).reduce((sum, amount) => sum + moneyToMinor(amount), 0n);
  if (remaining < 0n || spent + remaining !== moneyToMinor(recommendation.investableCash)) refuse("CASH");
}
