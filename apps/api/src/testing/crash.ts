import { reportCrashes, startTelemetry } from "@iuno/telemetry/node";

// Ends the way a mistake in the server would: with an error that nobody catches.
const [dsn, message, kind] = process.argv.slice(2);
await startTelemetry({ sentry: { dsn: dsn!, environment: "test" } });
reportCrashes();
if (kind === "promise") void Promise.reject(new Error(message));
else setTimeout(() => { throw new Error(message); }, 0);
setTimeout(() => undefined, 60_000);
