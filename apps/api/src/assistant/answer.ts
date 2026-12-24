import {
  ASSISTANT_TASK, buildAssistantContext, classifyQuestion, findAmount, findNamed, MAX_EARLIER_MESSAGES, validateAssistantAnswer,
  type AssistantData, type AssistantOutput,
} from "@iuno/ai";
import {
  AssistantAnswerSchema, AssistantDataKindSchema, AssistantSentSchema, MAXIMUM_COMPARED,
  type AssistantAnswer, type AssistantDataKind, type AssistantSent, type AssistantStage, type AssistantStatement, type Instrument,
} from "@iuno/contracts";
import { AssistantRepository, type AssistantMessageRow, type AssistantProgress, type IunoDatabase } from "@iuno/db";
import { DEFAULT_PRICE_MAX_AGE_DAYS, type PriceMaxAge } from "@iuno/domain/prices";

import { askUntilRight } from "../ai/ask-until-right.js";
import { AiGateway } from "../ai/gateway.js";
import { describeProvider, type AiRuntime } from "../ai/runtime.js";
import { jakartaDateOf } from "../jakarta-time.js";
import type { JournalCipher } from "../journal/cipher.js";
import { JobError, withinTime, type JobFailure } from "../jobs/job.js";
import type { AssistantCipher } from "./cipher.js";
import { gatherData, type Gathered } from "./gather.js";
import { MessageOver } from "./message-over.js";
import { createAssistantSources, type AssistantSources } from "./sources.js";

export type AssistantWork = Readonly<{ messageId: string; userId: string; traceId: string }>;

/** How long each stage of one attempt may take. The attempt as a whole has the limit of its job. */
const STAGE_LIMITS_MS: Readonly<Record<AssistantStage, number>> = { data: 30_000, answer: 90_000 };
/** From the question until the answer, all attempts and the time between them included. */
const TOTAL_LIMIT_MS = 5 * 60_000;
/** How far back to look for answers that may go along. */
const EARLIER_LOOKED_AT = 10;

export type AnswerOptions = Readonly<{
  ai: AiRuntime;
  cipher: AssistantCipher;
  journalCipher: JournalCipher;
  priceMaxAge?: PriceMaxAge | undefined;
  /** Aborted when the job is over its time. */
  signal?: AbortSignal;
  stageLimitsMs?: Partial<Record<AssistantStage, number>>;
}>;

const readDataKinds = (message: Pick<AssistantMessageRow, "dataKinds">) => AssistantDataKindSchema.array().parse(message.dataKinds);

/** Works out an answer, unless the question is over in the meantime. */
export async function answerQuestion(db: IunoDatabase, work: AssistantWork, options: AnswerOptions): Promise<void> {
  try {
    await workOut(db, work, options);
  } catch (error) {
    if (!(error instanceof MessageOver)) throw error;
  }
}

async function workOut(db: IunoDatabase, { messageId, userId, traceId }: AssistantWork, options: AnswerOptions) {
  const { cipher, signal } = options;
  const conversations = new AssistantRepository(db, userId);
  const message = await conversations.findMessage(messageId);
  // Its conversation was deleted before anybody started.
  if (message === undefined) throw new MessageOver();
  const deadline = message.createdAt.getTime() + TOTAL_LIMIT_MS;

  const report = async (progress: AssistantProgress) => {
    if (!await conversations.withConversation({ traceId, actorType: "worker" }, (own) => own.reportProgress(messageId, progress))) throw new MessageOver();
  };
  /** Between two stages is where a question can be stopped. */
  async function inStage<Result>(stage: AssistantStage, perform: () => Promise<Result>): Promise<Result> {
    signal?.throwIfAborted();
    if (Date.now() > deadline) throw new JobError("TIMEOUT", { retry: false });
    await report({ type: "stage", stage });
    return withinTime(options.stageLimitsMs?.[stage] ?? STAGE_LIMITS_MS[stage], perform);
  }
  const complete = async (answer: AssistantAnswer) => {
    signal?.throwIfAborted();
    await report({ type: "completed", answer: cipher.seal(message, "answer", JSON.stringify(AssistantAnswerSchema.parse(answer))) });
  };

  const text = cipher.open(message, "question", message.question);
  const gateway = new AiGateway(db, options.ai, { userId, traceId });
  const found = await inStage("data", async () => {
    const sources = createAssistantSources(db, userId, { priceMaxAge: options.priceMaxAge ?? DEFAULT_PRICE_MAX_AGE_DAYS, journalCipher: options.journalCipher });
    const instruments = await findInstruments(text, message.instrumentId, sources);
    const topic = classifyQuestion(text, { isAboutInstrument: instruments.length > 0 });
    // What to buy is only decided where the rules for it are, never by a conversation.
    if (topic === "recommendation") return recommendationFor(text, instruments);
    const { main } = await gateway.chooseModels();
    const gathered = await gatherData({ topic, text, dataKinds: readDataKinds(message), instruments, provider: main.provider }, sources);
    if (gathered.facts.length + gathered.journal.length + gathered.terms.length === 0) {
      const { gaps } = gathered;
      return { outcome: "insufficient_data", missing: gaps.length > 0 ? [...gaps] : [{ code: "nothing_recorded", dataKind: null, text: "Belum ada data yang bisa dipakai untuk menjawab ini." }] } satisfies AssistantAnswer;
    }
    return { gathered, instruments, earlier: await readEarlier(conversations, cipher, message) };
  });
  if ("outcome" in found) return complete(found);

  const { gathered, instruments, earlier } = found;
  const answer = await inStage("answer", async () => {
    const data = buildAssistantContext({ ...gathered, question: text, today: jakartaDateOf(new Date()), earlier, gaps: gathered.gaps.map((gap) => gap.text) });
    const providers: string[] = [];
    const result = await askUntilRight(gateway, {
      task: ASSISTANT_TASK,
      context: data.context,
      subject: { purpose: "assistant", id: messageId },
      includesJournal: gathered.journal.length > 0,
      judge: (output) => validateAssistantAnswer(data, output),
      // Written down before it leaves, so that whatever was sent can always be looked up. Fails once the question is over.
      beforeSending: async (provider) => {
        if (!providers.includes(provider)) providers.push(provider);
        const sent = cipher.seal(message, "sent", JSON.stringify(describeSent(data, gathered, providers)));
        if (!await conversations.withConversation({ traceId, actorType: "worker" }, (own) => own.saveSent(messageId, { sent, usesJournal: gathered.journal.length > 0 }))) throw new MessageOver();
      },
      signal,
    });
    if (result.status === "failed") return result;
    switch (result.output.kind) {
      case "out_of_scope": return { outcome: "out_of_scope" } satisfies AssistantAnswer;
      case "recommendation": return recommendationFor(text, instruments);
      case "answer": return combine(gathered, result.output, {
        provider: describeProvider(result.provider), model: result.model,
        prompt: ASSISTANT_TASK.promptVersion, answer: ASSISTANT_TASK.schemaVersion, validator: result.validatorVersion,
      });
    }
  });
  if ("status" in answer) return report({ type: "failed", reason: answer.reason });
  return complete(answer);
}

