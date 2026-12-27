import {
  CandidateScoreSchema,
  PROBLEM_CODES,
  RecommendationConstraintsSchema,
  PurchaseLimitSchema,
  RecommendationFactTypeSchema,
  RecommendationJobEventSchema,
  type AssetClass,
  type CreateRecommendationRequest,
  type Recommendation,
  type RecommendationJob,
  type RecommendationJobEvent,
  type RecommendationListItem,
  type RecommendationPage,
  type RecommendationQuery,
  type RecommendedInstrument,
  type RiskAssessment,
  type ValidationIssue,
} from "@iuno/contracts";
import type {
  BehaviorSignalRepository,
  FinancialProfileRepository,
  GoalRepository,
  GoalRow,
  RecommendationDetailRow,
  RecommendationJobEventRow,
  RecommendationListRow,
  RecommendationPosition,
  RecommendationRepository,
  RecommendationRequestRow,
  RiskAssessmentRepository,
  UserSettingsRepository,
} from "@iuno/db";
import { wholeMonthsUntil } from "@iuno/domain/goals";
import { calculateSmallestPurchase } from "@iuno/domain/instruments";
import type { SnapshotCandidate } from "@iuno/domain/recommendation";
import { z } from "zod";

import { listSignalsInForce } from "../behavior/in-force.js";
import { describeProvider } from "../ai/runtime.js";
import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf } from "../jakarta-time.js";
import type { JobQueue } from "../jobs/jobs.js";
import { canonicalFact, formatUnitPrice, moneyFromMinor, moneyToMinor, parseUnitPrice, quantityFromMicros, quantityToMicros } from "../portfolio/amounts.js";
import { MISSING_MESSAGES, type OnboardingOperations } from "../profile/onboarding.js";
import type { RiskAssessmentOperations } from "../profile/risk-assessments.js";
import { pauseOf } from "./pause.js";
import { NOT_USED, StoredAlternativesSchema, StoredExplanationSchema, StoredReasonsSchema, StoredStatementsSchema } from "./record.js";
import { findNeededBy, type StoredConstraints } from "./snapshot.js";

export const CREATE_RECOMMENDATION = "create_recommendation";

const REASSESSMENT_MESSAGES: Record<RiskAssessment["reassessmentReasons"][number], string> = {
  OLDER_THAN_12_MONTHS: "Profil risiko sudah berusia lebih dari 12 bulan. Nilai ulang dulu.",
  BASELINE_CHANGED: "Kondisi keuanganmu berubah besar sejak profil risiko dinilai. Nilai ulang dulu.",
};

const canonicalMoney = (amount: string) => moneyFromMinor(moneyToMinor(amount));
const usedVersion = (version: string) => version === NOT_USED ? null : version;
const invalid = (path: string[], message: string) => new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", ...path], code: "custom", message }]);
const notFound = (message: string) => new ApiError(PROBLEM_CODES.resourceNotFound, message);
const requestNotFound = () => notFound("Permintaan rekomendasi tidak ditemukan.");
const goalOf = ({ goalId, goalName }: { goalId: string | null; goalName: string | null }) => goalId === null || goalName === null ? null : { id: goalId, name: goalName };

const toEvent = ({ type, sequence, createdAt, stage, reason, recommendationId }: RecommendationJobEventRow): RecommendationJobEvent => RecommendationJobEventSchema.parse({
  type, sequence, at: createdAt.toISOString(),
  ...(type === "stage" ? { stage } : type === "completed" ? { recommendationId } : type === "cancelled" ? {} : { reason }),
});

const toJob = ({ id, status, requestedAt, completedAt }: RecommendationRequestRow, recommendationId: string | null, events: readonly RecommendationJobEventRow[]): RecommendationJob =>
  ({ id, status: status as RecommendationJob["status"], requestedAt: requestedAt.toISOString(), completedAt: completedAt?.toISOString() ?? null, recommendationId, events: events.map(toEvent) });

const toPricesFrom = ({ dataAsOfOldest: oldest, dataAsOfNewest: newest }: Pick<RecommendationListRow, "dataAsOfOldest" | "dataAsOfNewest">): Recommendation["pricesFrom"] =>
  oldest === null || newest === null ? null : { oldest: oldest.toISOString(), newest: newest.toISOString() };

const toListItem = (row: RecommendationListRow): RecommendationListItem => ({
  id: row.id,
  jobId: row.requestId,
  createdAt: row.createdAt.toISOString(),
  action: row.action as RecommendationListItem["action"],
  summary: row.summary,
  confidence: row.confidence as RecommendationListItem["confidence"],
  goal: goalOf(row),
  amount: canonicalMoney(row.budgetAmount),
  investableCash: canonicalMoney(row.investableCash),
  remainingCash: canonicalMoney(row.unallocatedCash),
  pricesFrom: toPricesFrom(row),
  freshUntil: row.freshUntil,
});

