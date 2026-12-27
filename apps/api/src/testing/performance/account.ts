import { randomUUID } from "node:crypto";

import type { DatabaseClient, IunoDatabase } from "@iuno/db";
import { users } from "@iuno/db/schema";
import { sql } from "drizzle-orm";

import { recordDailyValues } from "../../portfolio/snapshots.js";
import { inMonths } from "../recommendations.js";
import type { Call } from "./client.js";
import { FIVE_YEARS, seedLedger, type LedgerSize } from "./seed.js";

export const OWNER = { name: "Pemilik", email: "owner@example.com", password: "a password for measuring only" };

export type AccountSize = LedgerSize & {
  watched: number;
  journalEntries: number;
  recommendations: number;
  conversations: number;
  /** Of what the system keeps for a while: notifications, jobs, fetched prices, uses of AI, and events. */
  records: number;
};
export const BUSY: AccountSize = { ...FIVE_YEARS, watched: 60, journalEntries: 150, recommendations: 12, conversations: 12, records: 3_000 };
export const SMALL: AccountSize = { instruments: 16, traded: 8, transactions: 60, watched: 3, journalEntries: 3, recommendations: 1, conversations: 1, records: 3 };

export const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Until all that was started in the background is done, so that it does not slow down what is measured. What is planned for later does not count. */
export async function waitForJobs(db: IunoDatabase): Promise<void> {
  for (let waited = 0; waited < 1_200; waited += 1) {
    const [open] = await db.execute<{ count: number }>(sql`select count(*)::int as count from jobs where status = 'running' or (status = 'queued' and run_after <= now())`) as unknown as { count: number }[];
    if (open?.count === 0) return;
    await pause(100);
  }
  throw new Error("The background work does not end");
}

export type Account = {
  userId: string;
  goalIds: string[];
  instrumentIds: string[];
  /** Of the ones that are held now. */
  held: { id: string; assetClass: string }[];
  recommendationIds: string[];
};
/** `owner` is the owner of the database, and `worker` does the jobs. */
type Databases = { owner: DatabaseClient; worker: DatabaseClient };

async function signUp(call: Call, db: IunoDatabase): Promise<Pick<Account, "userId" | "goalIds">> {
  await call("POST", "/api/auth/sign-up/email", { body: OWNER });
  const { documentVersions } = await call("GET", "/v1/consents");
  for (const type of ["privacy_notice", "disclaimer"]) await call("POST", "/v1/consents", { body: { type, granted: true, documentVersion: documentVersions[type] } });
  for (const type of ["ai_processing", "ai_journal_processing"]) await call("POST", "/v1/consents", { body: { type, granted: true, documentVersion: documentVersions[type], provider: "openai" } });
  const [user] = await db.select({ id: users.id }).from(users);
  if (user === undefined) throw new Error("Signing up made no user");

  await call("POST", "/v1/profile/financial-baselines", { body: { monthlyIncome: "20000000", monthlyExpenses: "8000000", totalDebt: "0", emergencyFundCurrent: "30000000", investableBudget: "5000000" } });
  const questionnaire = await call("GET", "/v1/risk-assessments/questionnaire");
  await call("POST", "/v1/risk-assessments", { body: { questionnaireVersion: questionnaire.version, answers: { ...Object.fromEntries(questionnaire.questions.map(({ id, options }: { id: string; options: { id: string }[] }) => [id, options.at(-1)!.id])), bond_prices: "fall", diversification: "equity_fund" } } });
  const goalIds: string[] = [];
  for (const [index, name] of ["Rumah", "Pensiun", "Pendidikan", "Dana darurat"].entries()) {
    goalIds.push((await call("POST", "/v1/goals", { body: { name, targetAmount: "500000000", targetDate: inMonths(60 + index * 12), priority: index + 1, targetAllocation: { bond_fund: "60", equity_fund: "40" } } })).id);
  }
  return { userId: user.id, goalIds };
}

