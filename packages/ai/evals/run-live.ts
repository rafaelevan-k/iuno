import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatDecimal } from "@iuno/domain/decimal";

import { AiConfigSchema } from "../src/config.js";
import { describeValue } from "../src/describe.js";
import { hasPrices } from "../src/models.js";
import { createAiProviders } from "../src/providers/index.js";
import { answersOf } from "./answers.js";
import { CASES } from "./cases.js";
import { judgeModel } from "./gate.js";
import { askAll } from "./live.js";
import { emptyRecording, fileNameOf, holds, isCurrent, readRecordings, readResults, record, saveRecording } from "./recording.js";
import { renderReport } from "./report.js";
import { CATEGORIES } from "./scenario.js";

/*
 * Asks a real model, which costs money. Only the made-up cases are sent. It
 * goes on where it stopped: answers that were recorded for this prompt are kept.
 */
const USAGE = `Pemakaian: pnpm ai:eval:live --limit <rupiah> [--provider <id>] [--model <id>] [--only <kategori atau kasus>] [--again]
Kategori: ${Object.keys(CATEGORIES).join(", ")}`;

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

function readOptions() {
  try {
    return parseArgs({ options: { limit: { type: "string" }, provider: { type: "string" }, model: { type: "string" }, only: { type: "string" }, again: { type: "boolean", default: false } } }).values;
  } catch {
    return stop(USAGE);
  }
}

const { limit, provider: providerId, model: modelId, only, again } = readOptions();
if (limit === undefined || !/^[1-9]\d{0,8}$/.test(limit)) stop(`Tulis batas biayanya dalam rupiah, misalnya --limit 50000.\n${USAGE}`);
const chosen = only === undefined ? CASES : CASES.filter(({ id, category }) => id === only || category === only);
if (chosen.length === 0) stop(USAGE);

const environmentFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(environmentFile)) process.loadEnvFile(environmentFile);
// The model in .env belongs to the provider in .env.
const config = AiConfigSchema.safeParse({ ...process.env, ...(providerId === undefined ? {} : { AI_PROVIDER: providerId, AI_MODEL: "" }), ...(modelId === undefined ? {} : { AI_MODEL: modelId }) });
if (!config.success) stop(config.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("\n"));
const { defaultModel: model, idrPerUsd } = config.data;
const provider = createAiProviders(config.data).get(model.provider);
if (provider === undefined) stop(`API key untuk ${model.provider} belum ada di .env. Tidak ada yang dikirim.`);
if (!hasPrices(model)) stop(`Harga ${model.id} belum diisi di .env, jadi batas biaya tidak bisa dijaga. Tidak ada yang dikirim.`);

const identity = { provider: model.provider, model: model.id };
const today = new Date().toISOString().slice(0, 10);
const known = readRecordings().find((candidate) => fileNameOf(candidate) === fileNameOf(identity));
let recording = known !== undefined && isCurrent(known) ? { ...known, recordedOn: today } : emptyRecording(model.provider, model.id, today);
const wanted = chosen.filter((evalCase) => again || !holds(recording, evalCase));

console.log(`${wanted.length} kasus akan dikirim ke ${model.provider} / ${model.id}, dengan batas ${describeValue(limit, "idr")}.`);
const { spentMinor, stoppedBy } = await askAll(wanted, {
  provider, model, idrPerUsd, limit,
  onAnswer(transcript, spent) {
    recording = record(recording, [transcript]);
    // After every answer: what was paid for is not lost when this is stopped.
    saveRecording(recording);
    const last = transcript.attempts.at(-1);
    const outcome = transcript.published !== null ? "bisa dipakai" : last?.error ?? [...new Set(last?.violations.map(({ code }) => code))].join(", ");
    console.log(`${transcript.case.id}: ${outcome} (${transcript.attempts.length} percobaan, total ${describeValue(formatDecimal(spent, 2), "idr")})`);
  },
});
console.log(`Biaya: paling banyak ${describeValue(formatDecimal(spentMinor, 2), "idr")}.`);
if (stoppedBy === "limit") console.log("Berhenti karena batas biaya. Jalankan lagi untuk melanjutkan kasus yang tersisa.");
if (stoppedBy === "provider") console.log("Berhenti karena penyedianya tidak bisa dihubungi atau menolak. Jalankan lagi nanti.");

const report = judgeModel(await answersOf(recording), identity);
console.log(`\n${renderReport(report, readResults().find((result) => fileNameOf(result) === fileNameOf(identity)) ?? null)}`);
console.log("\nJalankan pnpm ai:eval --save untuk menyimpan hasilnya.");
process.exitCode = report.failures.length === 0 ? 0 : 1;
