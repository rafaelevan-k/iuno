import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { RECOMMENDATION_POLICY_V1 } from "@iuno/domain/scoring";
import { countRuns, DEFAULTS, summarize, type BacktestOptions, type MarketRuns } from "./backtest.js";
import { renderReport } from "./report.js";
import type { SyntheticMarketJob } from "./worker.js";

/*
 * Judges the policy in made-up markets, one per processor. `--save` keeps the
 * report in the documentation. Recorded prices are used by `pnpm backtest:recorded`.
 */
const MARKETS = [1, 2, 3, 4];
const PRICES = { from: "2011-01-03", to: "2025-12-31" };
const options: BacktestOptions = { ...DEFAULTS, policy: RECOMMENDATION_POLICY_V1, from: "2016-01-01", to: PRICES.to };
const REPORT = new URL("../../../docs/backtest-report.md", import.meta.url);
const START = "<!-- Di bawah ini ditulis oleh `pnpm backtest --save`. -->";

const total = MARKETS.length * countRuns(options);
let done = 0;
const isTerminal = process.stderr.isTTY;

const runs = await Promise.all(MARKETS.map((seed) => new Promise<MarketRuns>((resolve, reject) => {
  const job: SyntheticMarketJob = { market: { seed, ...PRICES }, options };
  const worker = new Worker(new URL("./worker.js", import.meta.url), { workerData: job });
  worker.on("message", (message: MarketRuns | "run") => {
    if (message !== "run") return resolve(message);
    done += 1;
    if (isTerminal) process.stderr.write(`\r${done} dari ${total} simulasi`);
  });
  worker.on("error", reject);
})));
if (isTerminal) process.stderr.write("\n");

const report = renderReport(summarize(runs, options));
console.log(report);
if (process.argv.includes("--save")) {
  const before = existsSync(REPORT) ? readFileSync(REPORT, "utf8").split(START)[0]! : "# Hasil backtest\n\n";
  writeFileSync(REPORT, `${before}${START}\n\n${report}\n`);
}
