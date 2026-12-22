import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import type { FinancialBaseline } from "@iuno/contracts";
import { createDatabaseClient, type DatabaseClient } from "@iuno/db";
import { seedUser } from "@iuno/db/testing";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const PATH = "/v1/profile/financial-baselines";
const ROUNDS = 15;

/** Two API processes, each with its own connection to one real PostgreSQL. */
describe("financial baselines under concurrent writes", () => {
  let server: TestDatabaseServer;
  let clients: DatabaseClient[] = [];
  let apps: ReturnType<typeof createApp>[] = [];

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    clients = [0, 1].map(() => createDatabaseClient({ connectionString: server.connectionString }));
  }, 60_000);
  beforeEach(async () => {
    const user = await seedUser(clients[0]!.db);
    apps = clients.map(({ db }) => createApp({
      config: readApiConfig({ NODE_ENV: "test", REQUEST_LOGGING: "false", RATE_LIMIT_MUTATION_MAX: "10000" }),
      authenticate: signedInAs(user.id),
      createUserServices: createUserServices(db),
    }));
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await server?.close();
  }, 30_000);

  const writeTwice = (body: object, headers: Record<string, string> = {}) =>
    Promise.all(apps.map((app) => browser(app).post(PATH).set("Idempotency-Key", randomUUID()).set(headers).send({
      monthlyIncome: "2200000", monthlyExpenses: "1500000", totalDebt: "0",
      emergencyFundCurrent: "0", investableBudget: "200000", ...body,
    })));
  const statuses = (responses: { status: number }[]) => responses.map(({ status }) => status).sort();
  const history = async () =>
    (await browser(apps[0]!).get(`${PATH}?limit=100`).expect(200)).body.items as FinancialBaseline[];

  it("puts both versions in one unbroken chain", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      expect(statuses(await writeTwice({}))).toEqual([201, 201]);
    }
    const versions = (await history()).reverse();
    expect(versions.map(({ version }) => version)).toEqual(Array.from({ length: ROUNDS * 2 }, (_, index) => index + 1));
    versions.forEach((version, index) => {
      expect(version.effectiveTo).toBe(versions[index + 1]?.effectiveFrom ?? null);
      if (version.effectiveTo !== null) expect(version.effectiveTo > version.effectiveFrom).toBe(true);
    });
  }, 30_000);

  it("accepts one of two versions with the same start or the same base", async () => {
    for (let round = 1; round <= ROUNDS; round += 1) {
      const effectiveFrom = new Date(Date.UTC(2026, 7, round)).toISOString();
      expect(statuses(await writeTwice({ effectiveFrom }))).toEqual([201, 400]);
    }
    for (let round = 0; round < ROUNDS; round += 1) {
      expect(statuses(await writeTwice({}, { "If-Match": `"${ROUNDS + round}"` }))).toEqual([201, 412]);
    }
    expect(await history()).toHaveLength(ROUNDS * 2);
  }, 30_000);
});
