import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import type { AiErrorCode } from "@iuno/ai";
import type { DatabaseClient } from "@iuno/db";
import { createTestDatabaseServer } from "@iuno/db/testing/server";

import { createVapidPrivateKey } from "../../push/create-key.js";
import { WEB_ORIGIN } from "../browser.js";
import { createSlowConnection, type SlowConnection } from "./slow-connection.js";

/** Told to the API while it runs. */
export type Command = { modelFailsWith: AiErrorCode | null };

export type RunningApi = {
  /** Where it listens. */
  address: string;
  tell: (command: Command) => void;
  close: () => Promise<void>;
};

type ApiOptions = {
  /** Of the connections of the API and of its jobs. */
  databaseUrls: { api: string; worker: string };
  ownerEmail: string;
  /** Any that is free without it. */
  port?: number;
  /** Adds a source that can be asked for prices, and finds none that can be used. */
  withPriceSource?: boolean;
  environment?: NodeJS.ProcessEnv;
};

/** The API in a process of its own, with a model that needs no key. */
export async function startApi({ databaseUrls, ownerEmail, port = 0, withPriceSource = false, environment = {} }: ApiOptions): Promise<RunningApi> {
  const api = fork(fileURLToPath(new URL("api.ts", import.meta.url)), {
    execArgv: ["--import", import.meta.resolve("tsx")],
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "test", LOG_LEVEL: "error",
      DATABASE_API_URL: databaseUrls.api, DATABASE_WORKER_URL: databaseUrls.worker,
      CORS_ALLOWED_ORIGINS: WEB_ORIGIN, IUNO_OWNER_EMAIL: ownerEmail, BETTER_AUTH_SECRET: randomBytes(48).toString("base64url"), JOURNAL_ENCRYPTION_KEYS: `1:${randomBytes(32).toString("base64url")}`, VAPID_PRIVATE_KEY: createVapidPrivateKey(), VAPID_SUBJECT: "https://example.com",
      TEST_API_PORT: String(port), TEST_PRICE_SOURCE: String(withPriceSource),
      ...environment,
    },
  });
  const close = async () => {
    if (api.exitCode !== null || api.signalCode !== null) return;
    const gone = once(api, "exit");
    api.kill("SIGKILL");
    await gone;
  };
  try {
    const [message] = await Promise.race([
      once(api, "message") as Promise<[{ port: number }]>,
      once(api, "exit").then(([code]) => { throw new Error(`The API stopped with ${String(code)} before it listened`); }),
    ]);
    return { address: `http://127.0.0.1:${message.port}`, tell: (command) => { api.send(command); }, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export type Stack = Pick<RunningApi, "address"> & {
  /** Between the API and the database: `requests` for what people ask, `jobs` for what runs in the background. */
  connections: { requests: SlowConnection; jobs: SlowConnection };
  /** Straight to the database, as its owner and as the jobs. */
  owner: DatabaseClient;
  worker: DatabaseClient;
  close: () => Promise<void>;
};

/** A real PostgreSQL and the API, `roundTripMs` apart. It answers as many requests as it is asked. */
export async function startStack({ ownerEmail, roundTripMs = 0 }: { ownerEmail: string; roundTripMs?: number }): Promise<Stack> {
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
    const api = await startApi({
      databaseUrls: { api: connections.requests.addressFor(server.connectionStringOf("iuno_api")), worker: connections.jobs.addressFor(server.connectionStringOf("iuno_worker")) },
      ownerEmail,
      withPriceSource: true,
      environment: { RATE_LIMIT_READ_MAX: unlimited, RATE_LIMIT_MUTATION_MAX: unlimited, RATE_LIMIT_AI_MAX: unlimited, RATE_LIMIT_AUTH_MAX: unlimited },
    });
    closing.push(api.close);
    return { address: api.address, connections, owner: server.connect("iuno_owner"), worker: server.connect("iuno_worker"), close };
  } catch (error) {
    await close();
    throw error;
  }
}
