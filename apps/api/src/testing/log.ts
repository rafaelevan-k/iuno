import { startTelemetry } from "@iuno/telemetry/node";

type LogLine = Readonly<{ level: string; msg: string; [field: string]: unknown }>;

let lines: string[] = [];

/** Used for every test: keeps the log of the API here instead of printing it. */
export const captureLog = () => startTelemetry({ destination: { write: (line) => void lines.push(line) } });
export const forgetLog = () => { lines = []; };

/** What was logged during this test. */
export const readLog = (): LogLine[] => lines.map((line) => JSON.parse(line) as LogLine);
/** The names of what went wrong. */
export const readProblems = (): string[] => readLog().filter(({ level }) => level !== "info").map(({ msg }) => msg);
