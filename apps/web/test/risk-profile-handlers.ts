import {
  CreateRiskAssessmentSchema,
  PROBLEM_CODES,
  RiskAssessmentPageSchema,
  RiskAssessmentSchema,
  RiskQuestionnaireSchema,
  type CreateRiskAssessment,
  type RiskAssessment,
  type RiskQuestionnaire,
} from "@iuno/contracts";
import { findAnswerProblems, maxInstrumentRiskLevel, RISK_QUESTIONNAIRE, riskLimitOf, scoreRiskAnswers } from "@iuno/domain/profile";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { invalid, pageOf, problem, readMutation } from "./problems";

const assessedAt = "2026-12-21T20:00:00.000Z";

/** As the API sends it: without the points. */
export const riskQuestionnaire: RiskQuestionnaire = fixture(RiskQuestionnaireSchema, {
  version: RISK_QUESTIONNAIRE.version,
  questions: RISK_QUESTIONNAIRE.questions.map(({ id, dimension, prompt, options }) => ({
    id,
    dimension,
    prompt,
    options: options.map(({ id: optionId, label, lossPercent }) => ({ id: optionId, label, lossPercent: lossPercent ?? null })),
  })),
});

/** The option at the same place for every question; 0 is the first. */
export const answerAll = (option: number): Record<string, string> =>
  Object.fromEntries(riskQuestionnaire.questions.map(({ id, options }) => [id, options[option]?.id ?? ""]));

export function assess(answers: Record<string, string>, overrides: Partial<RiskAssessment> = {}): RiskAssessment {
  const scores = scoreRiskAnswers(answers);
  const riskLimitScore = riskLimitOf(scores);
  return fixture(RiskAssessmentSchema, {
    id: "00000000-0000-4000-8000-000000000031",
    version: 1,
    questionnaireVersion: riskQuestionnaire.version,
    scores,
    riskLimitScore,
    maxInstrumentRiskLevel: maxInstrumentRiskLevel(riskLimitScore),
    answers,
    effectiveFrom: assessedAt,
    effectiveTo: null,
    recordedAt: assessedAt,
    reassessmentReasons: [],
    ...overrides,
  });
}

/** The risk profile as the API keeps it, scored by the same rules from `@iuno/domain`. */
export function riskProfileHandlers(current: RiskAssessment | null = null, earlier: RiskAssessment[] = []) {
  const state = {
    questionnaire: riskQuestionnaire,
    assessment: current,
    /** The ones before it, newest first. */
    earlier,
    /** Every assessment that was added, in order. */
    assessments: [] as CreateRiskAssessment[],
  };
  const handlers: HttpHandler[] = [
    http.get("*/v1/risk-assessments/questionnaire", () => HttpResponse.json(state.questionnaire)),
    http.get("*/v1/risk-assessments/current", ({ request }) => state.assessment === null
      ? problem(request, 404, PROBLEM_CODES.resourceNotFound, "Profil risiko belum dinilai.")
      : HttpResponse.json(state.assessment)),
    http.get("*/v1/risk-assessments", ({ request }) => HttpResponse.json(fixture(RiskAssessmentPageSchema, pageOf(request, state.assessment === null ? [] : [state.assessment, ...state.earlier])))),
    http.post("*/v1/risk-assessments", async ({ request }) => {
      const input = await readMutation(request, CreateRiskAssessmentSchema);
      if (input instanceof Response) return input;
      if (input.questionnaireVersion !== state.questionnaire.version) {
        return invalid(request, [{ path: ["body", "questionnaireVersion"], code: "custom", message: "Versi kuesioner ini tidak berlaku. Muat ulang kuesionernya." }]);
      }
      const problems = findAnswerProblems(input.answers);
      if (problems.length > 0) return invalid(request, problems.map(({ questionId, problem: code }) => ({ path: ["body", "answers", questionId], code, message: "Jawaban ini tidak sesuai." })));
      const version = state.assessment?.version ?? 0;
      if (request.headers.get("If-Match") !== `"${version}"`) return problem(request, 412, PROBLEM_CODES.preconditionFailed, "Data ini sudah diubah dari tempat lain.");
      state.assessments.push(input);
      if (state.assessment !== null) state.earlier = [{ ...state.assessment, effectiveTo: assessedAt }, ...state.earlier];
      state.assessment = assess(input.answers, { id: crypto.randomUUID(), version: version + 1 });
      return HttpResponse.json(state.assessment, { status: 201 });
    }),
  ];
  return { state, handlers };
}
