import { parentPort, workerData } from "node:worker_threads";
import { runMarket, type BacktestOptions } from "./backtest.js";
import { createSyntheticMarket, type SyntheticOptions } from "./synthetic.js";

export type SyntheticMarketJob = Readonly<{ market: SyntheticOptions; options: BacktestOptions }>;

const { market, options } = workerData as SyntheticMarketJob;
parentPort!.postMessage(runMarket(createSyntheticMarket(market), options, () => parentPort!.postMessage("run")));
