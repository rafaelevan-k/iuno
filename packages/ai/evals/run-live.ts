import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";

import { AiConfigSchema } from "../src/config.js";
import { describeValue } from "../src/describe.js";
import { hasPrices } from "../src/models.js";
import { createAiProviders } from "../src/providers/index.js";
import { answersOf } from "./answers.js";
import { judgeModel } from "./gate.js";
import { askAll } from "./live.js";
import { emptyRecording, fileNameOf, holds, isCurrent, readRecordings, readResults, record, saveRecording } from "./recording.js";
import { renderReport } from "./report.js";
import { forEachSuite } from "./suites.js";

/*
 * Asks a real model, which costs money. Only the made-up cases are sent. It
 * goes on where it stopped: answers that were recorded for this prompt are kept.
 */
const NAMES = await forEachSuite(async ({ name, categories }) => `${name} (${Object.keys(categories).join(", ")})`);
const USAGE = `Pemakaian: pnpm ai:eval:live --limit <rupiah> [--provider <id>] [--model <id>] [--suite <nama>] [--only <kategori atau kasus>] [--again]
Model harus lolos keduanya. Nama dan kategorinya: ${NAMES.join("; ")}`;

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

function readOptions() {
  try {
    return parseArgs({ options: { limit: { type: "string" }, provider: { type: "string" }, model: { type: "string" }, suite: { type: "string" }, only: { type: "string" }, again: { type: "boolean", default: false } } }).values;
  } catch {
    return stop(USAGE);
  }
}

const { limit, provider: providerId, model: modelId, suite: suiteName, only, again } = readOptions();
if (limit === undefined || !/^[1-9]\d{0,8}$/.test(limit)) stop(`Tulis batas biayanya dalam rupiah, misalnya --limit 100000.\n${USAGE}`);
const isChosen = (name: string, { id, category }: Readonly<{ id: string; category: string }>) => (suiteName === undefined || suiteName === name) && (only === undefined || only === id || only === category);
if (!(await forEachSuite(async ({ name, cases }) => cases.some((evalCase) => isChosen(name, evalCase)))).includes(true)) stop(USAGE);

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

/** For everything together, also over both suites. */
let leftMinor = parseDecimal(limit, 2);
let stopped: "limit" | "provider" | null = null;
const rupiah = (minor: bigint) => describeValue(formatDecimal(minor, 2), "idr");

const passed = await forEachSuite(async (suite) => {
  const chosen = suite.cases.filter((evalCase) => isChosen(suite.name, evalCase));
  if (chosen.length === 0) return true;
  const known = readRecordings(suite).find((candidate) => fileNameOf(candidate) === fileNameOf(identity));
  let recording = known !== undefined && isCurrent(suite, known) ? { ...known, recordedOn: today } : emptyRecording(suite, model.provider, model.id, today);
  const wanted = stopped === null ? chosen.filter((evalCase) => again || !holds(suite, recording, evalCase)) : [];

  if (wanted.length > 0) {
    console.log(`${suite.title}: ${wanted.length} kasus akan dikirim ke ${model.provider} / ${model.id}, dengan batas ${rupiah(leftMinor)}.`);
    const { spentMinor, stoppedBy } = await askAll(suite, wanted, {
      provider, model, idrPerUsd, limit: formatDecimal(leftMinor, 2),
      onAnswer(transcript, spent) {
        recording = record(suite, recording, [transcript]);
        // After every answer: what was paid for is not lost when this is stopped.
        saveRecording(suite, recording);
        const last = transcript.attempts.at(-1);
        const outcome = transcript.published !== null ? (suite.isUseful(transcript) ? "bisa dipakai" : "aman, tetapi tidak menjawab") : last?.error ?? [...new Set(last?.violations.map(({ code }) => code))].join(", ");
        console.log(`${transcript.case.id}: ${outcome} (${transcript.attempts.length} percobaan, total ${rupiah(spent)})`);
      },
    });
    leftMinor -= spentMinor;
    stopped = stoppedBy;
    console.log(`Biaya: paling banyak ${rupiah(spentMinor)}.`);
  }

  const report = judgeModel(suite, await answersOf(suite, recording), identity);
  console.log(`\n${renderReport(suite, report, readResults(suite).find((result) => fileNameOf(result) === fileNameOf(identity)) ?? null)}\n`);
  return report.failures.length === 0;
});
if (stopped === "limit") console.log("Berhenti karena batas biaya. Jalankan lagi untuk melanjutkan kasus yang tersisa.");
if (stopped === "provider") console.log("Berhenti karena penyedianya tidak bisa dihubungi atau menolak. Jalankan lagi nanti.");
console.log("Jalankan pnpm ai:eval --save untuk menyimpan hasilnya.");
process.exitCode = passed.every(Boolean) ? 0 : 1;
