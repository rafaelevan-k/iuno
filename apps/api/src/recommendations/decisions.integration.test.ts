import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { PortfolioTransactionPageSchema, RecommendationDecisionListSchema, RecommendationDecisionSchema } from "@iuno/contracts";
import { decisionLogs, transactions } from "@iuno/db/schema";
import { createTestDatabase, seedRecommendation, seedUser, type TestDatabase } from "@iuno/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { jakartaDateOf } from "../jakarta-time.js";
import { browser, signedInAs } from "../testing/browser.js";

const LEDGER = "/v1/portfolio/transactions";
const dayFromNow = (days: number) => jakartaDateOf(new Date(Date.now() + days * 86_400_000));

describe("decisions about recommendations", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;
  let recommendationId: string;

  const appFor = (id: string) => createApp({ config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }), authenticate: signedInAs(id), createUserServices: createUserServices(database.forUser) });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
    recommendationId = (await seedRecommendation(database.db, userId, { action: "CONSIDER_BUY" })).id;
  });
  afterAll(() => database?.close());

  const decide = (body: object, { id = recommendationId, from = app, key = randomUUID() } = {}) => browser(from).post(`/v1/recommendations/${id}/decision`).set("Idempotency-Key", key).send(body);
  const decisions = async (id = recommendationId) => RecommendationDecisionListSchema.parse((await browser(app).get(`/v1/recommendations/${id}/decisions`).expect(200)).body).items;
  const deposit = { type: "cash_deposit", grossAmount: "150000", occurredAt: "2026-08-01T03:00:00.000Z" };
  const record = (fields: object = {}) => browser(app).post(LEDGER).set("Idempotency-Key", randomUUID()).send({ ...deposit, ...fields });

  it("keeps what was accepted, with the amount that is really used", async () => {
    const answer = await decide({ decision: "accept", actualAmount: "150000.50", emotion: "confident" }).expect(201);
    expect(RecommendationDecisionSchema.parse(answer.body)).toMatchObject({ decision: "accept", actualAmount: "150000.5", reason: null, emotion: "confident", reviewOn: null });
    // Buying is up to the user; nothing is written in the ledger for them.
    expect(await database.db.select().from(transactions)).toEqual([]);
  });

  it("adds each new decision and leaves the earlier ones as they were", async () => {
    await decide({ decision: "defer", reason: "Tunggu gajian", reviewOn: dayFromNow(1), emotion: "unsure" }).expect(201);
    const [deferred] = await decisions();
    await decide({ decision: "reject", reason: "Biayanya terlalu mahal" }).expect(201);
    await decide({ decision: "accept", actualAmount: "100000", reason: "Berubah pikiran" }).expect(201);
    expect((await decisions()).map(({ decision, reason }) => [decision, reason])).toEqual([["accept", "Berubah pikiran"], ["reject", "Biayanya terlalu mahal"], ["defer", "Tunggu gajian"]]);
    expect((await decisions())[2]).toEqual(deferred);
    expect(deferred).toMatchObject({ reviewOn: dayFromNow(1), emotion: "unsure", actualAmount: null });

    const mine = eq(decisionLogs.recommendationId, recommendationId);
    await expect(database.db.update(decisionLogs).set({ reason: "Ditulis ulang" }).where(mine)).rejects.toMatchObject({ cause: { code: "55000" } });
    await expect(database.db.delete(decisionLogs).where(mine)).rejects.toMatchObject({ cause: { code: "55000" } });
  });

  it("records a decision once although it is sent twice", async () => {
    const key = randomUUID();
    const [first, second] = [await decide({ decision: "reject", reason: "Terlalu berisiko" }, { key }).expect(201), await decide({ decision: "reject", reason: "Terlalu berisiko" }, { key }).expect(201)];
    expect(second.body).toEqual(first.body);
    expect(await decisions()).toHaveLength(1);
  });

  it.each([
    ["a purchase without the amount", { decision: "accept" }, "actualAmount"],
    ["a purchase of nothing", { decision: "accept", actualAmount: "0.00" }, "actualAmount"],
    ["a refusal without a reason", { decision: "reject" }, "reason"],
    ["a blank reason", { decision: "reject", reason: "     " }, "reason"],
    ["a delay without a reason", { decision: "defer", reviewOn: "2999-01-01" }, "reason"],
    ["a delay without a date", { decision: "defer", reason: "Tunggu gajian" }, "reviewOn"],
    ["a delay until today", { decision: "defer", reason: "Tunggu gajian", reviewOn: dayFromNow(0) }, "reviewOn"],
    ["an unknown emotion", { decision: "reject", reason: "Terlalu mahal", emotion: "greedy" }, "emotion"],
  ])("refuses %s", async (_name, body, field) => {
    const answer = await decide(body).expect(400);
    expect(answer.body.errors).toEqual([expect.objectContaining({ path: expect.arrayContaining([field]) })]);
    expect(await decisions()).toEqual([]);
  });

  it("needs no amount when there is nothing to buy", async () => {
    const { id } = await seedRecommendation(database.db, userId, { action: "ACCUMULATE_CASH" });
    await decide({ decision: "accept" }, { id }).expect(201);
    expect(await decisions(id)).toMatchObject([{ decision: "accept", actualAmount: null }]);
    expect(await decisions()).toEqual([]);
  });

  it("does not show or take decisions about somebody else's recommendation", async () => {
    const { id } = await seedRecommendation(database.db, (await seedUser(database.db)).id);
    await decide({ decision: "accept" }, { id }).expect(404);
    await browser(app).get(`/v1/recommendations/${id}/decisions`).expect(404);
  });

  it("links a transaction to what was accepted", async () => {
    for (const refused of [recommendationId, randomUUID()]) {
      expect(await record({ recommendationId: refused })).toMatchObject({ status: 400, body: { errors: [{ path: ["body", "recommendationId"] }] } });
    }
    await decide({ decision: "accept", actualAmount: "150000" }).expect(201);
    const { body: linked } = await record({ recommendationId }).expect(201);
    expect(linked).toMatchObject({ recommendationId });
    await record().expect(201);
    const page = PortfolioTransactionPageSchema.parse((await browser(app).get(LEDGER).query({ recommendationId }).expect(200)).body);
    expect(page.items.map(({ id }) => id)).toEqual([linked.id]);

    // The purchase happened, whatever the user thinks of it later.
    await decide({ decision: "reject", reason: "Ternyata terlalu mahal" }).expect(201);
    const corrected = await browser(app).put(`${LEDGER}/${linked.id}`).set("Idempotency-Key", randomUUID()).send({ ...deposit, grossAmount: "160000", recommendationId }).expect(200);
    expect(corrected.body).toMatchObject({ grossAmount: "160000", recommendationId });
    await record({ recommendationId }).expect(400);
  });

  it("does not link a transaction to somebody else's recommendation", async () => {
    const other = (await seedUser(database.db)).id;
    const { id } = await seedRecommendation(database.db, other);
    await decide({ decision: "accept" }, { id, from: appFor(other) }).expect(201);
    await record({ recommendationId: id }).expect(400);
  });
});
