import { randomUUID } from "node:crypto";

import type { RiskQuestionnaire } from "@iuno/contracts";
import type { IunoDatabase } from "@iuno/db";
import { marketSnapshots, type instruments } from "@iuno/db/schema";
import { seedInstrument } from "@iuno/db/testing";
import { addMonths } from "@iuno/domain/goals";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import type { Express } from "express";

import { jakartaDateOf } from "../jakarta-time.js";
import { browser } from "./browser.js";

const DAY_MS = 86_400_000;
export const FREE = { percent: "0", fixed: "0", minimum: "0" };
const FUND = {
  metadataStatus: "complete", metadataSource: "Prospektus", metadataVerifiedOn: "2026-01-01",
  symbol: null, minimumOrder: "10000", lotSize: "0.0001", feeSchedule: { buy: FREE, sell: FREE, annualPercent: "1" }, riskLevel: 2, horizonMonthsMinimum: 0,
  liquidityTerms: { access: "daily", settlementDays: 2, lockUpMonths: 0, notes: null }, category: "Umum", benchmark: "Indeks obligasi",
} as const;

export const inMonths = (months: number) => addMonths(jakartaDateOf(new Date()), months);

/** Sends one change, the way the web does. */
export const post = (app: Express, path: string, body: object = {}) => browser(app).post(path).set("Idempotency-Key", randomUUID()).send(body);

/** Makes a user who may invest in anything, with a full emergency fund. Gives the ID of the goal. */
export async function completeProfile(app: Express, { baseline = {}, goal = {} }: { baseline?: object; goal?: object } = {}): Promise<string> {
  for (const type of ["privacy_notice", "disclaimer"] as const) await post(app, "/v1/consents", { type, granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS[type] }).expect(200);
  await post(app, "/v1/profile/financial-baselines", { monthlyIncome: "10000000", monthlyExpenses: "5000000", totalDebt: "0", emergencyFundCurrent: "15000000", investableBudget: "200000", ...baseline }).expect(201);
  const { version, questions } = (await browser(app).get("/v1/risk-assessments/questionnaire")).body as RiskQuestionnaire;
  await post(app, "/v1/risk-assessments", {
    questionnaireVersion: version,
    answers: { ...Object.fromEntries(questions.map(({ id, options }) => [id, options.at(-1)!.id])), bond_prices: "fall", diversification: "equity_fund" },
  }).expect(201);
  return (await post(app, "/v1/goals", { name: "Rumah", targetAmount: "500000000", targetDate: inMonths(120), priority: 1, targetAllocation: { bond_fund: "100" }, ...goal }).expect(201)).body.id as string;
}

/** A bond fund with prices of more than three years, so everything about it is known. The last one is from `weeksAgo`. */
export async function seedFund(db: IunoDatabase, name: string, changes: Partial<typeof instruments.$inferInsert> = {}, { weeks = 170, weeksAgo = 0, lastPrice = 1_500 } = {}) {
  const fund = await seedInstrument(db, { ...FUND, assetClass: "bond_fund", name, issuerOrManager: `Manajer ${name}`, ...changes });
  if (weeks > 0) {
    await db.insert(marketSnapshots).values(Array.from({ length: weeks }, (_, week) => {
      const asOf = new Date(Date.now() - (weeksAgo + week) * 7 * DAY_MS - 60_000);
      return { instrumentId: fund.id, source: "test", asOf, receivedAt: asOf, qualityStatus: "valid" as const, qualityIssues: [], rawPayload: {}, unitPrice: String(lastPrice - week - (week % 5) * 4), normalizedValues: {}, normalizationVersion: "test-v1" };
    }));
  }
  return fund;
}
