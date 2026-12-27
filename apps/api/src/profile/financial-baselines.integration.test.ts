import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import { FinancialBaselinePageSchema, FinancialBaselineSchema, PROBLEM_CODES, type FinancialBaseline } from "@iuno/contracts";
import { FinancialProfileRepository } from "@iuno/db";
import { createTestDatabase, seedUser, type TestDatabase } from "@iuno/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { encodeCursor } from "../http/cursor.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";
import { FinancialBaselineService } from "./financial-baselines.js";

const PATH = "/v1/profile/financial-baselines";
const AMOUNTS = {
  monthlyIncome: "2200000.50",
  monthlyExpenses: "1500000",
  totalDebt: "0",
  emergencyFundCurrent: "1000000",
  investableBudget: "200000",
};
const august = (day: number) => new Date(Date.UTC(2026, 7, day));

describe("financial baselines API", () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let userId: string;

  const appFor = (id: string) => createApp({
    config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false" }),
    authenticate: signedInAs(id),
    createUserServices: createUserServices(database.forUser),
  });
  beforeAll(async () => {
    database = await createTestDatabase();
  }, 30_000);
  beforeEach(async () => {
    await database.reset();
    userId = (await seedUser(database.db)).id;
    app = appFor(userId);
  });
  afterAll(async () => {
    await database?.close();
  });

  const post = (body: object = {}, headers: Record<string, string> = {}) =>
    browser(app).post(PATH).set("Idempotency-Key", randomUUID()).set(headers).send({ ...AMOUNTS, ...body });
  const record = async (body: object = {}): Promise<FinancialBaseline> =>
    FinancialBaselineSchema.parse((await post(body).expect(201)).body);
  const history = async (query = "") =>
    FinancialBaselinePageSchema.parse((await browser(app).get(PATH + query).expect(200)).body);
  const threeVersions = async () => [
    await record({ effectiveFrom: august(1).toISOString(), monthlyIncome: "1000000" }),
    await record({ effectiveFrom: august(10).toISOString(), monthlyIncome: "2000000" }),
    await record({ effectiveFrom: august(20).toISOString(), monthlyIncome: "3000000" }),
  ] as const;

  it("has nothing until the first version", async () => {
    const response = await browser(app).get(`${PATH}/current`).expect(404);
    expect(response.body).toMatchObject({ code: PROBLEM_CODES.resourceNotFound, detail: "Kondisi keuangan belum diisi." });
    expect(await history()).toEqual({ items: [], pageInfo: { nextCursor: null, hasNextPage: false } });
  });

  it("records a version that takes effect now", async () => {
    const before = Date.now();
    const response = await post().expect(201);
    const baseline = FinancialBaselineSchema.parse(response.body);

    expect(baseline).toMatchObject({
      version: 1,
      currency: "IDR",
      monthlyIncome: "2200000.5",
      liquidityNeed: "0",
      effectiveTo: null,
      warnings: [],
    });
    expect(Math.abs(Date.parse(baseline.effectiveFrom) - before)).toBeLessThan(10_000);
    expect(response.headers.etag).toBe('"1"');
    const current = await browser(app).get(`${PATH}/current`).expect(200);
    expect(current.body).toEqual(baseline);
    expect(current.headers.etag).toBe('"1"');
  });

  it("chains three versions and keeps the old ones as they were", async () => {
    const [first, second, third] = await threeVersions();

    expect((await history()).items).toEqual([
      third,
      { ...second, effectiveTo: third.effectiveFrom },
      { ...first, effectiveTo: second.effectiveFrom },
    ]);
    expect(third).toMatchObject({ version: 3, effectiveTo: null });
    expect((await browser(app).get(`${PATH}/current`)).body).toEqual(third);
  });

  it("finds the version in effect at a point in time", async () => {
    await threeVersions();
    const service = new FinancialBaselineService(new FinancialProfileRepository(database.db, userId));
    const versionAt = async (at: Date, knownAt?: Date) => (await service.findEffective(at, knownAt))?.version;

    expect(await versionAt(new Date(august(1).getTime() - 1))).toBeUndefined();
    expect(await versionAt(august(1))).toBe(1);
    expect(await versionAt(new Date(august(10).getTime() - 1))).toBe(1);
    expect(await versionAt(august(10))).toBe(2);
    expect(await versionAt(new Date())).toBe(3);
    // All three were recorded just now, long after August.
    expect(await versionAt(august(25), august(25))).toBeUndefined();
    expect(await versionAt(august(25), new Date(Date.now() + 60_000))).toBe(3);
  });

  it("refuses a start that overlaps an earlier version or lies in the future", async () => {
    await record({ effectiveFrom: august(10).toISOString() });
    const future = new Date(Date.now() + 3_600_000).toISOString();
    for (const [effectiveFrom, message] of [
      [august(10).toISOString(), /setelah/],
      ["2026-08-10T07:00:00+07:00", /setelah/],
      [august(9).toISOString(), /setelah/],
      [future, /masa depan/],
    ] as const) {
      const { body } = await post({ effectiveFrom }).expect(400);
      expect(body.errors).toEqual([{ path: ["body", "effectiveFrom"], code: "custom", message: expect.stringMatching(message) }]);
    }
    expect((await history()).items).toMatchObject([{ version: 1, effectiveTo: null }]);
  });

  it("marks a target that it calculated itself", async () => {
    expect(await record({ monthlyExpenses: "1500000.25" }))
      .toMatchObject({ emergencyFundTarget: "4500000.75", emergencyFundTargetIsDefault: true });
    // The same amount, but chosen.
    expect(await record({ emergencyFundTarget: "4500000.00" }))
      .toMatchObject({ emergencyFundTarget: "4500000", emergencyFundTargetIsDefault: false });
    expect(await record({ emergencyFundTarget: "0" }))
      .toMatchObject({ emergencyFundTarget: "0", emergencyFundTargetIsDefault: false });
  });

  it("warns about a budget above the surplus, also later, without refusing it", async () => {
    const baseline = await record({ investableBudget: "700000.51" });
    expect(baseline.warnings).toMatchObject([{ code: "BUDGET_EXCEEDS_SURPLUS", field: "investableBudget" }]);
    expect((await browser(app).get(`${PATH}/current`)).body.warnings).toEqual(baseline.warnings);
    expect((await record({ investableBudget: "700000.50" })).warnings).toEqual([]);
  });

  it.each([
    ["monthlyIncome", { monthlyIncome: "-1" }],
    ["monthlyIncome", { monthlyIncome: 2200000 }],
    ["totalDebt", { totalDebt: undefined }],
    ["currency", { currency: "USD" }],
    ["effectiveFrom", { effectiveFrom: "2026-08-10" }],
    ["monthlyExpenses", { monthlyExpenses: "9".repeat(18) }],
  ])("points at %s when it is invalid", async (field, change) => {
    const { body } = await post(change).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.validationError);
    expect(body.errors).toMatchObject([{ path: ["body", field] }]);
  });

  it("returns the first response again for the same key", async () => {
    const key = { "Idempotency-Key": randomUUID() };
    const first = await post({}, key).expect(201);
    const again = await post({}, key).expect(201);
    expect(again.body).toEqual(first.body);
    expect(again.headers["idempotency-replayed"]).toBe("true");
    expect((await history()).items).toHaveLength(1);
  });

  it("refuses a change that was based on an older version", async () => {
    await post({}, { "If-Match": '"1"' }).expect(412);
    await post().expect(201);
    await post({}, { "If-Match": '"1"' }).expect(201);
    const { body } = await post({}, { "If-Match": '"1"' }).expect(412);
    expect(body.code).toBe(PROBLEM_CODES.preconditionFailed);
    expect((await history()).items).toHaveLength(2);
  });

  it("pages through the history", async () => {
    for (let index = 0; index < 5; index += 1) await record();
    const versions: number[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    do {
      const page = await history(`?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`);
      sizes.push(page.items.length);
      versions.push(...page.items.map(({ version }) => version));
      cursor = page.pageInfo.nextCursor;
      expect(page.pageInfo.hasNextPage).toBe(cursor !== null);
    } while (cursor !== null);
    expect(versions).toEqual([5, 4, 3, 2, 1]);
    expect(sizes).toEqual([2, 2, 1]);
    // Exactly full: there is no further page.
    expect((await history("?limit=5")).pageInfo).toEqual({ nextCursor: null, hasNextPage: false });
  });

  it.each([["x"], [encodeCursor(["0"])], [encodeCursor(["1.5"])], [encodeCursor(["2", "3"])]])("refuses the cursor %s", async (cursor) => {
    const { body } = await browser(app).get(`${PATH}?cursor=${cursor}`).expect(400);
    expect(body.code).toBe(PROBLEM_CODES.invalidCursor);
  });

  it("keeps users apart", async () => {
    await record();
    app = appFor((await seedUser(database.db)).id);
    await browser(app).get(`${PATH}/current`).expect(404);
    expect((await history()).items).toEqual([]);
    expect(await record()).toMatchObject({ version: 1 });
  });

  it("leaves a trace of who recorded what", async () => {
    await record();
    const response = await post().expect(201);
    const events = await database.db.execute(sql`
      select action, actor_type, actor_id from audit_events
      where entity_type = 'financial_profiles' and trace_id = ${response.headers["x-request-id"]} order by action`) as unknown as { rows: object[] };
    expect(events.rows).toEqual(["insert", "update"].map((action) => ({ action, actor_type: "user", actor_id: userId })));
  });
});
