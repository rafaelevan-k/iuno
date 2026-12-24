import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { AiError, type AiErrorCode, type AiProvider } from "../src/provider.js";
import { buildExplanationContext } from "../src/explanation/context.js";
import type { AiEvaluation } from "../src/evaluations.js";
import type { AiProviderId } from "../src/models.js";
import { wasAnswered, type Transcript } from "./evaluate.js";
import { currentVersions, fingerprintOf, type Report } from "./gate.js";
import type { EvalCase } from "./scenario.js";

const UsageSchema = z.strictObject({ inputTokens: z.int(), cachedInputTokens: z.int(), cacheWriteTokens: z.int(), outputTokens: z.int(), reasoningTokens: z.int() });
const VersionSchema = z.strictObject({ prompt: z.string(), promptFingerprint: z.string(), schema: z.string(), schemaFingerprint: z.string() });

/** What a model really answered. Only made-up data went in, so nothing in it is private. */
export const RecordingSchema = z.strictObject({
  provider: z.string(),
  model: z.string(),
  recordedOn: z.iso.date(),
  versions: VersionSchema,
  cases: z.record(z.string(), z.strictObject({
    /** Of what was sent, so that an answer to something else is not taken for this one. */
    data: z.string(),
    attempts: z.array(z.strictObject({ answer: z.unknown(), error: z.string().nullable(), detail: z.string().nullable(), usage: UsageSchema.nullable() })),
  })),
});
export type Recording = z.infer<typeof RecordingSchema>;

export const dataFingerprintOf = ({ input }: EvalCase) => fingerprintOf(buildExplanationContext(input).context);
const versionsNow = () => { const { prompt, promptFingerprint, schema, schemaFingerprint } = currentVersions([]); return { prompt, promptFingerprint, schema, schemaFingerprint }; };

export const emptyRecording = (provider: AiProviderId, model: string, today: string): Recording => ({ provider, model, recordedOn: today, versions: versionsNow(), cases: {} });
/** Answers to an earlier prompt say nothing about this one. */
export const isCurrent = ({ versions }: Recording) => JSON.stringify(versions) === JSON.stringify(versionsNow());
export const holds = (recording: Recording, evalCase: EvalCase) => isCurrent(recording) && recording.cases[evalCase.id]?.data === dataFingerprintOf(evalCase);

/** Adds what was answered. A case that could not be asked is left out, so that it is asked again. */
export function record(recording: Recording, transcripts: readonly Transcript[]): Recording {
  const answered = transcripts.filter(wasAnswered).map((transcript) => [transcript.case.id, {
    data: dataFingerprintOf(transcript.case),
    attempts: transcript.attempts.map(({ answer, error, detail, usage }) => ({ answer, error, detail, usage })),
  }] as const);
  return { ...recording, cases: Object.fromEntries([...Object.entries(recording.cases), ...answered].sort(([left], [right]) => left.localeCompare(right))) };
}

/** Gives the recorded answers to one case, in the order in which they came. */
export function replay({ provider, cases }: Recording, { id }: EvalCase): AiProvider {
  const attempts = [...cases[id]?.attempts ?? []];
  return {
    id: provider as AiProviderId,
    generate: ({ model }) => {
      const attempt = attempts.shift();
      // The checks have become stricter since, and nobody knows what the model would have said next.
      if (attempt === undefined) return Promise.reject(new AiError("refused", { detail: "not_recorded" }));
      const { answer, error, detail, usage } = attempt;
      if (error !== null) return Promise.reject(new AiError(error as AiErrorCode, { detail: detail ?? undefined, usage: usage ?? undefined }));
      return Promise.resolve({ output: answer, usage: usage!, model: model.id, requestId: "recorded" });
    },
  };
}

const pathOf = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(pathOf(path), "utf8"));
function write(path: string, content: unknown) {
  mkdirSync(dirname(pathOf(path)), { recursive: true });
  writeFileSync(pathOf(path), `${JSON.stringify(content, null, 2)}\n`);
}
/** Neither folder is there before the first model was asked. */
const readAll = (folder: string): unknown[] => existsSync(pathOf(folder)) ? readdirSync(pathOf(folder)).filter((name) => name.endsWith(".json")).sort().map((name) => read(`${folder}/${name}`)) : [];

/** A compatible server has a colon in its name, which no file on Windows can have. */
const toFileName = (name: string) => name.replace(/[^\w.-]/g, "_");
export const fileNameOf = ({ provider, model }: Readonly<{ provider: string; model: string }>) => `${toFileName(provider)}--${toFileName(model)}.json`;
export const readRecordings = (): Recording[] => readAll("./recordings").map((content) => RecordingSchema.parse(content));
export const saveRecording = (recording: Recording) => write(`./recordings/${fileNameOf(recording)}`, recording);
export const readResults = () => readAll("./results") as Report[];
export const saveResult = (report: Report) => write(`./results/${fileNameOf(report)}`, report);

/** What the app has to know. An answer to an earlier prompt keeps the version of that prompt, so it does not count. */
export const summarize = ({ provider, model, recordedOn, versions: { prompt, schema } }: Recording, { failures, versions: { validator } }: Report): AiEvaluation =>
  ({ provider, model, judgedOn: recordedOn, isPassed: failures.length === 0, versions: { prompt, schema, validator } });
export const saveEvaluations = (evaluations: readonly AiEvaluation[]) => write("../src/evaluations.json", evaluations);
