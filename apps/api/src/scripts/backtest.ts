import { parseArgs } from "node:util";

import { DEFAULTS, renderReport, runBacktest } from "@iuno/backtest";
import { loadEnvironmentFileIfPresent } from "@iuno/config";
import { createDatabaseClient, readMarketHistory } from "@iuno/db";
import { z } from "zod";

import { storeProposal } from "../backtest/propose.js";
import { findStart, toRecordedMarket } from "../backtest/recorded.js";
import { loadActivePolicy } from "../recommendations/policy.js";
import { describeProblem } from "./database-problem.js";

const OptionsSchema = z.object({
  from: z.iso.date("--from harus berupa tanggal, misalnya 2024-01-01").optional(),
  propose: z.boolean(),
});

/** Judges the active policy with the prices in the database. Nothing changes without `--propose`. */
try {
  const { values } = parseArgs({ options: { from: { type: "string" }, propose: { type: "boolean", default: false } } });
  const parsed = OptionsSchema.safeParse(values);
  if (!parsed.success) throw new Error(parsed.error.issues.map(({ message }) => message).join("\n"));
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  const database = createDatabaseClient();
  try {
    const [policy, history] = [await loadActivePolicy(database.db), await readMarketHistory(database.db)];
    const market = toRecordedMarket(history);
    if (market === undefined) throw new Error("Belum ada harga yang tercatat, jadi belum ada yang bisa diuji. Untuk mencoba alatnya dengan pasar buatan: pnpm backtest");
    const from = parsed.data.from ?? findStart(history, market);
    if (from === undefined) throw new Error("Belum ada produk yang biaya dan risikonya sudah diperiksa, jadi belum ada yang bisa direkomendasikan.");
    console.error("Menghitung. Dengan data beberapa tahun ini bisa memakan beberapa menit.");
    const report = runBacktest([market], { ...DEFAULTS, policy, from, to: market.to });
    console.log(renderReport(report));
    if (report.proposal !== null) {
      const { version } = report.proposal;
      const result = parsed.data.propose ? await storeProposal(database.db, report) : null;
      console.log(result === null ? "\nUsulan ini belum disimpan. Jalankan lagi dengan --propose untuk menyimpannya sebagai versi nonaktif."
        : `\n${result === "known" ? "Usulan ini sudah pernah disimpan" : "Usulan disimpan sebagai versi nonaktif"}. Kalau kamu setuju: pnpm policy activate ${version}`);
    }
  } finally {
    await database.close();
  }
} catch (error) {
  console.error(describeProblem(error, "Backtest gagal dijalankan"));
  process.exitCode = 1;
}
