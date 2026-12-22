import {
  loadEnvironmentFileIfPresent,
  readApiConfig,
} from "@iuno/config";
import {
  createDatabaseClient,
  deleteExpiredIdempotencyRecords,
  deleteExpiredImportPreviews,
  pingDatabase,
} from "@iuno/db";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { createAuthenticator } from "./auth/authenticate.js";
import { createSignInOptions } from "./auth/sign-in-options.js";
import { createRedisRateLimitStore } from "./http/redis-rate-limit-store.js";
import { createUserServices } from "./http/user-services.js";

loadEnvironmentFileIfPresent(new URL("../../../.env", import.meta.url));

const config = readApiConfig();
const database = createDatabaseClient();
const authConfig = config.auth;
if (authConfig === undefined) {
  console.warn("Sign-in is disabled, so no data can be opened: set IUNO_OWNER_EMAIL and BETTER_AUTH_SECRET in .env");
}
const auth =
  authConfig && createAuth({ config: { ...config, auth: authConfig }, db: database.db });
const rateLimitStore =
  config.redisUrl === undefined ? undefined : await createRedisRateLimitStore(config.redisUrl);

const server = createApp({
  config,
  ...(auth && {
    auth,
    authenticate: createAuthenticator({ auth, db: database.db, ownerEmail: authConfig.ownerEmail }),
    getSignInOptions: createSignInOptions(authConfig, database.db),
  }),
  createUserServices: createUserServices(database.db, { priceMaxAgeDays: config.priceMaxAgeDays }),
  checkReadiness: () => pingDatabase(database.db),
  ...(rateLimitStore && { createRateLimitStore: rateLimitStore.createStore }),
}).listen(config.port);

// These contain financial data, so they must not outlive their use.
const HOUR_MS = 3_600_000;
const deleteExpiredRecords = () =>
  Promise.all([
    deleteExpiredIdempotencyRecords(database.db),
    deleteExpiredImportPreviews(database.db),
  ]).catch(() => {
    console.error("Expired stored responses or import previews were not deleted; retrying in an hour");
  });
void deleteExpiredRecords();
const cleanup = setInterval(deleteExpiredRecords, HOUR_MS);

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanup);
  server.close(async () => {
    rateLimitStore?.close();
    await database.close();
    process.exitCode = 0;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
