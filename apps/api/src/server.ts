import {
  loadEnvironmentFileIfPresent,
  readApiConfig,
} from "@iuno/config";
import {
  createDatabaseClient,
  createPortfolioRepository,
  deleteExpiredIdempotencyRecords,
  IdempotencyRepository,
  pingDatabase,
} from "@iuno/db";

import { createApp } from "./app.js";
import { PortfolioService } from "./portfolio/service.js";

loadEnvironmentFileIfPresent(new URL("../../../.env", import.meta.url));

const config = readApiConfig();
const database = createDatabaseClient();
const repository = await createPortfolioRepository(database.db, {
  provider: config.ownerIdentityProvider,
  subject: config.ownerSubject,
});
const portfolioOperations = new PortfolioService(repository);
const server = createApp({
  config,
  portfolioOperations,
  idempotencyStore: new IdempotencyRepository(database.db, repository.ownerUserId),
  checkReadiness: () => pingDatabase(database.db),
}).listen(config.port);

// Stored responses contain financial data, so they must not outlive their use.
const HOUR_MS = 3_600_000;
const deleteExpiredRecords = () =>
  deleteExpiredIdempotencyRecords(database.db).catch(() => {
    console.error("Expired idempotency records were not deleted; retrying in an hour");
  });
void deleteExpiredRecords();
const cleanup = setInterval(deleteExpiredRecords, HOUR_MS);

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanup);
  server.close(async () => {
    await database.close();
    process.exitCode = 0;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
