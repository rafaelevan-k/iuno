import { createDatabaseClient, JobRepository, type DatabaseClient } from "@iuno/db";
import { createTestDatabaseServer, type TestDatabaseServer } from "@iuno/db/testing/server";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { defineJob } from "./job.js";
import { Jobs } from "./jobs.js";

/** Several API processes, each with its own connection to one real PostgreSQL. */
describe("jobs in several processes", () => {
  let server: TestDatabaseServer;
  let clients: DatabaseClient[] = [];

  beforeAll(async () => {
    server = await createTestDatabaseServer();
    clients = [0, 1, 2].map(() => createDatabaseClient({ connectionString: server.connectionString }));
  }, 180_000);
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await server?.close();
  }, 30_000);

  it("runs every job once and accepts recurring work once", async () => {
    const work = vi.fn(async () => undefined);
    const processes = clients.map(({ db }) => new Jobs({
      repository: new JobRepository(db),
      definitions: [defineJob({ type: "count", payload: z.strictObject({}), run: work })],
      recurring: [{ type: "count", periodOf: () => "today" }],
      createDispatcher: () => ({ dispatch: async () => undefined }),
    }));
    for (let round = 1; round <= 15; round += 1) {
      const { id } = await processes[0]!.enqueue({ type: "count" });
      const outcomes = await Promise.all(processes.map((jobs) => jobs.run(id)));
      expect(outcomes.sort()).toEqual(["skipped", "skipped", "succeeded"]);
      expect(work).toHaveBeenCalledTimes(round);
    }
    const added = await Promise.all(processes.map((jobs) => jobs.enqueue({ type: "count", dedupeKey: "same" })));
    expect(added.filter(({ created }) => created)).toHaveLength(1);
    expect(new Set(added.map(({ id }) => id)).size).toBe(1);
  });

  it("does not print what the database mentions on the way", async () => {
    const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await clients[0]!.db.execute(sql`do $$ begin raise notice 'income 17654321'; end $$`);
    expect(printed).not.toHaveBeenCalled();
    printed.mockRestore();
  });
});
