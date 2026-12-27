import { randomBytes } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { JournalKey } from "@iuno/config";
import { createBackup, createLogins, restoreBackup, type BackupReport } from "@iuno/db";
import { createTestDatabaseServer } from "@iuno/db/testing/server";

import { fillAccount, OWNER, type AccountSize } from "../performance/account.js";
import { createClient, type Call } from "../performance/client.js";
import { startApi } from "../stack/stack.js";
import { inspect, type Inspection } from "./inspect.js";

const unlimited = "100000";
const LIMITS = { RATE_LIMIT_READ_MAX: unlimited, RATE_LIMIT_MUTATION_MAX: unlimited, RATE_LIMIT_AI_MAX: unlimited, RATE_LIMIT_AUTH_MAX: unlimited };

/** What the pages of an account show, as the API tells it. */
async function askEverything(call: Call) {
  const { items } = await call("GET", "/v1/recommendations", { query: { limit: "25" } });
  const answers: Record<string, unknown> = { "/v1/recommendations": items };
  for (const { id } of items) answers[`/v1/recommendations/${id}`] = await call("GET", "/v1/recommendations/:recommendationId", { params: { recommendationId: id } });
  for (const route of ["/v1/portfolio/summary", "/v1/portfolio/contributions", "/v1/portfolio/transactions", "/v1/journal", "/v1/goals", "/v1/watchlist", "/v1/assistant/threads", "/v1/profile/financial-baselines", "/v1/consents", "/v1/settings"]) answers[route] = await call("GET", route);
  answers["/v1/portfolio/performance"] = await call("GET", "/v1/portfolio/performance", { query: { period: "all" } });
  return answers;
}

type Rehearsal = {
  backup: BackupReport;
  bytes: number;
  milliseconds: { backup: number; restore: number; start: number };
  before: { users: Record<string, Inspection>; answers: Record<string, unknown> };
  after: { users: Record<string, Inspection>; answers: Record<string, unknown> };
};

/**
 * Fills an account, backs it up, loses the database, and goes on from the
 * backup with another one, the way docs/backup.md says. Needs nothing from outside.
 */
export async function rehearse(size: AccountSize, tell: (step: string) => void = () => undefined): Promise<Rehearsal> {
  const closing: (() => Promise<unknown>)[] = [];
  const timed = async <Result>(work: () => Promise<Result>) => {
    const startedAt = performance.now();
    return [await work(), performance.now() - startedAt] as const;
  };
  try {
    const folder = await mkdtemp(join(tmpdir(), "iuno-rehearsal-"));
    closing.push(() => rm(folder, { recursive: true, force: true }));
    // Not in the database, so they have to be kept somewhere else.
    const secrets = { BETTER_AUTH_SECRET: randomBytes(48).toString("base64url"), JOURNAL_ENCRYPTION_KEYS: `1:${randomBytes(32).toString("base64url")}` };
    const journalKeys: JournalKey[] = [{ version: 1, key: secrets.JOURNAL_ENCRYPTION_KEYS.slice(2) }];
    const [key, file] = [randomBytes(32), join(folder, "iuno.backup")];
    const start = (databaseUrls: { api: string; worker: string }) => startApi({ databaseUrls, ownerEmail: OWNER.email, environment: { ...LIMITS, ...secrets } });

    tell("Filling in an account…");
    const lost = await createTestDatabaseServer();
    closing.push(lost.close);
    const first = await start({ api: lost.connectionStringOf("iuno_api"), worker: lost.connectionStringOf("iuno_worker") });
    closing.push(first.close);
    const { call } = createClient(first.address);
    await fillAccount(call, { owner: lost.connect("iuno_owner"), worker: lost.connect("iuno_worker") }, size);
    const before = { answers: await askEverything(call), users: await inspect(lost.connect("iuno_owner").db, journalKeys) };
    tell("Backing it up…");
    const [backup, backupTook] = await timed(() => createBackup({ connectionString: lost.connectionStringOf("iuno_owner"), key, file }));
    await first.close();
    await lost.close();

    tell("Restoring it into an empty database…");
    const found = await createTestDatabaseServer({ empty: true });
    closing.push(found.close);
    const connectionString = found.connectionStringOf("iuno_owner");
    const [, restoreTook] = await timed(() => restoreBackup({ connectionString, key, file }));
    const owner = found.connect("iuno_owner").db;
    const users = await inspect(owner, journalKeys);
    const [second, startTook] = await timed(async () => start(await createLogins(owner, connectionString)));
    closing.push(second.close);
    const again = createClient(second.address);
    await again.call("POST", "/api/auth/sign-in/email", { body: { email: OWNER.email, password: OWNER.password } });
    const after = { answers: await askEverything(again.call), users };
    return { backup, bytes: (await stat(file)).size, milliseconds: { backup: backupTook, restore: restoreTook, start: startTook }, before, after };
  } finally {
    for (const end of closing.reverse()) await end();
  }
}

/** Restores a backup that somebody made into a database that is thrown away afterwards. */
export async function tryBackup(file: string, key: Buffer, journalKeys: readonly JournalKey[] | undefined): Promise<{ backup: BackupReport; milliseconds: number; users: Record<string, Inspection> }> {
  const database = await createTestDatabaseServer({ empty: true });
  try {
    const startedAt = performance.now();
    const backup = await restoreBackup({ connectionString: database.connectionStringOf("iuno_owner"), key, file });
    const milliseconds = performance.now() - startedAt;
    return { backup, milliseconds, users: await inspect(database.connect("iuno_owner").db, journalKeys) };
  } finally {
    await database.close();
  }
}
