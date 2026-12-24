import { createHash, randomUUID } from "node:crypto";

import { CandidateScoreSchema, ExplanationFallbackSchema, RecommendationSchema, RecommendationStatementSchema, type CandidateScore, type RecommendationCandidate, type RecommendationStatement } from "@iuno/contracts";
import type { RecommendationFactLink, RecommendationRecord, RecommendationSnapshotRow } from "@iuno/db";
import { ALLOCATION_FORMULA_VERSION } from "@iuno/domain/allocation";
import { CONSIDERATION_PAUSE_HOURS } from "@iuno/domain/behavior";
import { LEGAL_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { DECISION_FORMULA_VERSION, SNAPSHOT_VERSION, type Decision, type DecisionSnapshot } from "@iuno/domain/recommendation";
import { SCORE_COMPONENTS, SCORE_FORMULA_VERSION, type CandidateScore as ScoredCandidate } from "@iuno/domain/scoring";
import { z } from "zod";

import { canonicalJson } from "../canonical-json.js";
import { moneyFromMinor } from "../portfolio/amounts.js";
import type { Claim, Explanation } from "./explanation.js";
import { describeRejection } from "./labels.js";
import type { Author } from "./synthesis.js";

/** Names the shape of what is stored below. */
export const RECOMMENDATION_SCHEMA_VERSION = "recommendation-v1";
export const FORMULA_VERSIONS = [DECISION_FORMULA_VERSION, SCORE_FORMULA_VERSION, ALLOCATION_FORMULA_VERSION].join("+");
const HOUR_MS = 3_600_000;
/** For the parts in which no AI took part. */
export const NOT_USED = "none";

/** In short what `docs/legal/disclaimer-v1.md` says; that version is the one that the user agreed to. */
const DISCLAIMER = {
  version: LEGAL_DOCUMENT_VERSIONS.disclaimer,
  text: "Iuno adalah alat bantu pribadi, bukan penasihat investasi berizin. Nilai investasi bisa naik dan turun, dan kamu bisa kehilangan uang. Periksa harga terbaru sebelum bertransaksi. Keputusan akhir ada padamu.",
};

const StatementsSchema = z.array(RecommendationStatementSchema);

/** The column `explanation`. What has a column of its own is not repeated. */
export const StoredExplanationSchema = z.strictObject({
  reasons: StatementsSchema,
  risks: StatementsSchema,
  confidence: StatementsSchema,
  saving: z.strictObject({ purpose: z.enum(["emergency_fund", "purchase"]), instrumentId: z.uuid().nullable(), requiredAmount: z.string(), missingAmount: z.string(), months: z.number().nullable() }).nullable(),
  reviewOn: z.iso.date(),
  freshUntil: z.iso.datetime().nullable(),
  /** Why no model wrote it; null when one did. */
  fallback: ExplanationFallbackSchema.nullable(),
  /** Missing in what was stored before there were signals, like the next one. */
  behavior: RecommendationSchema.shape.behavior.default([]),
  pausedUntil: RecommendationSchema.shape.pausedUntil.default(null),
  disclaimer: z.strictObject({ version: z.string(), text: z.string() }),
});
export type StoredExplanation = z.infer<typeof StoredExplanationSchema>;
/** Only what a pause depends on, whatever else is stored. */
export const StoredPauseSchema = StoredExplanationSchema.pick({ behavior: true, pausedUntil: true }).strip();
export const StoredStatementsSchema = StatementsSchema;
export const StoredAlternativesSchema = z.array(z.strictObject({ instrumentId: z.uuid(), text: z.string(), factIds: z.array(z.uuid()) }));
export const StoredReasonsSchema: z.ZodType<RecommendationCandidate["reasons"]> = z.array(z.strictObject({ code: z.string(), actual: z.string(), limit: z.string().nullable(), text: z.string() }));

export const fingerprintOf = (input: unknown) => createHash("sha256").update(canonicalJson(input)).digest("hex");

export const toSnapshotRow = (snapshot: DecisionSnapshot): RecommendationSnapshotRow =>
  ({ version: snapshot.version, input: snapshot, fingerprint: fingerprintOf(snapshot) });

/** Refuses a snapshot that is not what was stored, or that this version of the code cannot read. */
export function readSnapshot({ version, input, fingerprint }: RecommendationSnapshotRow): DecisionSnapshot {
  if (version !== SNAPSHOT_VERSION) throw new Error(`Cannot read a snapshot of version ${version}`);
  if (fingerprintOf(input) !== fingerprint) throw new Error("The snapshot does not match its fingerprint");
  return input as DecisionSnapshot;
}

const toScore = ({ total, kind, rank, completeness, confidence, components }: ScoredCandidate): CandidateScore => CandidateScoreSchema.parse({
  total, kind, rank, completeness, confidence,
  components: SCORE_COMPONENTS.map((component) => ({ component, ...components[component] })),
});

/** Everything that is stored of one decision. `resolve` turns the key of a claim into the ID of its fact. */
export function toRecord(snapshot: DecisionSnapshot, decision: Decision, explanation: Explanation, author: Author, now: Date): RecommendationRecord {
  const { plan, action, screening } = decision;
  const ids = new Map(explanation.facts.map(({ key }) => [key, randomUUID() as string]));
  const resolve = (keys: readonly string[]) => keys.map((key) => ids.get(key) ?? key);
  const candidates = new Map(snapshot.candidates.map((candidate) => [candidate.id, candidate]));
  const scores = new Map(decision.scores.map((score) => [score.id, score]));

  const factLinks: RecommendationFactLink[] = [];
  const link = (contextType: string, contextKey: string, factIds: readonly string[]) => {
    for (const factId of new Set(factIds)) factLinks.push({ factId, contextType, contextKey });
  };
  const store = (contextType: string, claims: readonly Claim[]): RecommendationStatement[] => claims.map(({ code, text, facts }, index) => {
    const factIds = resolve(facts);
    link(contextType, `${index}:${code}`, factIds);
    return { code, text, factIds };
  });

  const isSaving = plan.saving !== null && (action === "ACCUMULATE_CASH" || decision.watched.some(({ reason }) => reason === "saving_takes_too_long"));
  const saving = isSaving ? plan.saving : null;
  const alternatives = explanation.alternatives.map(({ instrumentId, text, facts }) => {
    const factIds = resolve(facts);
    link("alternative", instrumentId, factIds);
    return { instrumentId, text, factIds };
  });
  for (const { candidateId } of plan.purchases) link("allocation", candidateId, resolve([`purchase_amount:${candidateId}`, `unit_price:${candidateId}`]));
  for (const { id, components } of decision.scores) {
    link("candidate", id, SCORE_COMPONENTS.flatMap((component) => components[component].measures.flatMap(({ factId }) => factId === null ? [] : [factId])));
  }

  return {
    recommendation: {
      action,
      summary: explanation.summary,
      explanation: {
        reasons: store("reason", explanation.reasons),
        risks: store("risk", explanation.risks),
        confidence: store("confidence", explanation.confidence),
        saving: saving && { purpose: saving.purpose, instrumentId: saving.candidateId, requiredAmount: moneyFromMinor(saving.minimumMinor), missingAmount: moneyFromMinor(saving.gapMinor), months: saving.months },
        reviewOn: decision.reviewOn,
        freshUntil: decision.freshUntil?.toISOString() ?? null,
        fallback: author.writtenBy === "ai" ? null : author.reason,
        behavior: [...explanation.behavior],
        pausedUntil: action === "CONSIDER_BUY" && explanation.behavior.some(({ type }) => type === "fomo") ? new Date(now.getTime() + CONSIDERATION_PAUSE_HOURS * HOUR_MS).toISOString() : null,
        disclaimer: DISCLAIMER,
      } satisfies StoredExplanation,
      confidence: decision.confidence.level,
      confidenceReasons: [...decision.confidence.reasons],
      assumptions: store("assumption", explanation.assumptions),
      alternatives,
      invalidationTriggers: store("invalidation", explanation.invalidationTriggers),
      investableCash: moneyFromMinor(plan.investableCashMinor),
      unallocatedCash: moneyFromMinor(plan.remainingCashMinor),
      feasibilityGap: moneyFromMinor(saving?.gapMinor ?? 0n),
      dataAsOfOldest: decision.pricesFrom?.oldest ?? null,
      dataAsOfNewest: decision.pricesFrom?.newest ?? null,
      ...(author.writtenBy === "ai"
        ? { aiProvider: author.provider, modelVersion: author.model, promptVersion: author.promptVersion, aiOutputVersion: author.outputVersion, validatorVersion: author.validatorVersion }
        : { aiProvider: NOT_USED, modelVersion: NOT_USED, promptVersion: NOT_USED, aiOutputVersion: NOT_USED, validatorVersion: NOT_USED }),
      policyVersion: snapshot.policyVersion,
      formulaVersion: FORMULA_VERSIONS,
      schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
      snapshotVersion: snapshot.version,
      createdAt: now,
    },
    candidates: screening.candidates.map(({ id, eligible, reasons }) => {
      const score = scores.get(id);
      return {
        instrumentId: id,
        marketSnapshotId: candidates.get(id)!.price?.marketSnapshotId ?? null,
        eligible,
        reasonCodes: reasons.map(({ code }) => code),
        reasons: reasons.map((reason) => ({ ...reason, text: describeRejection(reason) })),
        metrics: score === undefined ? {} : toScore(score),
        componentScores: score === undefined ? {} : Object.fromEntries(SCORE_COMPONENTS.flatMap((component) => score.components[component].score === null ? [] : [[component, score.components[component].score]])),
        totalScore: score?.total ?? null,
        policyVersion: snapshot.policyVersion,
        formulaVersion: SCORE_FORMULA_VERSION,
      };
    }),
    allocations: plan.purchases.map(({ candidateId, quantity, grossMinor, priceBufferMinor, feeMinor, limitedBy }) => {
      const { facts, price } = candidates.get(candidateId)!;
      return {
        instrumentId: candidateId,
        amount: moneyFromMinor(grossMinor),
        quantity,
        feeAmount: moneyFromMinor(feeMinor),
        priceBufferAmount: moneyFromMinor(priceBufferMinor),
        unitPrice: price!.unitPrice,
        limitedBy,
        minimumOrder: facts.minimumOrder!,
        lotSize: facts.lotSize!,
      };
    }),
    facts: explanation.facts.map(({ key, type, subject, value, unit, instrumentId, marketSnapshotId, asOf, receivedAt, formulaVersion }) => ({
      id: ids.get(key)!, instrumentId, marketSnapshotId, factType: type, subject, numericValue: value, unit, asOf: new Date(asOf), receivedAt: new Date(receivedAt), formulaVersion, snapshotVersion: snapshot.version,
    })),
    factLinks,
  };
}
