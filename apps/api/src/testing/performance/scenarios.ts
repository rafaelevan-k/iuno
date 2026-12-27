import { randomBytes, randomUUID } from "node:crypto";

import { SYNC_BATCH_MAX } from "@iuno/contracts";
import type { IunoDatabase } from "@iuno/db";
import { sql } from "drizzle-orm";

import { jakartaDateOf } from "../../jakarta-time.js";
import { inMonths } from "../recommendations.js";
import { OWNER, waitForJobs, type Account } from "./account.js";
import type { Call } from "./client.js";

export type Surroundings = { call: Call; db: IunoDatabase; account: Account };
/** Visits its routes in the way a person would, and leaves the account about as large as it was. */
export type Scenario = (surroundings: Surroundings, round: number) => Promise<unknown>;

const IMPORT_FORMAT = { delimiter: ";", numberFormat: "id", dateFormat: "YYYY-MM-DD", columns: { date: "Tanggal", type: "Jenis", grossAmount: "Nominal" } };
const daysAgo = (days: number) => jakartaDateOf(new Date(Date.now() - days * 86_400_000));
const moment = () => new Date(Date.now() - 60_000).toISOString();
/** What a deposit or a purchase looks like as a change, out of how it was answered. */
const DEPOSIT = { type: "cash_deposit", grossAmount: "250000", occurredAt: "2026-06-02T03:00:00.000Z", notes: "Gaji" };