/** Leaves something behind on every page. Doing it again adds as much once more, about other instruments. */
export async function useMore(call: Call, { owner: { db }, worker }: Databases, { userId, goalIds, ...earlier }: Pick<Account, "userId" | "goalIds"> & Partial<Account>, size: AccountSize): Promise<Account> {
  const { instrumentIds, held } = await seedLedger(db, userId, size, earlier.instrumentIds?.length);
  await db.execute(sql`analyze`);
  await call("PATCH", "/v1/onboarding", { body: { completed: true } });

  for (const instrumentId of instrumentIds.slice(-size.watched)) await call("POST", "/v1/watchlist", { body: { instrumentId, reason: "Kinerjanya konsisten", targetPrice: { direction: "below", unitPrice: "100" } } });
  const journal = { expectation: "Naik pelan", emotion: "calm", aiAllowed: true };
  for (let index = 0; index < size.journalEntries; index += 1) await call("POST", "/v1/journal", { body: { ...journal, thesis: `Alasan ke-${index}: ${"pasar terlihat murah dan arus kas perusahaan sehat. ".repeat(6)}`, instrumentId: instrumentIds[index % size.traded], reviewOn: inMonths(1 + index % 12) } });

  for (let index = 0; index < size.recommendations; index += 1) {
    await call("POST", "/v1/recommendation-requests", { body: { goalId: goalIds[index % goalIds.length], amount: "1000000", confirmedFreeCash: "5000000" } });
    await waitForJobs(db);
  }
  const recommendationIds: string[] = (await call("GET", "/v1/recommendations", { query: { limit: "25" } })).items.map(({ id }: { id: string }) => id);
  for (const recommendationId of recommendationIds) await call("POST", "/v1/recommendations/:recommendationId/decision", { params: { recommendationId }, body: { decision: "defer", reason: "Menunggu gajian", reviewOn: inMonths(1) } });
  for (let index = 0; index < size.conversations; index += 1) await call("POST", "/v1/assistant/threads", { body: { question: "Bagaimana portofolioku sekarang?" } });
  await waitForJobs(db);

  await recordDailyValues(worker.db, userId, { traceId: randomUUID() });
  await db.execute(sql`insert into notifications (user_id, type, title, message, created_at, read_at) select ${userId}::uuid, 'review_due', 'Ada tinjauan', 'Satu catatan menunggu ditinjau.', now() - n * interval '9 hours', case when n > 20 then now() end from generate_series(1, ${size.records}::int) as n`);
  await db.execute(sql`insert into data_fetches (provider, instrument_id, outcome, reason, raw_payload, received_at) select 'eodhd', (array[${sql.join(instrumentIds.map((id) => sql`${id}::uuid`), sql`, `)}])[1 + n % ${instrumentIds.length}::int], case when n % 40 = 1 then 'failed' else 'stored' end, case when n % 40 = 1 then 'UNAVAILABLE' end, '{"close": 1500}', now() - n * interval '10 minutes' from generate_series(1, ${size.records}::int) as n`);
  await db.execute(sql`
    with added as (
      insert into jobs (type, status, attempts, max_attempts, error_code, created_at, finished_at)
      select 'refresh_prices', case when n % 100 = 1 then 'dead' else 'succeeded' end, 1, 5, case when n % 100 = 1 then 'UNEXPECTED' end, now() - n * interval '1 hour', now() - n * interval '1 hour' + interval '9 seconds'
      from generate_series(1, ${size.records}::int) as n
      returning id, status, error_code, created_at, finished_at
    )
    insert into job_attempts (job_id, number, status, error_code, started_at, finished_at)
    select id, 1, case when status = 'dead' then 'failed' else 'succeeded' end, error_code, created_at, finished_at from added
  `);
  const usage = sql.raw("user_id, purpose, recommendation_request_id, provider, model, prompt_version, outcome, problems, reserved_cost, cost, cost_usd, idr_per_usd, input_tokens, cached_input_tokens, cache_write_tokens, output_tokens, reasoning_tokens, duration_ms");
  await db.execute(sql`insert into ai_usage_events (${usage}, created_at, completed_at) select ${usage}, now() - n * interval '3 hours', now() - n * interval '3 hours' + interval '4 seconds' from (select * from ai_usage_events limit 1) as sample, generate_series(1, ${size.records}::int) as n`);
  await db.execute(sql`insert into product_events (user_id, name, subject_id, duration_ms, occurred_at) select ${userId}::uuid, 'dashboard_shown', gen_random_uuid(), 1500, now() - n * interval '6 hours' from generate_series(1, ${size.records}::int) as n`);
  await db.execute(sql`analyze`);
  return { userId, goalIds, held, recommendationIds, instrumentIds: [...earlier.instrumentIds ?? [], ...instrumentIds] };
}

export const fillAccount = async (call: Call, databases: Databases, size: AccountSize): Promise<Account> =>
  useMore(call, databases, await signUp(call, databases.owner.db), size);
