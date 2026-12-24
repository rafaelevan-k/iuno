import type { AiEvaluation } from "../src/evaluations.js";
import { answersOf } from "./answers.js";
import { judgeModel, judgeValidator } from "./gate.js";
import { fileNameOf, isCurrent, readRecordings, readResults, saveEvaluations, saveResult, summarize } from "./recording.js";
import { renderJudge, renderReport } from "./report.js";
import { forEachSuite } from "./suites.js";

/*
 * Without a key and without the internet: judges the validators, and every model
 * by the answers that were recorded. `--save` keeps the results, and tells the
 * app which models it may use.
 */
const isSaving = process.argv.includes("--save");
const evaluations: AiEvaluation[] = [];

const passed = await forEachSuite(async (suite) => {
  const validator = judgeValidator(suite);
  console.log(`${renderJudge(suite, validator)}\n`);
  let isPassed = validator.failures.length === 0;

  const results = new Map(readResults(suite).map((result) => [fileNameOf(result), result]));
  const recordings = readRecordings(suite);
  for (const recording of recordings) {
    const report = judgeModel(suite, await answersOf(suite, recording), { provider: recording.provider, model: recording.model });
    console.log(renderReport(suite, report, results.get(fileNameOf(recording)) ?? null));
    if (!isCurrent(suite, recording)) console.log("Jawabannya direkam untuk prompt atau skema yang lama. Jalankan pnpm ai:eval:live untuk menilai yang sekarang.");
    console.log("");
    isPassed &&= report.failures.length === 0;
    evaluations.push(summarize(suite, recording, report));
    if (isSaving) saveResult(suite, report);
  }
  if (recordings.length === 0) console.log("Belum ada model yang dinilai untuk ini. Jalankan pnpm ai:eval:live dengan API key.\n");
  return isPassed;
});
if (isSaving) saveEvaluations(evaluations);
process.exitCode = passed.every(Boolean) ? 0 : 1;