export const scenarios: Record<string, Scenario> = {
  "dashboard and portfolio": async ({ call, account }) => {
    await call("GET", "/v1/portfolio/summary");
    await call("GET", "/v1/portfolio/summary", { note: "last year", query: { asOf: new Date(Date.now() - 365 * 86_400_000).toISOString() } });
    for (const period of ["1m", "1y", "all"]) await call("GET", "/v1/portfolio/performance", { note: period, query: { period } });
    await call("GET", "/v1/portfolio/contributions");
    const { items } = await call("GET", "/v1/portfolio/transactions");
    await call("GET", "/v1/portfolio/transactions", { note: "search and filter", query: { search: "ke-42", type: ["buy", "subscription"], limit: "100" } });
    await call("GET", "/v1/portfolio/transactions", { note: "one instrument", query: { instrumentId: account.held[0]!.id, limit: "100" } });
    await call("GET", "/v1/portfolio/transactions/:transactionId", { params: { transactionId: items[0].id } });
  },
  "changing transactions": async ({ call, account }) => {
    const { id: transactionId } = await call("POST", "/v1/portfolio/transactions", { body: DEPOSIT });
    await call("PUT", "/v1/portfolio/transactions/:transactionId", { params: { transactionId }, body: { ...DEPOSIT, grossAmount: "300000" } });
    await call("DELETE", "/v1/portfolio/transactions/:transactionId", { params: { transactionId } });
    const purchase = await call("POST", "/v1/portfolio/transactions", { note: "purchase", body: { type: "buy", instrumentId: account.held[0]!.id, goalId: account.goalIds[0], quantity: "100", unitPrice: "500", grossAmount: "50000", occurredAt: "2026-06-02T03:00:00.000Z" } });
    await call("DELETE", "/v1/portfolio/transactions/:transactionId", { note: "purchase", params: { transactionId: purchase.id } });
  },
  "importing transactions": async ({ call }, round) => {
    await call("GET", "/v1/imports/transactions/template");
    const content = (rows: number) => ["Tanggal;Jenis;Nominal", ...Array.from({ length: rows }, (_, row) => `${daysAgo(30 + row % 300)};Setoran;${100_000 + round * 1_000 + row}`)].join("\n");
    await call("POST", "/v1/imports/transactions/preview", { note: "1,000 rows", body: { fileName: "riwayat.csv", content: content(1_000), format: IMPORT_FORMAT } });
    const { id: importId } = await call("POST", "/v1/imports/transactions/preview", { note: "100 rows", body: { fileName: "riwayat.csv", content: content(100), format: IMPORT_FORMAT } });
    await call("GET", "/v1/imports/:importId/rows", { params: { importId } });
    await call("POST", "/v1/imports/transactions/commit", { note: "100 rows", body: { importId } });
    await call("GET", "/v1/imports/:importId", { params: { importId } });
    await call("GET", "/v1/imports");
    await call("POST", "/v1/imports/:importId/rollback", { params: { importId } });
    const { id: mappingId } = await call("POST", "/v1/imports/mappings", { body: { source: `Broker ${round}`, format: IMPORT_FORMAT } });
    await call("GET", "/v1/imports/mappings");
    await call("DELETE", "/v1/imports/mappings/:mappingId", { params: { mappingId } });
  },
  "exploring instruments": async ({ call, account }, round) => {
    const { items } = await call("GET", "/v1/instruments");
    await call("GET", "/v1/instruments", { note: "every filter", query: { search: "contoh", assetClass: "equity", maxRiskLevel: "6", horizonMonths: "120", maxMinimumPurchase: "900000", priceQuality: "valid", sort: "minimumPurchase", limit: "100" } });
    await call("GET", "/v1/instruments/compare", { query: { ids: items.filter(({ assetClass }: { assetClass: string }) => assetClass === items[0].assetClass).slice(0, 4).map(({ id }: { id: string }) => id).join(",") } });
    const params = { instrumentId: account.held[round % account.held.length]!.id };
    await call("GET", "/v1/instruments/:instrumentId", { params });
    await call("GET", "/v1/instruments/:instrumentId/metrics", { params });
    await call("GET", "/v1/instruments/:instrumentId/corporate-actions", { params });
    await call("GET", "/v1/instruments/:instrumentId/prices", { note: "a year", params, query: { from: daysAgo(365), limit: "500" } });
    await call("GET", "/v1/instruments/:instrumentId/prices", { note: "all versions", params, query: { versions: "all", limit: "500" } });
  },
  "keeping the catalog": async ({ call, db, account }, round) => {
    const identity = { assetClass: "equity", issuerOrManager: "Penerbit baru" };
    const { id: instrumentId } = await call("POST", "/v1/instruments", { body: { ...identity, name: `PT Baru ${round}`, symbol: `N${round}` } });
    await call("PATCH", "/v1/instruments/:instrumentId", { params: { instrumentId }, body: { category: "Perbankan", metadataSource: "Prospektus", metadataVerifiedOn: "2026-01-01" } });
    const { id: actionId } = await call("POST", "/v1/instruments/:instrumentId/corporate-actions", { params: { instrumentId }, body: { type: "stock_split", effectiveDate: "2026-06-01", unitsBefore: "1", unitsAfter: "2", source: "Pengumuman bursa" } });
    await call("DELETE", "/v1/instruments/:instrumentId/corporate-actions/:actionId", { params: { instrumentId, actionId } });
    const other = await call("POST", "/v1/instruments", { body: { ...identity, name: `PT Ganda ${round}`, symbol: `G${round}` } });
    await call("POST", "/v1/instruments/:instrumentId/merge", { params: { instrumentId: other.id }, body: { intoId: instrumentId } });

    const [day, symbols] = [daysAgo(3 + round % 200), ["C000", "C002", "C004", "C008", "C010"]];
    await call("POST", "/v1/market-snapshots", { body: { instrumentId: account.instrumentIds[2], date: day, unitPrice: String(480 + round), source: "Laman bursa", acceptWarnings: true } });
    const file = { source: "Laman bursa", format: { delimiter: ";", numberFormat: "en", dateFormat: "YYYY-MM-DD", columns: { date: "Tanggal", unitPrice: "Harga", instrumentSymbol: "Kode" } } };
    const content = ["Tanggal;Kode;Harga", ...Array.from({ length: 500 }, (_, row) => `${daysAgo(10 + Math.floor(row / 5) + round)};${symbols[row % 5]};${600 + round}`)].join("\n");
    await call("POST", "/v1/imports/prices/preview", { note: "500 rows", body: { ...file, content } });
    await call("POST", "/v1/imports/prices/commit", { note: "500 rows", body: { ...file, content, acceptRows: Array.from({ length: 100 }, (_, row) => row + 2) } }).catch(() => call("POST", "/v1/imports/prices/commit", { note: "500 rows", body: { ...file, content } }));
    // Each of these prices has the metrics calculated again.
    await waitForJobs(db);
  },
  "sources and health": async ({ call, db }, round) => {
    await call("GET", "/v1/data-sources");
    await call("GET", "/v1/indicators");
    await call("GET", "/v1/indicators/:indicator/values", { params: { indicator: "bi_rate" } });
    await call("POST", "/v1/indicators", { body: { indicator: "inflation_yoy", date: daysAgo(round + 1), value: "2.75", source: "BPS" } });
    await call("POST", "/v1/imports/indicators", { note: "60 values", body: { source: "Bank Indonesia", content: ["indikator;tanggal;nilai", ...Array.from({ length: 60 }, (_, month) => `bi_rate;${inMonths(-month - 1)};${5 + round % 2},25`)].join("\n") } });
    await call("GET", "/v1/data-health");
    // Nobody may ask again within a few minutes.
    await db.execute(sql`delete from jobs where type = 'refresh_prices'`);
    await call("POST", "/v1/data-health/refresh");
    await db.execute(sql`insert into jobs (type, status, attempts, max_attempts, error_code, created_at, finished_at) values ('check_alerts', 'dead', 5, 5, 'UNEXPECTED', now() - interval '1 hour', now() - interval '50 minutes')`);
    const { jobs } = await call("GET", "/v1/system-health");
    await call("POST", "/v1/system-health/jobs/:jobId/retry", { params: { jobId: jobs.failed[0].id } });
    await waitForJobs(db);
  },
  "watching": async ({ call }) => {
    const { items } = await call("GET", "/v1/watchlist");
    const { id: itemId, instrument } = items[0];
    await call("GET", "/v1/watchlist/:itemId", { params: { itemId } });
    await call("PUT", "/v1/watchlist/:itemId", { params: { itemId }, body: { reason: "Masih murah", targetPrice: { direction: "below", unitPrice: "100" } } });
    await call("DELETE", "/v1/watchlist/:itemId", { params: { itemId } });
    await call("POST", "/v1/watchlist", { body: { instrumentId: instrument.id, reason: "Kinerjanya konsisten" } });
    const { items: notifications } = await call("GET", "/v1/notifications");
    await call("GET", "/v1/notifications/:notificationId", { params: { notificationId: notifications[0].id } });
    await call("POST", "/v1/notifications/read", { body: { ids: [notifications[0].id] } });
    const { push, quietHours } = await call("GET", "/v1/notification-settings");
    await call("PUT", "/v1/notification-settings", { body: { push, quietHours } });
    const { id: subscriptionId } = await call("POST", "/v1/push-subscriptions", { body: { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, keys: { p256dh: randomBytes(65).toString("base64url"), auth: randomBytes(16).toString("base64url") } } });
    await call("GET", "/v1/push-subscriptions");
    await call("DELETE", "/v1/push-subscriptions/:subscriptionId", { params: { subscriptionId } });
  },
  "profile and settings": async ({ call }) => {
    await call("GET", "/v1/sign-in-options");
    await call("GET", "/v1/profile/financial-baselines");
    await call("GET", "/v1/profile/financial-baselines/current");
    await call("POST", "/v1/profile/financial-baselines", { body: { monthlyIncome: "20000000", monthlyExpenses: "8000000", totalDebt: "0", emergencyFundCurrent: "30000000", investableBudget: "5000000" } });
    const questionnaire = await call("GET", "/v1/risk-assessments/questionnaire");
    await call("GET", "/v1/risk-assessments");
    const { answers } = await call("GET", "/v1/risk-assessments/current");
    await call("POST", "/v1/risk-assessments", { body: { questionnaireVersion: questionnaire.version, answers } });
    const consents = await call("GET", "/v1/consents");
    await call("POST", "/v1/consents", { body: { type: "disclaimer", granted: true, documentVersion: consents.documentVersions.disclaimer } });
    const settings = await call("GET", "/v1/settings");
    await call("PUT", "/v1/settings", { body: { ...settings, version: undefined, updatedAt: undefined } });
    await call("GET", "/v1/onboarding");
    await call("PATCH", "/v1/onboarding", { body: { currentStep: "confirmation" } });
    await call("POST", "/v1/product-events", { body: { name: "app_started", subjectId: randomUUID() } });
  },
  "goals and scenarios": async ({ call, account }) => {
    await call("GET", "/v1/goals");
    const [goalId] = account.goalIds as [string];
    await call("GET", "/v1/goals/:goalId", { params: { goalId } });
    await call("POST", "/v1/goals/:goalId/projection", { params: { goalId }, body: {} });
    const goal = { name: "Liburan", targetAmount: "20000000", targetDate: inMonths(24), priority: 5, targetAllocation: { money_market_fund: "100" } };
    const { id } = await call("POST", "/v1/goals", { body: goal });
    await call("PUT", "/v1/goals/:goalId", { params: { goalId: id }, body: { ...goal, priority: 4, status: "active" } });
    await call("DELETE", "/v1/goals/:goalId", { params: { goalId: id } });
    await call("GET", "/v1/scenarios");
    await call("POST", "/v1/scenarios", { body: { marketDropPercent: "30", incomeDropPercent: "50" } });
  },
  "recommendations": async ({ call, db, account }) => {
    await call("GET", "/v1/recommendations");
    const { id: jobId } = await call("POST", "/v1/recommendation-requests", { body: { goalId: account.goalIds[0], amount: "1000000", confirmedFreeCash: "5000000" } });
    await call("GET", "/v1/recommendation-jobs/:jobId", { params: { jobId } });
    await call("POST", "/v1/recommendation-jobs/:jobId/cancel", { params: { jobId } });
    await waitForJobs(db);
    await call("POST", "/v1/recommendation-jobs/:jobId/retry", { params: { jobId } });
    await waitForJobs(db);
    await call("GET", "/v1/recommendation-jobs/:jobId/events", { params: { jobId } });
    const [recommendationId] = account.recommendationIds as [string];
    await call("GET", "/v1/recommendations/:recommendationId", { params: { recommendationId } });
    await call("GET", "/v1/recommendations/:recommendationId/decisions", { params: { recommendationId } });
    await call("POST", "/v1/recommendations/:recommendationId/decision", { params: { recommendationId }, body: { decision: "defer", reason: "Menunggu gajian", reviewOn: inMonths(1) } });
  },
  "journal and reviews": async ({ call, account }) => {
    // About a purchase of today, so that its review has something to look at. It is due before all others.
    const purchase = await call("POST", "/v1/portfolio/transactions", { note: "purchase", body: { type: "buy", instrumentId: account.held[0]!.id, quantity: "100", unitPrice: "500", grossAmount: "50000", occurredAt: moment() } });
    const entry = { thesis: "Labanya tumbuh terus.", expectation: "Naik pelan", emotion: "calm", instrumentId: account.held[0]!.id, transactionId: purchase.id, reviewOn: daysAgo(-1) };
    await call("GET", "/v1/journal");
    const { id: entryId } = await call("POST", "/v1/journal", { body: entry });
    await call("GET", "/v1/journal/:entryId", { params: { entryId } });
    await call("PUT", "/v1/journal/:entryId", { params: { entryId }, body: { ...entry, thesis: "Labanya mulai melambat." } });
    await call("GET", "/v1/outcome-reviews/summary");
    const { items } = await call("GET", "/v1/outcome-reviews");
    const params = { reviewId: items.find(({ source }: { source: { journalEntryId?: string } }) => source.journalEntryId === entryId).id };
    await call("GET", "/v1/outcome-reviews/:reviewId", { params });
    await call("PUT", "/v1/outcome-reviews/:reviewId/due-date", { params, body: { dueOn: inMonths(1) } });
    await call("PUT", "/v1/outcome-reviews/:reviewId/completion", { params, body: { thesisStatus: "holds", triggersChecked: true, nextReviewOn: inMonths(1) } });
    await call("DELETE", "/v1/journal/:entryId", { params: { entryId } });
    await call("POST", "/v1/journal/:entryId/restore", { params: { entryId } });
    await call("DELETE", "/v1/journal/:entryId", { params: { entryId } });
    await call("DELETE", "/v1/portfolio/transactions/:transactionId", { note: "purchase", params: { transactionId: purchase.id } });
  },
  "behavior": async ({ call, db, account }) => {
    await db.execute(sql`delete from behavior_signals where user_id = ${account.userId}`);
    await db.execute(sql`insert into behavior_signals (user_id, signal_type, evidence_references, confidence, considered, formula_version) values (${account.userId}, 'fomo', '[]', '0.7', 4, 'performance')`);
    const { items } = await call("GET", "/v1/behavior/signals", { query: { status: "all" } });
    const params = { signalId: items[0].id };
    await call("GET", "/v1/behavior/signals/:signalId", { params });
    await call("POST", "/v1/behavior/signals/:signalId/confirm", { params });
    await call("PUT", "/v1/behavior/signals/:signalId/correction", { params, body: { excludedEvidence: [], note: "Bukan karena ikut-ikutan" } });
    await call("POST", "/v1/behavior/signals/:signalId/dismiss", { params });
    await call("DELETE", "/v1/behavior/signals/:signalId", { params });
  },
  "asking the assistant": async ({ call, db }) => {
    await call("GET", "/v1/assistant/options");
    await call("GET", "/v1/assistant/threads");
    const { threadId, messageId } = await call("POST", "/v1/assistant/threads", { body: { question: "Bagaimana portofolioku sekarang?" } });
    await waitForJobs(db);
    await call("GET", "/v1/assistant/threads/:threadId", { params: { threadId } });
    await call("GET", "/v1/assistant/messages/:messageId", { params: { messageId } });
    await call("GET", "/v1/assistant/messages/:messageId/events", { params: { messageId } });
    const next = await call("POST", "/v1/assistant/threads/:threadId/messages", { params: { threadId }, body: { question: "Bagaimana tujuanku?" } });
    await call("POST", "/v1/assistant/messages/:messageId/cancel", { params: { messageId: next.messageId } });
    await waitForJobs(db);
    await call("DELETE", "/v1/assistant/threads/:threadId", { params: { threadId } });
    await call("GET", "/v1/ai/models");
    await call("GET", "/v1/ai/usage");
  },
  "synchronizing": async ({ call }) => {
    const changes = await call("GET", "/v1/sync/changes", { query: { limit: "100" } });
    await call("GET", "/v1/sync/changes", { note: "next page", query: { limit: "100", cursor: changes.cursor } });
    const operations = Array.from({ length: SYNC_BATCH_MAX }, () => ({ id: randomUUID(), entityId: randomUUID(), entity: "transaction", operation: "create", data: { ...DEPOSIT, occurredAt: moment() } }));
    await call("POST", "/v1/sync/batch", { note: "as many as allowed", body: { operations } });
    const [first, second, ...rest] = operations as [typeof operations[number], typeof operations[number], ...typeof operations];
    await call("POST", "/v1/sync/batch", { note: "1 change", body: { operations: [{ id: randomUUID(), entityId: second.entityId, entity: "transaction", operation: "delete", base: { version: 1 } }] } });
    await call("PUT", "/v1/portfolio/transactions/:transactionId", { params: { transactionId: first.entityId }, body: { ...DEPOSIT, grossAmount: "260000" } });
    await call("POST", "/v1/sync/batch", { note: "1 change", body: { operations: [{ id: randomUUID(), entityId: first.entityId, entity: "transaction", operation: "update", base: { version: 1, data: first.data }, data: { ...first.data, grossAmount: "270000" } }] } });
    const { items } = await call("GET", "/v1/sync/conflicts");
    const conflict = items.at(-1);
    const [params, choice] = [{ operationId: conflict.id }, { choice: "device", serverVersion: conflict.server.version }];
    await call("POST", "/v1/sync/conflicts/:operationId/preview", { params, body: choice });
    await call("POST", "/v1/sync/conflicts/:operationId/resolve", { params, body: choice });
    await call("DELETE", "/v1/portfolio/transactions/:transactionId", { params: { transactionId: first.entityId } });
    await call("POST", "/v1/sync/batch", { note: "as many as allowed", body: { operations: rest.map(({ entityId }) => ({ id: randomUUID(), entityId, entity: "transaction", operation: "delete", base: { version: 1 } })) } });
  },
  "privacy": async ({ call, db }) => {
    const signIn = () => call("POST", "/api/auth/sign-in/email", { body: { email: OWNER.email, password: OWNER.password } });
    await call("GET", "/v1/account/deletion");
    // It takes a recent sign-in to ask for it, and it ends every session.
    await signIn();
    await call("DELETE", "/v1/account");
    await signIn();
    await call("DELETE", "/v1/account/deletion");
    await call("POST", "/v1/privacy/export");
    await waitForJobs(db);
    const { export: made } = await call("GET", "/v1/privacy/export");
    await call("GET", "/v1/privacy/export/:exportId/download", { note: "until the file begins", measureUntil: "it begins", params: { exportId: made.id } });
  },
};

/** Say here why nobody waits for a route, or it has to be visited above. */
export const NOT_MEASURED: Record<string, string> = {
  "ALL /api/auth/*path": "Better Auth answers it; a password takes long to check on purpose",
  "GET /v1": "reads nothing",
  "GET /v1/health": "reads nothing",
  "GET /v1/ready": "one trivial query",
  "GET /v1/openapi.json": "reads nothing",
};
