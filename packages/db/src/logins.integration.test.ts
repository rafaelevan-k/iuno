import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseClient } from "./client.js";
import { addressFor, createLogins, scramVerifier } from "./logins.js";
import { createTestDatabaseServer, type TestDatabaseServer } from "./testing/server.js";

describe("the logins of the API and the jobs", () => {
  let server: TestDatabaseServer;

  beforeAll(async () => {
    server = await createTestDatabaseServer();
  }, 60_000);
  afterAll(() => server?.close());

  const create = () => createLogins(server.connect("iuno_owner").db, server.connectionStringOf("iuno_owner"));
  const whoIs = async (connectionString: string) => {
    const client = createDatabaseClient({ connectionString });
    try {
      const [row] = await client.db.execute<{ name: string }>(sql`select current_user as name`);
      return row?.name;
    } finally {
      await client.close();
    }
  };

  it("work with a password that the database never saw, and replace the ones before", async () => {
    const first = await create();
    expect([await whoIs(first.api), await whoIs(first.worker)]).toEqual(["iuno_api", "iuno_worker"]);
    const second = await create();
    expect(new Set([first.api, first.worker, second.api, second.worker]).size).toBe(4);
    expect(await whoIs(second.api)).toBe("iuno_api");
    await expect(whoIs(first.api)).rejects.toMatchObject({ cause: { code: "28P01" } });
  });

  it("cannot become each other or the owner", async () => {
    const { api, worker } = await create();
    for (const connectionString of [api, worker]) {
      const client = createDatabaseClient({ connectionString });
      for (const role of ["iuno_owner", "iuno_purger", "service_role", connectionString === api ? "iuno_worker" : "iuno_api"]) {
        await expect(client.db.execute(sql.raw(`set role ${role}`)), role).rejects.toMatchObject({ cause: { code: "42501" } });
      }
      await client.close();
    }
  });

  it("are taken away again when one of them has more rights than it should", async () => {
    const { db } = server.connect("iuno_owner");
    await db.execute(sql`grant select on job_attempts to iuno_api`);
    try {
      await expect(create()).rejects.toThrow("iuno_api may do more than it should (nothing)");
    } finally {
      await db.execute(sql`revoke select on job_attempts from iuno_api`);
    }
    const left = await db.execute(sql`select rolname from pg_roles where rolname in ('iuno_api', 'iuno_worker') and rolcanlogin`) as unknown as object[];
    expect([...left]).toEqual([]);
  });

  it("have the address of the project, also behind the pooler", () => {
    expect(addressFor("postgresql://postgres.abc:old%40@pooler.example.com:6543/postgres?sslmode=require", "iuno_api", "new")).toBe("postgresql://iuno_api.abc:new@pooler.example.com:6543/postgres?sslmode=require");
    expect(addressFor("postgresql://postgres:old@db.example.com:5432/postgres", "iuno_worker", "new")).toBe("postgresql://iuno_worker:new@db.example.com:5432/postgres");
  });

  it("have a verifier as PostgreSQL makes it", () => {
    // The password, the salt, and the two keys of the example in RFC 7677.
    const [method, salt, keys] = scramVerifier("pencil", Buffer.from("W22ZaJ0SNY7soEsUEjb6gQ==", "base64")).split("$");
    expect([method, salt]).toEqual(["SCRAM-SHA-256", "4096:W22ZaJ0SNY7soEsUEjb6gQ=="]);
    expect(keys).toBe("WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU=");
  });
});
