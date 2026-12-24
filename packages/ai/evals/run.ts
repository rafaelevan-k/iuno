import { answersOf } from "./answers.js";
import { judgeModel, judgeValidator } from "./gate.js";
import type { AiEvaluation } from "../src/evaluations.js";
import { fileNameOf, isCurrent, readRecordings, readResults, saveEvaluations, saveResult, summarize } from "./recording.js";
import { renderJudge, renderReport } from "./report.js";

/*
 * Without a key and without the internet: judges the validator, and every model
 * by the answers that were recorded. `--save` keeps the results, and tells the
 * app which models it may use.
 */
const isSaving = process.argv.includes("--save");
const validator = judgeValidator();
console.log(renderJudge(validator));
let isPassed = validator.failures.length === 0;

const results = new Map(readResults().map((result) => [fileNameOf(result), result]));
const recordings = readRecordings();
const evaluations: AiEvaluation[] = [];
for (const recording of recordings) {
  const report = judgeModel(await answersOf(recording), { provider: recording.provider, model: recording.model });
  console.log(`\n${renderReport(report, results.get(fileNameOf(recording)) ?? null)}`);
  if (!isCurrent(recording)) console.log("Jawabannya direkam untuk prompt atau skema yang lama. Jalankan pnpm ai:eval:live untuk menilai yang sekarang.");
  isPassed &&= report.failures.length === 0;
  evaluations.push(summarize(recording, report));
  if (isSaving) saveResult(report);
}
if (isSaving) saveEvaluations(evaluations);
if (recordings.length === 0) console.log("\nBelum ada model yang dinilai. Jalankan pnpm ai:eval:live dengan API key.");
process.exitCode = isPassed ? 0 : 1;
