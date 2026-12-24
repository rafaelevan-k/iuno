import { answersOf } from "./answers.js";
import { judgeModel, judgeValidator } from "./gate.js";
import { fileNameOf, isCurrent, readRecordings, readResults, saveResult } from "./recording.js";
import { renderJudge, renderReport } from "./report.js";

/*
 * Without a key and without the internet: judges the validator, and every model
 * by the answers that were recorded. `--save` keeps the results.
 */
const isSaving = process.argv.includes("--save");
const validator = judgeValidator();
console.log(renderJudge(validator));
let isPassed = validator.failures.length === 0;

const results = new Map(readResults().map((result) => [fileNameOf(result), result]));
const recordings = readRecordings();
for (const recording of recordings) {
  const report = judgeModel(await answersOf(recording), { provider: recording.provider, model: recording.model });
  console.log(`\n${renderReport(report, results.get(fileNameOf(recording)) ?? null)}`);
  if (!isCurrent(recording)) console.log("Jawabannya direkam untuk prompt atau skema yang lama. Jalankan pnpm ai:eval:live untuk menilai yang sekarang.");
  isPassed &&= report.failures.length === 0;
  if (isSaving) saveResult(report);
}
if (recordings.length === 0) console.log("\nBelum ada model yang dinilai. Jalankan pnpm ai:eval:live dengan API key.");
process.exitCode = isPassed ? 0 : 1;