/** Read from what was judged, because the catalog and its prices go on. */
function toTerms(candidate: SnapshotCandidate | undefined): Recommendation["candidates"][number]["terms"] {
  if (candidate === undefined) return { minimumPurchase: null, lotSize: null, price: null };
  const { assetClass, price, facts: { minimumOrder, lotSize, faceValue, fees } } = candidate;
  const smallest = price === null || minimumOrder === null || lotSize === null || fees === null ? null : calculateSmallestPurchase({ assetClass, minimumOrder, lotSize, faceValue, buyFee: fees.buy }, price.unitPrice);
  return {
    minimumPurchase: smallest && moneyFromMinor(smallest.grossMinor),
    lotSize: lotSize === null ? null : quantityFromMicros(quantityToMicros(lotSize)),
    price: price && { unitPrice: formatUnitPrice(parseUnitPrice(price.unitPrice)), asOf: price.asOf, source: price.source },
  };
}

function toRecommendation({ recommendation: row, request, goalName, candidates, allocations, facts, known }: RecommendationDetailRow, signalsInForce: readonly Readonly<{ id: string }>[]): Recommendation {
  const explanation = StoredExplanationSchema.parse(row.explanation);
  const { assetClasses, instrumentIds, excludedInstrumentIds, maxRiskLevel, committedPurchases } = request.constraints as StoredConstraints;
  const toInstrument = ({ id, assetClass, symbol, name }: RecommendationDetailRow["candidates"][number]["instrument"]): RecommendedInstrument => ({ id, assetClass: assetClass as AssetClass, symbol, name });
  const instruments = new Map(candidates.map(({ instrument }) => [instrument.id, toInstrument(instrument)]));
  return {
    id: row.id,
    jobId: request.id,
    createdAt: row.createdAt.toISOString(),
    action: row.action as Recommendation["action"],
    summary: row.summary,
    request: {
      goal: goalOf({ goalId: request.goalId, goalName }),
      amount: canonicalMoney(request.budgetAmount),
      confirmedFreeCash: canonicalMoney(request.confirmedFreeCash),
      horizonMonths: request.horizonMonths,
      assetClasses,
      constraints: RecommendationConstraintsSchema.parse({ instrumentIds, excludedInstrumentIds, maxRiskLevel, committedPurchases }),
    },
    currency: "IDR",
    investableCash: canonicalMoney(row.investableCash),
    remainingCash: canonicalMoney(row.unallocatedCash),
    purchases: allocations.map(({ instrument, quantity, unitPrice, amount, priceBufferAmount, feeAmount, minimumOrder, lotSize, limitedBy }) => ({
      instrument: toInstrument(instrument),
      quantity: quantityFromMicros(quantityToMicros(quantity)),
      unitPrice: formatUnitPrice(parseUnitPrice(unitPrice)),
      amount: canonicalMoney(amount),
      priceBuffer: canonicalMoney(priceBufferAmount),
      fee: canonicalMoney(feeAmount),
      total: moneyFromMinor(moneyToMinor(amount) + moneyToMinor(priceBufferAmount) + moneyToMinor(feeAmount)),
      minimumOrder: canonicalMoney(minimumOrder),
      lotSize: quantityFromMicros(quantityToMicros(lotSize)),
      limitedBy: PurchaseLimitSchema.parse(limitedBy),
    })),
    saving: explanation.saving && {
      purpose: explanation.saving.purpose,
      instrument: explanation.saving.instrumentId === null ? null : instruments.get(explanation.saving.instrumentId) ?? null,
      requiredAmount: explanation.saving.requiredAmount,
      missingAmount: explanation.saving.missingAmount,
      months: explanation.saving.months,
    },
    reasons: explanation.reasons,
    risks: explanation.risks,
    assumptions: StoredStatementsSchema.parse(row.assumptions),
    alternatives: StoredAlternativesSchema.parse(row.alternatives).flatMap(({ instrumentId, ...alternative }) => {
      const instrument = instruments.get(instrumentId);
      return instrument === undefined ? [] : [{ instrument, ...alternative }];
    }),
    invalidationTriggers: StoredStatementsSchema.parse(row.invalidationTriggers),
    confidence: { level: row.confidence as Recommendation["confidence"]["level"], reasons: explanation.confidence },
    behavior: explanation.behavior,
    pausedUntil: pauseOf(explanation, signalsInForce, new Date()),
    reviewOn: explanation.reviewOn,
    freshUntil: explanation.freshUntil,
    pricesFrom: toPricesFrom(row),
    candidates: candidates.map(({ instrument, eligible, reasons, metrics, totalScore }) => ({
      instrument: toInstrument(instrument),
      eligible,
      reasons: StoredReasonsSchema.parse(reasons),
      terms: toTerms(known[instrument.id] as SnapshotCandidate | undefined),
      score: totalScore === null ? null : CandidateScoreSchema.parse(metrics),
    })),
    facts: facts.map(({ id, factType, subject, numericValue, textValue, unit, instrumentId, asOf, receivedAt, formulaVersion, source }) => ({
      id,
      type: RecommendationFactTypeSchema.parse(factType),
      subject,
      value: numericValue === null ? textValue ?? "" : canonicalFact(numericValue),
      unit: unit as Recommendation["facts"][number]["unit"],
      instrumentId,
      asOf: asOf.toISOString(),
      receivedAt: receivedAt.toISOString(),
      formulaVersion,
      source,
    })),
    explanation: explanation.fallback === null ? { writtenBy: "ai", provider: describeProvider(row.aiProvider) } : { writtenBy: "iuno", reason: explanation.fallback },
    versions: {
      model: usedVersion(row.modelVersion),
      prompt: usedVersion(row.promptVersion),
      answer: usedVersion(row.aiOutputVersion),
      validator: usedVersion(row.validatorVersion),
      policy: row.policyVersion,
      formula: row.formulaVersion,
      schema: row.schemaVersion,
      snapshot: row.snapshotVersion,
    },
    disclaimer: explanation.disclaimer,
  };
}

const PositionSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);

function readCursor(cursor: string): RecommendationPosition {
  const position = PositionSchema.safeParse(decodeCursor(cursor));
  if (!position.success) throw new ApiError(PROBLEM_CODES.invalidCursor);
  const [createdAt, id] = position.data;
  return { createdAt: new Date(createdAt), id };
}

type Sources = {
  userId: string;
  recommendations: RecommendationRepository;
  onboarding: Pick<OnboardingOperations, "findMissingFields">;
  riskAssessments: Pick<RiskAssessmentOperations, "getCurrent">;
  profiles: Pick<FinancialProfileRepository, "getLatest">;
  assessments: Pick<RiskAssessmentRepository, "getLatest">;
  goals: Pick<GoalRepository, "get">;
  settings: Pick<UserSettingsRepository, "findKnownInstruments" | "get">;
  signals: Pick<BehaviorSignalRepository, "listOpen">;
  /** Left out where nothing works in the background. */
  jobs: JobQueue | undefined;
};

export class RecommendationService {
  constructor(private readonly sources: Sources) {}

  /** Accepts the request; the answer is worked out in the background. */
  async request(input: CreateRecommendationRequest, { traceId, idempotencyKey }: MutationContext): Promise<RecommendationJob> {
    const { jobs, userId, recommendations, profiles, assessments } = this.sources;
    if (jobs === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable, "Recommendations are not available in this process.");
    await this.assertProfileReady();
    const today = jakartaDateOf(new Date());
    const goal = input.goalId === null ? undefined : await this.findUsableGoal(input.goalId, today);
    await this.assertKnownInstruments(input.constraints);
    const [profile, assessment] = await Promise.all([profiles.getLatest(), assessments.getLatest()]);
    if (profile === undefined || assessment === undefined) throw new Error("The profile was complete a moment ago");

    const { neededBy } = findNeededBy(today, { goal, horizonMonths: input.horizonMonths ?? null, answers: assessment.answers });
    const constraints: StoredConstraints = { ...input.constraints, assetClasses: input.assetClasses, isHorizonGiven: input.horizonMonths !== undefined };
    const request = await recommendations.withRequestTransaction({ traceId, actorType: "user" }, (own) => own.addRequest({
      goalId: input.goalId,
      financialProfileId: profile.id,
      riskAssessmentId: assessment.id,
      budgetAmount: input.amount,
      confirmedFreeCash: input.confirmedFreeCash,
      horizonMonths: input.horizonMonths ?? wholeMonthsUntil(today, neededBy),
      constraints,
      idempotencyKey,
    }));
    // When this fails, sending the same request again finds the stored one and starts it.
    await jobs.enqueue({ type: CREATE_RECOMMENDATION, payload: { requestId: request.id }, dedupeKey: request.id, userId });
    return this.getJob(request.id);
  }

  async getJob(id: string): Promise<RecommendationJob> {
    const job = await this.sources.recommendations.findJob(id);
    if (job === undefined) throw requestNotFound();
    return toJob(job.request, job.recommendationId, job.events);
  }

