import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  findAnswerProblems,
  maxInstrumentRiskLevel,
  RISK_DIMENSIONS,
  RISK_LEVEL_MINIMUM_SCORES,
  RISK_QUESTIONNAIRE,
  riskLimitOf,
  scoreRiskAnswers,
  type RiskAnswers,
  type RiskDimension,
} from "./index.js";

const { questions } = RISK_QUESTIONNAIRE;
const answerAll = (choose: (points: number[]) => number): RiskAnswers =>
  Object.fromEntries(questions.map(({ id, options }) => {
    const points = options.map((option) => option.points);
    return [id, options[points.indexOf(choose(points))]!.id];
  }));
const LOWEST = answerAll((points) => Math.min(...points));
const HIGHEST = answerAll((points) => Math.max(...points));

/** Every way to answer the questions of some dimensions. */
function* combinations(dimensions: RiskDimension[]): Generator<RiskAnswers> {
  const asked = questions.filter(({ dimension }) => dimensions.includes(dimension));
  const total = asked.reduce((count, { options }) => count * options.length, 1);
  for (let index = 0; index < total; index += 1) {
    let rest = index;
    const chosen = { ...LOWEST };
    for (const { id, options } of asked) {
      chosen[id as keyof typeof chosen] = options[rest % options.length]!.id;
      rest = Math.floor(rest / options.length);
    }
    yield chosen;
  }
}

describe("risk questionnaire", () => {
  it("asks about every dimension with usable questions", () => {
    expect(new Set(questions.map(({ dimension }) => dimension))).toEqual(new Set(RISK_DIMENSIONS));
    expect(new Set(questions.map(({ id }) => id)).size).toBe(questions.length);
    for (const { options, weight } of questions) {
      expect(weight).toBeGreaterThan(0);
      expect(new Set(options.map(({ id }) => id)).size).toBe(options.length);
      // Each question can move its dimension over the whole range.
      expect(Math.min(...options.map(({ points }) => points))).toBe(0);
      expect(Math.max(...options.map(({ points }) => points))).toBe(100);
    }
  });

  it("is documented exactly as it is scored", () => {
    const document = readFileSync(new URL("../../../../docs/risk-profile.md", import.meta.url), "utf8");
    expect(document).toContain(`Versi kuesioner: \`${RISK_QUESTIONNAIRE.version}\``);
    for (const { id, weight, options } of questions) {
      expect(document).toContain(`| \`${id}\` | ${weight} | ${options.map(({ label, points }) => `${label}: **${points}**`).join("<br>")} |`);
    }
    RISK_LEVEL_MINIMUM_SCORES.forEach((minimum, index) => {
      const maximum = (RISK_LEVEL_MINIMUM_SCORES[index + 1] ?? 101) - 1;
      expect(document).toContain(`| ${minimum}–${maximum} | ${index + 1} |`);
    });
  });
});

describe("scoreRiskAnswers", () => {
  it("spans 0 to 100 in every dimension", () => {
    for (const dimension of RISK_DIMENSIONS) {
      expect(scoreRiskAnswers(LOWEST)[dimension]).toBe(0);
      expect(scoreRiskAnswers(HIGHEST)[dimension]).toBe(100);
    }
  });

  it("weighs the questions of a dimension and rounds down", () => {
    // (30×2 + 70×3 + 75×2 + 30×3) / 10 = 51
    const capacity = { income_stability: "irregular", emergency_cover: "3_to_6_months", debt_burden: "under_15_percent", loss_impact: "major_plans" };
    // (70×1 + 30×2 + 35×1) / 4 = 41.25
    const willingness = { main_goal: "growth", outcome_range: "moderate", fluctuation_comfort: "uneasy" };
    expect(scoreRiskAnswers({ ...LOWEST, ...capacity, ...willingness }))
      .toEqual({ capacity: 51, willingness: 41, lossTolerance: 0, knowledge: 0, horizon: 0 });
  });

  it("never sets a limit above the capacity or the willingness, whatever the answers", () => {
    let checked = 0;
    for (const answers of combinations(["capacity", "willingness"])) {
      const scores = scoreRiskAnswers(answers);
      const limit = riskLimitOf(scores);
      if (limit > scores.capacity || limit > scores.willingness || !Number.isInteger(limit) || limit < 0 || limit > 100
        || RISK_LEVEL_MINIMUM_SCORES[maxInstrumentRiskLevel(limit) - 1]! > Math.min(scores.capacity, scores.willingness)) {
        expect.fail(JSON.stringify({ answers, scores, limit }));
      }
      checked += 1;
    }
    expect(checked).toBe(4 ** 7);
  });

  it("keeps the dimensions apart", () => {
    for (const dimension of RISK_DIMENSIONS) {
      for (const answers of combinations([dimension])) {
        const scores = scoreRiskAnswers(answers);
        expect(scores).toEqual({ ...scoreRiskAnswers(LOWEST), [dimension]: scores[dimension] });
      }
    }
  });
});

describe("findAnswerProblems", () => {
  it("names every question that is missing, unknown, or answered with an unknown option", () => {
    const answers: Record<string, string> = { ...HIGHEST, debt_burden: "a lot", favourite_colour: "blue" };
    delete answers.time_until_use;
    expect(findAnswerProblems(answers)).toEqual([
      { questionId: "debt_burden", problem: "unknown_option" },
      { questionId: "time_until_use", problem: "missing" },
      { questionId: "favourite_colour", problem: "unknown_question" },
    ]);
    expect(() => scoreRiskAnswers(answers)).toThrow(RangeError);
    expect(findAnswerProblems(HIGHEST)).toEqual([]);
    expect(findAnswerProblems({})).toHaveLength(questions.length);
  });
});

describe("maxInstrumentRiskLevel", () => {
  it.each([[0, 1], [14, 1], [15, 2], [44, 3], [45, 4], [89, 6], [90, 7], [100, 7]])("maps a limit of %i to level %i", (score, level) => {
    expect(maxInstrumentRiskLevel(score)).toBe(level);
  });

  it.each([-1, 101, 50.5, Number.NaN])("refuses %d", (score) => {
    expect(() => maxInstrumentRiskLevel(score)).toThrow(RangeError);
  });
});