/** What the question is about: the instrument that it was asked at, and those that it names. */
async function findInstruments(text: string, askedAt: string | null, { catalog }: Pick<AssistantSources, "catalog">): Promise<Instrument[]> {
  const known = await catalog.list();
  const ids = new Set([...(askedAt === null ? [] : [askedAt]), ...findNamed(text, known)]);
  return [...ids].flatMap((id) => known.find((instrument) => instrument.id === id) ?? []).slice(0, MAXIMUM_COMPARED);
}

const recommendationFor = (text: string, [instrument]: readonly Instrument[]): AssistantAnswer => ({
  outcome: "recommendation",
  amount: findAmount(text),
  instrument: instrument === undefined ? null : { id: instrument.id, name: instrument.name },
});

/** What was said before, unless it rests on a kind of data that is switched off by now. */
async function readEarlier(conversations: AssistantRepository, cipher: AssistantCipher, message: AssistantMessageRow): Promise<{ question: string; answer: string }[]> {
  const allowed = new Set<AssistantDataKind>(readDataKinds(message));
  const rows = await conversations.listEarlierAnswers(message, EARLIER_LOOKED_AT);
  return rows.flatMap((row) => {
    if (row.sent === null || row.answer === null) return [];
    const sent = AssistantSentSchema.parse(JSON.parse(cipher.open(row, "sent", row.sent)));
    const answer = AssistantAnswerSchema.parse(JSON.parse(cipher.open(row, "answer", row.answer)));
    if (answer.outcome !== "answered" || sent.dataKinds.some((kind) => !allowed.has(kind))) return [];
    return [{ question: cipher.open(row, "question", row.question), answer: answer.summary.text }];
  }).slice(-MAX_EARLIER_MESSAGES);
}

function describeSent({ context, refs }: AssistantData, { dataKinds, instruments, goals }: Gathered, providers: readonly string[]): AssistantSent {
  const names = new Map([...instruments, ...goals].map(({ id, name }) => [id, name]));
  return {
    providers: providers.map(describeProvider),
    dataKinds: [...dataKinds],
    facts: context.facts.map(({ ref, label, value }) => {
      const { about, asOf, source } = refs.facts.get(ref)!;
      return { ref, label, value, about: about && { ...about, name: names.get(about.id)! }, asOf: asOf.toISOString(), source };
    }),
    journal: [...refs.journal].map(([ref, { id, writtenAt }]) => ({ ref, id, writtenAt: writtenAt.toISOString() })),
    terms: context.terms.map(({ ref, term, meaning }) => ({ ref, term, meaning })),
    earlierMessages: context.earlier.length,
  };
}

/** Puts what a model wrote next to what Iuno knows itself. */
function combine({ topic, gaps, assumptions, reviewOn }: Gathered, output: AssistantOutput, writtenBy: Extract<AssistantAnswer, { outcome: "answered" }>["writtenBy"]): AssistantAnswer {
  const byIuno = (text: string): AssistantStatement => ({ text, refs: [] });
  return {
    outcome: "answered",
    topic,
    summary: output.answer,
    facts: output.facts,
    inferences: output.inferences,
    assumptions: [...assumptions.map(byIuno), ...output.assumptions],
    missing: [...gaps, ...output.missing.map((text) => ({ code: "not_in_data", dataKind: null, text }) as const)],
    watchFor: topic === "holding" ? output.watchFor : [],
    reviewOn,
    followUps: output.followUps,
    writtenBy,
  };
}

/** Tells whoever waits that it takes longer, or that no answer is coming. */
export async function reportFailedAnswer(db: IunoDatabase, { messageId, userId, traceId }: AssistantWork, { code, willRetry }: Pick<JobFailure, "code" | "willRetry">): Promise<void> {
  await new AssistantRepository(db, userId).withConversation({ traceId, actorType: "worker" }, (own) =>
    own.reportProgress(messageId, { type: willRetry ? "retrying" : "failed", reason: code === "TIMEOUT" ? "timeout" : "error" }));
}
