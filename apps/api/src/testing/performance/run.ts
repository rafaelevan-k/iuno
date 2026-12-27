import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { BUSY, fillAccount, OWNER } from "./account.js";
import { createClient, type Timing } from "./client.js";
import { measure, type Measured } from "./measure.js";
import { startStack } from "../stack/stack.js";

/** What section 18 of the PRD asks of everything that does not wait for a model. */
const LIMIT_MS = 800;

const { values } = parseArgs({ options: {
  rounds: { type: "string", default: "40" },
  "round-trip": { type: "string", default: "2" },
  only: { type: "string" },
  save: { type: "string" },
  compare: { type: "string" },
} });
const [rounds, roundTripMs] = [Number(values.rounds), Number(values["round-trip"])];
if (!Number.isInteger(rounds) || rounds < 1 || !(roundTripMs >= 0)) throw new Error("Usage: pnpm perf:api [--rounds 40] [--round-trip 2] [--only name] [--save file.json] [--compare file.json]");

const tell = (text: string) => process.stderr.write(`${text}\n`);
tell("Starting a temporary PostgreSQL and the API…");
const stack = await startStack({ ownerEmail: OWNER.email });
try {
  const timings: Timing[] = [];
  const { call } = createClient(stack.address, { countRoundTrips: stack.connections.requests.countRoundTrips, onAnswer: (timing) => timings.push(timing) });
  tell("Filling in five years of use…");
  const account = await fillAccount(call, stack, BUSY);
  timings.length = 0;
  for (const connection of Object.values(stack.connections)) connection.setRoundTrip(roundTripMs);
  let current = "";
  const measured = await measure({ call, timings, stack, account, rounds, only: values.only, onRound: (_round, name) => {
    if (name !== current) tell(`Measuring ${name}…`);
    current = name;
  } });
  if (values.save !== undefined) writeFileSync(values.save, JSON.stringify(measured, null, 1));
  const earlier = new Map((values.compare === undefined ? [] : JSON.parse(readFileSync(values.compare, "utf8")) as Measured[]).map((row) => [row.route, row]));
  const time = (milliseconds: number | undefined) => milliseconds === undefined ? "–" : String(Math.round(milliseconds));
  const columns = earlier.size > 0 ? ["Route", "p95 before (ms)", "p95 (ms)", "Median (ms)", "Round trips before", "Round trips"] : ["Route", "p95 (ms)", "Median (ms)", "Slowest (ms)", "Round trips"];
  const print = (line: string) => process.stdout.write(`${line}\n`);
  print(`| ${columns.join(" | ")} |\n|---|${"---:|".repeat(columns.length - 1)}`);
  for (const row of measured.toSorted((one, other) => (earlier.get(other.route)?.p95 ?? other.p95) - (earlier.get(one.route)?.p95 ?? one.p95))) {
    const before = earlier.get(row.route);
    print(`| ${[`\`${row.route}\``, ...(earlier.size > 0 ? [time(before?.p95), time(row.p95), time(row.median), time(before?.roundTrips), time(row.roundTrips)] : [time(row.p95), time(row.median), time(row.slowest), time(row.roundTrips)])].join(" | ")} |`);
  }
  const slow = measured.filter(({ p95 }) => p95 >= LIMIT_MS);
  tell(slow.length === 0 ? `All ${measured.length} answer within ${LIMIT_MS} ms in 95 of 100 times.` : `Over ${LIMIT_MS} ms: ${slow.map(({ route, p95 }) => `${route} (${Math.round(p95)} ms)`).join(", ")}`);
  if (slow.length > 0) process.exitCode = 1;
} finally {
  await stack.close();
}
