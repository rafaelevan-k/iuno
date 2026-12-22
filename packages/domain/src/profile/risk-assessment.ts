import { RISK_DIMENSIONS, RISK_QUESTIONNAIRE, type RiskDimension } from "./risk-questionnaire.js";

/** Chosen option per question. */
export type RiskAnswers = Readonly<Record<string, string>>;
export type RiskScores = Record<RiskDimension, number>;

export type RiskAnswerProblem = {
  questionId: string;
  problem: "missing" | "unknown_option" | "unknown_question";
};

export function findAnswerProblems(answers: RiskAnswers): RiskAnswerProblem[] {
  const { questions } = RISK_QUESTIONNAIRE;
  const problems: RiskAnswerProblem[] = [];
  for (const question of questions) {
    if (!Object.hasOwn(answers, question.id)) {
      problems.push({ questionId: question.id, problem: "missing" });
    } else if (!question.options.some(({ id }) => id === answers[question.id])) {
      problems.push({ questionId: question.id, problem: "unknown_option" });
    }
  }
  for (const questionId of Object.keys(answers)) {
    if (!questions.some(({ id }) => id === questionId)) {
      problems.push({ questionId, problem: "unknown_question" });
    }
  }
  return problems;
}

/** Weighted average per dimension from 0 to 100, rounded down to stay cautious. */
export function scoreRiskAnswers(answers: RiskAnswers): RiskScores {
  if (findAnswerProblems(answers).length > 0) {
    throw new RangeError("answers must cover the whole questionnaire");
  }
  return Object.fromEntries(RISK_DIMENSIONS.map((dimension) => {
    let points = 0;
    let weights = 0;
    for (const question of RISK_QUESTIONNAIRE.questions) {
      if (question.dimension !== dimension) continue;
      const option = question.options.find(({ id }) => id === answers[question.id]);
      points += (option?.points ?? 0) * question.weight;
      weights += question.weight;
    }
    return [dimension, Math.floor(points / weights)];
  })) as RiskScores;
}

/** Being able to take a risk does not make up for not wanting it, or the reverse. */
export function riskLimitOf(scores: Pick<RiskScores, "capacity" | "willingness">): number {
  return Math.min(scores.capacity, scores.willingness);
}

/** Lowest limit that opens each instrument risk level, from 1 to 7. */
export const RISK_LEVEL_MINIMUM_SCORES = [0, 15, 30, 45, 60, 75, 90] as const;

/** The highest instrument risk level that fits the limit. */
export function maxInstrumentRiskLevel(riskLimitScore: number): number {
  if (!Number.isInteger(riskLimitScore) || riskLimitScore < 0 || riskLimitScore > 100) {
    throw new RangeError("riskLimitScore must be an integer from 0 to 100");
  }
  return RISK_LEVEL_MINIMUM_SCORES.filter((minimum) => riskLimitScore >= minimum).length;
}