  /** What happened after the event with number `after`. */
  async listJobEvents(id: string, after: number): Promise<RecommendationJobEvent[]> {
    return (await this.sources.recommendations.listEvents(id, after)).map(toEvent);
  }

  /** Whatever is being worked out is thrown away. A job that was over already stays as it is. */
  async cancel(id: string, { traceId }: Pick<MutationContext, "traceId">): Promise<RecommendationJob> {
    await this.sources.recommendations.withRequestTransaction({ traceId, actorType: "user" }, (own) => own.reportProgress(id, { type: "cancelled" }));
    return this.getJob(id);
  }

  /** Asks the same again, for the profile and the prices as they are now. */
  async retry(id: string, context: MutationContext): Promise<RecommendationJob> {
    const earlier = await this.sources.recommendations.findRequest(id);
    if (earlier === undefined) throw requestNotFound();
    if (earlier.status !== "failed" && earlier.status !== "cancelled") throw new ApiError(PROBLEM_CODES.jobConflict, "Hanya permintaan yang gagal atau dibatalkan yang bisa dicoba lagi.");
    const { assetClasses, isHorizonGiven, ...constraints } = earlier.constraints as StoredConstraints;
    return this.request({
      goalId: earlier.goalId,
      amount: canonicalMoney(earlier.budgetAmount),
      confirmedFreeCash: canonicalMoney(earlier.confirmedFreeCash),
      ...(isHorizonGiven && { horizonMonths: earlier.horizonMonths }),
      assetClasses,
      constraints,
    }, context);
  }

  async get(id: string): Promise<Recommendation> {
    const found = await this.sources.recommendations.get(id);
    if (found === undefined) throw notFound("Rekomendasi tidak ditemukan.");
    return toRecommendation(found, await listSignalsInForce(this.sources));
  }

  async list({ action, cursor, limit }: RecommendationQuery): Promise<RecommendationPage> {
    // One more than asked for tells whether another page follows.
    const rows = await this.sources.recommendations.list({ actions: action === undefined ? undefined : [action], after: cursor === undefined ? undefined : readCursor(cursor), limit: limit + 1 });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map(toListItem),
      pageInfo: { nextCursor: last === undefined ? null : encodeCursor([last.createdAt.toISOString(), last.id]), hasNextPage: last !== undefined },
    };
  }

  /** Names everything that is missing or outdated at once, so it can be put right in one go. */
  private async assertProfileReady() {
    const missing = await this.sources.onboarding.findMissingFields();
    const issues: ValidationIssue[] = missing.map(({ field }) => ({ path: ["profile", field], code: "missing", message: MISSING_MESSAGES[field] }));
    if (!missing.some(({ field }) => field === "risk_assessment")) {
      const { reassessmentReasons } = await this.sources.riskAssessments.getCurrent();
      issues.push(...reassessmentReasons.map((reason) => ({ path: ["profile", "risk_assessment"], code: reason, message: REASSESSMENT_MESSAGES[reason] })));
    }
    if (issues.length > 0) throw new ApiError(PROBLEM_CODES.profileIncomplete, "Profilmu belum lengkap atau perlu diperbarui.", issues);
  }

  private async findUsableGoal(id: string, today: string): Promise<GoalRow> {
    const goal = await this.sources.goals.get(id);
    if (goal === undefined) throw invalid(["goalId"], "Tujuan ini tidak ditemukan.");
    if (goal.status !== "active") throw invalid(["goalId"], "Tujuan ini sedang tidak aktif. Aktifkan dulu atau pilih tujuan lain.");
    if (goal.targetDate <= today) throw invalid(["goalId"], "Tanggal tujuan ini sudah lewat. Perbarui tanggalnya dulu.");
    return goal;
  }

  private async assertKnownInstruments({ instrumentIds, excludedInstrumentIds }: CreateRecommendationRequest["constraints"]) {
    const given = [...(instrumentIds ?? []).map((id, index) => ({ id, path: ["instrumentIds", String(index)] })), ...excludedInstrumentIds.map((id, index) => ({ id, path: ["excludedInstrumentIds", String(index)] }))];
    const known = new Set(await this.sources.settings.findKnownInstruments(given.map(({ id }) => id)));
    const unknown = given.find(({ id }) => !known.has(id.toLowerCase()));
    if (unknown !== undefined) throw invalid(["constraints", ...unknown.path], "Instrumen ini tidak ditemukan.");
  }
}

export type RecommendationOperations = Pick<RecommendationService, "request" | "getJob" | "listJobEvents" | "cancel" | "retry" | "get" | "list">;
