import {
  PROBLEM_CODES,
  type CreateRiskAssessment,
  type CursorPage,
  type CursorPaginationQuery,
  type RiskAssessment,
  type RiskQuestionnaire,
} from "@iuno/contracts";
import type {
  FinancialProfileRepository,
  FinancialProfileRow,
  RiskAssessmentRepository,
  RiskAssessmentRow,
} from "@iuno/db";
import { parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import {
  findAnswerProblems,
  findReassessmentReasons,
  maxInstrumentRiskLevel,
  RISK_QUESTIONNAIRE,
  riskLimitOf,
  scoreRiskAnswers,
  type FinancialSituation,
  type RiskAnswerProblem,
} from "@iuno/domain/profile";

import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { pageByVersion } from "../http/version-page.js";

const ANSWER_MESSAGES: Record<RiskAnswerProblem["problem"], string> = {
  missing: "Pertanyaan ini belum dijawab.",
  unknown_option: "Pilihan jawaban ini tidak tersedia.",
  unknown_question: "Pertanyaan ini tidak ada di kuesioner.",
};

/** Points are left out: they would tell which answers raise the limit. */
const questionnaire: RiskQuestionnaire = {
  version: RISK_QUESTIONNAIRE.version,
  questions: RISK_QUESTIONNAIRE.questions.map(({ id, dimension, prompt, options }) => ({
    id,
    dimension,
    prompt,
    options: options.map(({ id: optionId, label, lossPercent }) => ({
      id: optionId,
      label,
      lossPercent: lossPercent ?? null,
    })),
  })),
};

function assertAnswerable(input: CreateRiskAssessment) {
  if (input.questionnaireVersion !== RISK_QUESTIONNAIRE.version) {
    const message = "Versi kuesioner ini tidak berlaku. Muat ulang kuesionernya.";
    throw new ApiError(PROBLEM_CODES.validationError, message, [
      { path: ["body", "questionnaireVersion"], code: "custom", message },
    ]);
  }
  const problems = findAnswerProblems(input.answers);
  if (problems.length > 0) {
    throw new ApiError(
      PROBLEM_CODES.validationError,
      "Jawaban kuesioner belum lengkap atau tidak sesuai.",
      problems.map(({ questionId, problem }) => ({
        path: ["body", "answers", questionId],
        code: problem,
        message: ANSWER_MESSAGES[problem],
      })),
    );
  }
}

function situationOf(profile: FinancialProfileRow): FinancialSituation {
  const toMinor = (value: string) => parseDecimal(value, MONEY_FRACTION_DIGITS);
  return {
    monthlyIncomeMinor: toMinor(profile.monthlyIncome),
    monthlyExpensesMinor: toMinor(profile.monthlyExpenses),
    totalDebtMinor: toMinor(profile.totalDebt),
    emergencyFundMinor: toMinor(profile.emergencyFundCurrent),
  };
}

export class RiskAssessmentService {
  constructor(
    private readonly assessments: RiskAssessmentRepository,
    private readonly profiles: FinancialProfileRepository,
  ) {}

  getQuestionnaire(): RiskQuestionnaire {
    return questionnaire;
  }

  async create(input: CreateRiskAssessment, context: MutationContext): Promise<RiskAssessment> {
    assertAnswerable(input);
    const scores = scoreRiskAnswers(input.answers);
    const riskLimitScore = riskLimitOf(scores);

    const created = await this.assessments.withAppendTransaction(context, async (assessments) => {
      const latest = await assessments.getLatest();
      assertIfMatch(context.ifMatch, latest ?? { version: 0 });

      // Read after the lock was acquired, so it is later than every version.
      const now = await assessments.readClock();
      return assessments.append({
        questionnaireVersion: input.questionnaireVersion,
        capacityScore: scores.capacity,
        willingnessScore: scores.willingness,
        knowledgeScore: scores.knowledge,
        lossToleranceScore: scores.lossTolerance,
        horizonScore: scores.horizon,
        riskLimitScore,
        maxInstrumentRiskLevel: maxInstrumentRiskLevel(riskLimitScore),
        answers: input.answers,
        effectiveFrom: new Date(Math.max(now.getTime(), (latest?.effectiveFrom.getTime() ?? 0) + 1)),
      }, latest, now);
    });
    return this.toRiskAssessment(created);
  }

  async getCurrent(): Promise<RiskAssessment> {
    const latest = await this.assessments.getLatest();
    if (latest === undefined) {
      throw new ApiError(PROBLEM_CODES.resourceNotFound, "Profil risiko belum dinilai.");
    }
    return this.toRiskAssessment(latest);
  }

  list(query: CursorPaginationQuery): Promise<CursorPage<RiskAssessment>> {
    return pageByVersion(
      query,
      (options) => this.assessments.list(options),
      (rows) => Promise.all(rows.map((row) => this.toRiskAssessment(row))),
    );
  }

  private async toRiskAssessment(row: RiskAssessmentRow): Promise<RiskAssessment> {
    return {
      id: row.id,
      version: row.version,
      questionnaireVersion: row.questionnaireVersion,
      scores: {
        capacity: row.capacityScore,
        willingness: row.willingnessScore,
        lossTolerance: row.lossToleranceScore,
        knowledge: row.knowledgeScore,
        horizon: row.horizonScore,
      },
      riskLimitScore: row.riskLimitScore,
      maxInstrumentRiskLevel: row.maxInstrumentRiskLevel,
      answers: row.answers as Record<string, string>,
      effectiveFrom: row.effectiveFrom.toISOString(),
      effectiveTo: row.effectiveTo?.toISOString() ?? null,
      recordedAt: row.recordedAt.toISOString(),
      reassessmentReasons: row.effectiveTo === null ? await this.findReasons(row) : [],
    };
  }

  private async findReasons(row: RiskAssessmentRow): Promise<RiskAssessment["reassessmentReasons"]> {
    const after = await this.profiles.getLatest();
    // What was known at the time or, for want of that, the first baseline since.
    const before = after
      && (await this.profiles.findEffective(row.effectiveFrom, row.recordedAt) ?? await this.profiles.getFirst());
    return findReassessmentReasons({
      assessedAt: row.effectiveFrom,
      now: new Date(),
      situation: before && after && { before: situationOf(before), after: situationOf(after) },
    });
  }
}

export type RiskAssessmentOperations = Pick<
  RiskAssessmentService,
  "getQuestionnaire" | "create" | "getCurrent" | "list"
>;
