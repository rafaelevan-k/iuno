import { startApi, type RunningApi } from "@iuno/api/testing/stack";
import type { DatabaseClient } from "@iuno/db";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { expect, test as base } from "@playwright/test";

import { API_PORT } from "./addresses.js";

export { expect };

/** The only one who may have an account. */
export const OWNER = { name: "Rani", email: "owner@example.com", password: "kata sandi untuk pengujian" };

type Iuno = Pick<RunningApi, "tell"> & {
  /** Straight to the database, for what nobody can do in a browser. */
  database: DatabaseClient;
};

/** Every test starts with an API and a database in which nobody has an account. */
export const test = base.extend<{ iuno: Iuno }, { databaseServer: TestDatabaseServer }>({
  databaseServer: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const server = await createTestDatabaseServer();
      await use(server);
      await server.close();
    },
    { scope: "worker", timeout: 60_000 },
  ],
  /** Something that breaks behind a page that still looks right is a failure as well. */
  context: async ({ context }, use) => {
    const broken: string[] = [];
    context.on("weberror", (error) => { broken.push(`${error.page()?.url()}: ${String(error.error())}`); });
    context.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) broken.push(`${message.page()?.url()}: ${message.text()}`); });
    await use(context);
    expect(broken).toEqual([]);
  },
  iuno: [
    async ({ databaseServer }, use) => {
      const database = await databaseServer.copy();
      const api = await startApi({
        databaseUrls: { api: database.connectionStringOf("iuno_api"), worker: database.connectionStringOf("iuno_worker") }, ownerEmail: OWNER.email, port: API_PORT,
        // A test opens more pages in a minute than anybody does in a quarter of an hour.
        environment: { RATE_LIMIT_READ_MAX: "100000", RATE_LIMIT_MUTATION_MAX: "100000" },
      });
      await use({ tell: api.tell, database: database.connect("iuno_owner") });
      await api.close();
      await database.close();
    },
    { auto: true },
  ],
});
