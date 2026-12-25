import { randomUUID } from "node:crypto";

import { readApiConfig } from "@iuno/config";
import type { ConsentList, FinancialBaseline, RiskQuestionnaire } from "@iuno/contracts";
import { createDatabaseClient, type DatabaseClient } from "@iuno/db";
import { seedUser } from "@iuno/db/testing";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { CONSENT_DOCUMENT_VERSIONS, DEFAULT_SETTINGS } from "@iuno/domain/profile";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createUserServices } from "../http/user-services.js";
import { browser, signedInAs } from "../testing/browser.js";

const PATH = "/v1/profile/financial-baselines";
const ROUNDS = 15;

/** Two API processes, each with its own connection to one real PostgreSQL. */
describe("profile versions under concurrent writes", () => {
  let server: TestDatabaseServer;
  let clients: DatabaseClient[] = [];
  let apps: ReturnType<typeof createApp>[] = [];

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    clients = [0, 1].map(() => createDatabaseClient({ connectionString: server.connectionString }));
  }, 180_000);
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

  it("accepts one of two risk assessments with the same base", async () => {
    const path = "/v1/risk-assessments";
    const { version, questions } = (await browser(apps[0]!).get(`${path}/questionnaire`)).body as RiskQuestionnaire;
    const body = {
      questionnaireVersion: version,
      answers: Object.fromEntries(questions.map(({ id, options }) => [id, options[0]!.id])),
    };
    const assessTwice = (headers: Record<string, string>) => Promise.all(apps.map((app) =>
      browser(app).post(path).set("Idempotency-Key", randomUUID()).set(headers).send(body)));

    expect(statuses(await assessTwice({}))).toEqual([201, 201]);
    for (let round = 0; round < ROUNDS; round += 1) {
      expect(statuses(await assessTwice({ "If-Match": `"${2 + round}"` }))).toEqual([201, 412]);
    }
  }, 30_000);

  it("never leaves an AI consent behind when the privacy notice is withdrawn", async () => {
    const send = (app: (typeof apps)[number], body: object) =>
      browser(app).post("/v1/consents").set("Idempotency-Key", randomUUID()).send(body);
    for (let round = 0; round < ROUNDS; round += 1) {
      const privacy = { type: "privacy_notice", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.privacy_notice };
      expect(statuses(await Promise.all(apps.map((app) => send(app, privacy))))).toEqual([200, 200]);
      const [grant, withdrawal] = await Promise.all([
        send(apps[0]!, { type: "ai_processing", provider: "alpha", granted: true, documentVersion: CONSENT_DOCUMENT_VERSIONS.ai_processing }),
        send(apps[1]!, { type: "privacy_notice", granted: false }),
      ]);
      // Either it was granted first and then ended, or it came too late.
      expect([200, 400]).toContain(grant!.status);
      expect(withdrawal!.status).toBe(200);
      const { items } = (await browser(apps[0]!).get("/v1/consents").expect(200)).body as ConsentList;
      expect(items.filter(({ status }) => status === "granted")).toEqual([]);
    }
  }, 30_000);

  it("accepts one of two changes to the same settings", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      expect(statuses(await Promise.all(apps.map((app) =>
        browser(app).put("/v1/settings").set("Idempotency-Key", randomUUID()).set("If-Match", `"${round}"`).send(DEFAULT_SETTINGS))))).toEqual([200, 412]);
    }
  }, 30_000);
});
