import {
  loadEnvironmentFileIfPresent,
  readApiConfig,
} from "@iuno/config";
import {
  createDatabaseClient,
  createPortfolioRepository,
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
  checkReadiness: () => pingDatabase(database.db),
}).listen(config.port);

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(async () => {
    await database.close();
    process.exitCode = 0;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
