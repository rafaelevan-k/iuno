import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import type { DatabaseClient } from "@iuno/db";
import { createTestDatabaseServer } from "@iuno/db/testing/server";

import { createVapidPrivateKey } from "../../push/create-key.js";
import { WEB_ORIGIN } from "../browser.js";
import { OWNER } from "./account.js";
import { createSlowConnection, type SlowConnection } from "./slow-connection.js";

export type Stack = {
  /** Where the API listens. */
  address: string;
  /** Between the API and the database: `requests` for what people ask, `jobs` for what runs in the background. */
  connections: { requests: SlowConnection; jobs: SlowConnection };
  /** Straight to the database, as its owner and as the jobs. */
  owner: DatabaseClient;
  worker: DatabaseClient;
  close: () => Promise<void>;
};

/** A real PostgreSQL and the API in a process of its own, `roundTripMs` apart. */
export async function startStack({ roundTripMs = 0 }: { roundTripMs?: number } = {}): Promise<Stack> {
  const server = await createTestDatabaseServer();
  const closing: (() => Promise<unknown>)[] = [server.close];
  const close = async () => {
    for (const end of closing.splice(0).reverse()) await end();
  };
  try {
    const { hostname, port } = new URL(server.connectionStringOf("iuno_api"));
    const connect = async () => {
      const connection = await createSlowConnection({ host: hostname, port: Number(port) }, roundTripMs);
      closing.push(connection.close);
      return connection;
    };
    const connections = { requests: await connect(), jobs: await connect() };
    const unlimited = "100000";
    const api = fork(fileURLToPath(new URL("api.ts", import.meta.url)), {
      execArgv: ["--import", import.meta.resolve("tsx")],
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "test", LOG_LEVEL: "error",
        DATABASE_API_URL: connections.requests.addressFor(server.connectionStringOf("iuno_api")), DATABASE_WORKER_URL: connections.jobs.addressFor(server.connectionStringOf("iuno_worker")),
        CORS_ALLOWED_ORIGINS: WEB_ORIGIN, IUNO_OWNER_EMAIL: OWNER.email, BETTER_AUTH_SECRET: randomBytes(48).toString("base64url"), JOURNAL_ENCRYPTION_KEYS: `1:${randomBytes(32).toString("base64url")}`, VAPID_PRIVATE_KEY: createVapidPrivateKey(), VAPID_SUBJECT: "https://example.com",
        RATE_LIMIT_READ_MAX: unlimited, RATE_LIMIT_MUTATION_MAX: unlimited, RATE_LIMIT_AI_MAX: unlimited, RATE_LIMIT_AUTH_MAX: unlimited,
      },
    });
    closing.push(async () => {
      if (api.exitCode !== null) return;
      const gone = once(api, "exit");
      api.kill("SIGKILL");
      await gone;
    });
    const [message] = await Promise.race([
      once(api, "message") as Promise<[{ port: number }]>,
      once(api, "exit").then(([code]) => { throw new Error(`The API stopped with ${String(code)} before it listened`); }),
    ]);
    return { address: `http://127.0.0.1:${message.port}`, connections, owner: server.connect("iuno_owner"), worker: server.connect("iuno_worker"), close };
  } catch (error) {
    await close();
    throw error;
  }
}
