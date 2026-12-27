import { randomUUID } from "node:crypto";

import type { ConsentList, CreateInstrument, Goal, Instrument, PortfolioTransaction, RiskQuestionnaire } from "@iuno/contracts";
import { expect, type APIRequestContext } from "@playwright/test";

import { WEB_ORIGIN } from "./addresses.js";
import { jakartaDay } from "./dates.js";
import { OWNER } from "./test.js";

/** Asks the API what the web app would ask, along the same way, with the cookies of `request`. */
export function createApiClient(request: APIRequestContext) {
  return async <Answer>(method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: object): Promise<Answer> => {
    const response = await request.fetch(`${WEB_ORIGIN}/api${path}`, { method, headers: { Origin: WEB_ORIGIN, ...(method === "GET" ? {} : { "Idempotency-Key": randomUUID() }) }, ...(body === undefined ? {} : { data: body }) });
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true);
    return (await response.json()) as Answer;
  };
}
export type Api = ReturnType<typeof createApiClient>;

export const FUND = "Reksa Dana Contoh";
const FREE = { percent: "0", fixed: "0", minimum: "0" };

export type Account = { goal: Goal; fund: Instrument; deposit: PortfolioTransaction };

/** An owner who is signed in and has done the onboarding, with Rp 5.000.000 and a fund that has no price yet. */
export async function createAccount(api: Api): Promise<Account> {
  await api("POST", "/auth/sign-up/email", OWNER);
  const { documentVersions } = await api<ConsentList>("GET", "/v1/consents");
  for (const type of ["privacy_notice", "disclaimer"] as const) await api("POST", "/v1/consents", { type, granted: true, documentVersion: documentVersions[type] });
  await api("POST", "/v1/consents", { type: "ai_processing", granted: true, documentVersion: documentVersions.ai_processing, provider: "openai" });
  await api("POST", "/v1/profile/financial-baselines", { monthlyIncome: "15000000", monthlyExpenses: "5000000", totalDebt: "0", emergencyFundCurrent: "20000000", investableBudget: "2000000" });
  const { version, questions } = await api<RiskQuestionnaire>("GET", "/v1/risk-assessments/questionnaire");
  await api("POST", "/v1/risk-assessments", { questionnaireVersion: version, answers: { ...Object.fromEntries(questions.map(({ id, options }) => [id, options.at(-1)!.id])), bond_prices: "fall", diversification: "equity_fund" } });
  const goal = await api<Goal>("POST", "/v1/goals", { name: "Rumah pertama", targetAmount: "300000000", targetDate: jakartaDay(3_650), priority: 1, targetAllocation: { bond_fund: "100" } });
  const fund = await api<Instrument>("POST", "/v1/instruments", {
    assetClass: "bond_fund", name: FUND, symbol: null, issuerOrManager: "Manajer Contoh", minimumOrder: "10000", lotSize: "0.0001", fees: { buy: FREE, sell: FREE, annualPercent: "1" }, riskLevel: 3, horizonMonthsMinimum: 12,
    liquidity: { access: "daily", settlementDays: 3, lockUpMonths: 0, notes: null }, category: "Obligasi", benchmark: "Indeks obligasi", metadataSource: "Prospektus", metadataVerifiedOn: jakartaDay(),
  } satisfies CreateInstrument);
  const deposit = await api<PortfolioTransaction>("POST", "/v1/portfolio/transactions", { type: "cash_deposit", grossAmount: "5000000", occurredAt: `${jakartaDay(-10)}T02:00:00.000Z`, notes: "Gaji" });
  await api("PATCH", "/v1/onboarding", { completed: true });
  return { goal, fund, deposit };
}

export const recordPrice = (api: Api, { id }: Instrument, unitPrice: string, daysAgo = 0) =>
  api("POST", "/v1/market-snapshots", { instrumentId: id, date: jakartaDay(-daysAgo), unitPrice, source: "Situs manajer investasi" });
