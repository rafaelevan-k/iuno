import { chmod, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import EmbeddedPostgres from "embedded-postgres";

import { createDatabaseClient } from "../client.js";
import { migrationsFolder, SUPABASE_PREREQUISITES } from "./database.js";

export type TestDatabaseServer = {
  connectionString: string;
  close: () => Promise<void>;
};

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => {
        if (address === null || typeof address === "string") {
          reject(new Error("No free port is available"));
        } else {
          resolve(address.port);
        }
      });
    });
  });
}

/**
 * Starts a real, temporary PostgreSQL 17 server with every migration applied.
 * It takes around ten seconds, so use it only for behavior that needs several
 * connections; `createTestDatabase` covers everything else.
 */
export async function createTestDatabaseServer(): Promise<TestDatabaseServer> {
  const directory = await mkdtemp(join(tmpdir(), "iuno-postgres-"));
  // PostgreSQL refuses to run as root, so in a container the library runs it as another user, who has to write here.
  if (process.getuid?.() === 0) await chmod(directory, 0o777);
  const port = await findFreePort();
  const server = new EmbeddedPostgres({
    databaseDir: join(directory, "data"),
    user: "postgres",
    password: "test",
    port,
    // `close` removes the files: the library does it only once, and on Windows
    // the server's child processes can still hold them for a moment.
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "fsync=off"],
    onLog: () => undefined,
    onError: () => undefined,
  });
  const connectionString = `postgresql://postgres:test@127.0.0.1:${port}/postgres`;
  const close = async () => {
    await server.stop();
    await rm(directory, { recursive: true, force: true, maxRetries: 10 });
  };

  try {
    await server.initialise();
    await server.start();
    const client = createDatabaseClient({ connectionString });
    try {
      await client.db.execute(sql.raw(SUPABASE_PREREQUISITES));
      await migrate(client.db, { migrationsFolder });
    } finally {
      await client.close();
    }
    return { connectionString, close };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}
