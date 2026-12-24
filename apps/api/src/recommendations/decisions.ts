import { EmotionSchema, PROBLEM_CODES, type RecommendationDecision, type RecommendationDecisionList, type RecordDecision } from "@iuno/contracts";
import type { BehaviorSignalRepository, DecisionRepository, DecisionRow, UserSettingsRepository } from "@iuno/db";

import { listSignalsInForce } from "../behavior/in-force.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { pauseOf } from "./pause.js";
import { StoredPauseSchema } from "./record.js";

const invalid = (field: string, message: string) => new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);

const toDecision = ({ id, decision, actualAmount, reason, emotionTag, reviewOn, decidedAt }: DecisionRow): RecommendationDecision => ({
  id,
  decision: decision as RecommendationDecision["decision"],
  actualAmount: actualAmount === null ? null : moneyFromMinor(moneyToMinor(actualAmount)),
  reason,
  emotion: EmotionSchema.nullable().parse(emotionTag),
  reviewOn,
  decidedAt: decidedAt.toISOString(),
});

export class DecisionService {
  constructor(
    private readonly decisions: DecisionRepository,
    private readonly sources: { signals: Pick<BehaviorSignalRepository, "listOpen">; settings: Pick<UserSettingsRepository, "get"> },
  ) {}

  async list(recommendationId: string): Promise<RecommendationDecisionList> {
    await this.find(recommendationId);
    return { items: (await this.decisions.list(recommendationId)).map(toDecision) };
  }

  /** Adds to what was decided before. Buying, and writing that down, is up to the user. */
  async record(recommendationId: string, input: RecordDecision, context: Pick<MutationContext, "traceId">): Promise<RecommendationDecision> {
    const { action, explanation } = await this.find(recommendationId);
    if (input.decision === "accept" && action === "CONSIDER_BUY" && input.actualAmount === null) throw invalid("actualAmount", "Isi nominal yang benar-benar kamu pakai.");
    if (input.decision === "accept" && action === "CONSIDER_BUY" && input.reason === null) await this.assertNotPaused(explanation);
    if (input.decision === "defer" && input.reviewOn <= jakartaDateOf(new Date())) throw invalid("reviewOn", "Pilih tanggal setelah hari ini.");
    return toDecision(await this.decisions.add(recommendationId, {
      decision: input.decision,
      actualAmount: input.decision === "accept" ? input.actualAmount : null,
      reason: input.reason,
      emotionTag: input.emotion,
      reviewOn: input.decision === "defer" ? input.reviewOn : null,
    }, context));
  }

  /** The user can always go on, but has to say why. */
  private async assertNotPaused(explanation: unknown): Promise<void> {
    const pausedUntil = pauseOf(StoredPauseSchema.parse(explanation), await listSignalsInForce(this.sources), new Date());
    if (pausedUntil !== null) throw invalid("reason", "Rekomendasi ini masih dalam jeda pertimbangan. Tulis alasanmu untuk menerimanya sekarang.");
  }

  private async find(recommendationId: string) {
    const recommendation = await this.decisions.findRecommendation(recommendationId);
    if (recommendation === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Rekomendasi tidak ditemukan.");
    return recommendation;
  }
}

export type DecisionOperations = Pick<DecisionService, "list" | "record">;
