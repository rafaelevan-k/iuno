import { randomUUID } from "node:crypto";

import {
  AssistantAnswerSchema, AssistantDataKindSchema, AssistantEventSchema, AssistantFailureSchema, AssistantSentSchema, AssistantStatusSchema, DEFAULT_ASSISTANT_DATA, MAX_MESSAGES_PER_THREAD, PROBLEM_CODES,
  type AskAssistant, type AssistantDataKind, type AssistantEvent, type AssistantMessage, type AssistantOptions, type AssistantReceipt, type AssistantThread, type AssistantThreadItem, type AssistantThreadPage, type CursorPaginationQuery,
} from "@iuno/contracts";
import {
  AiUsageRepository, AssistantRepository, UserSettingsRepository,
  type AssistantEventRow, type AssistantMessageDetail, type AssistantThreadListRow, type AssistantThreadPosition, type IunoDatabase,
} from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { z } from "zod";

import { estimateCost } from "../ai/budget.js";
import { chooseModels, type AiRuntime } from "../ai/runtime.js";
import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import type { JobQueue } from "../jobs/jobs.js";
import type { JournalCipher } from "../journal/cipher.js";
import { readSettings } from "../profile/settings.js";
import { MissingKeyError } from "../text-cipher.js";
import type { AssistantCipher, AssistantField } from "./cipher.js";
import { createAssistantSources } from "./sources.js";

export const ANSWER_QUESTION = "answer_question";
const TITLE_LENGTH = 80;

const PositionSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);
function readCursor(cursor: string): AssistantThreadPosition {
  const position = PositionSchema.safeParse(decodeCursor(cursor));
  if (!position.success) throw new ApiError(PROBLEM_CODES.invalidCursor);
  const [lastAskedAt, id] = position.data;
  return { lastAskedAt: new Date(lastAskedAt), id };
}

const threadNotFound = () => new ApiError(PROBLEM_CODES.resourceNotFound, "Percakapan tidak ditemukan.");
const messageNotFound = () => new ApiError(PROBLEM_CODES.resourceNotFound, "Pertanyaan tidak ditemukan.");

const toEvent = ({ type, sequence, createdAt, stage, reason }: AssistantEventRow): AssistantEvent => AssistantEventSchema.parse({
  type, sequence, at: createdAt.toISOString(),
  ...(type === "stage" ? { stage } : type === "retrying" || type === "failed" ? { reason } : {}),
});

function toTitle(question: string): string {
  const line = question.replace(/\s+/g, " ").trim();
  return line.length <= TITLE_LENGTH ? line : `${line.slice(0, TITLE_LENGTH - 1).trimEnd()}…`;
}

type Options = Readonly<{
  ai: AiRuntime;
  priceMaxAge: PriceMaxAge;
  /** Left out where no key is configured. Then there is no assistant; nothing is ever stored readable instead. */
  ciphers?: Readonly<{ assistant: AssistantCipher; journal: JournalCipher }> | undefined;
  /** Left out where nothing works in the background. */
  jobs?: JobQueue | undefined;
}>;

export class AssistantService {
  private readonly conversations: AssistantRepository;

  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly options: Options,
  ) {
    this.conversations = new AssistantRepository(db, userId);
  }

  /** What can take part in a question now, and what one costs. */
  async getOptions(): Promise<AssistantOptions> {
    const { ai, priceMaxAge } = this.options;
    const { journal: journalCipher } = this.requireCiphers();
    const sources = createAssistantSources(this.db, this.userId, { priceMaxAge, journalCipher });
    const models = chooseModels(ai, await readSettings(new UserSettingsRepository(this.db, this.userId)));
    const isThere = async (read: Promise<unknown>) => {
      try {
        await read;
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code === PROBLEM_CODES.resourceNotFound) return false;
        throw error;
      }
    };
    type Obstacle = AssistantOptions["dataKinds"][number]["obstacle"];
    const whenThere = (is: boolean): Obstacle => is ? null : "nothing_recorded";
    const findObstacle: Record<AssistantDataKind, () => Promise<Obstacle>> = {
      portfolio: async () => whenThere((await sources.portfolio.getSummary()).transactionCount > 0),
      goals: async () => whenThere((await sources.goals.list({ status: "active", limit: 1 })).items.length > 0),
      finances: async () => whenThere(await isThere(sources.finances.getCurrent())),
      risk_profile: async () => whenThere(await isThere(sources.risk.getCurrent())),
      journal: async () => {
        if (!await sources.journal.hasEntries()) return "nothing_recorded";
        if (!await sources.journal.mayBeSentTo(models.main.provider)) return "no_consent";
        return (await sources.journal.listAllowed({ limit: 1 })).length > 0 ? null : "no_allowed_entries";
      },
    };
    return {
      dataKinds: await Promise.all(AssistantDataKindSchema.options.map(async (kind) => ({ kind, isOnByDefault: DEFAULT_ASSISTANT_DATA.includes(kind), obstacle: await findObstacle[kind]() }))),
      estimate: await estimateCost("assistant", models, ai, new AiUsageRepository(this.db, this.userId)),
    };
  }

  /** Accepts a question that starts a conversation; the answer is worked out in the background. */
  start(input: AskAssistant, context: MutationContext): Promise<AssistantReceipt> {
    return this.accept(input, context, (own) => own.createThread());
  }

  /** Accepts the next question of a conversation, which has to wait for the answer to the one before. */
  ask(threadId: string, input: AskAssistant, context: MutationContext): Promise<AssistantReceipt> {
    return this.accept(input, context, async (own) => {
      const thread = await own.findThread(threadId);
      if (thread === undefined) throw threadNotFound();
      if (thread.isAnswering) throw new ApiError(PROBLEM_CODES.jobConflict, "Pertanyaan sebelumnya masih dijawab. Tunggu dulu atau batalkan.");
      if (thread.messageCount >= MAX_MESSAGES_PER_THREAD) throw new ApiError(PROBLEM_CODES.jobConflict, `Satu percakapan berisi paling banyak ${MAX_MESSAGES_PER_THREAD} pertanyaan. Mulai percakapan baru.`);
      return threadId;
    });
  }

  async list({ cursor, limit }: CursorPaginationQuery): Promise<AssistantThreadPage> {
    this.requireCiphers();
    // One more than asked for tells whether another page follows.
    const rows = await this.conversations.listThreads({ after: cursor === undefined ? undefined : readCursor(cursor), limit: limit + 1 });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map((row) => this.toItem(row)),
      pageInfo: { nextCursor: last === undefined ? null : encodeCursor([last.lastAskedAt.toISOString(), last.id]), hasNextPage: last !== undefined },
    };
  }

  async get(threadId: string): Promise<AssistantThread> {
    this.requireCiphers();
    const found = await this.conversations.getThread(threadId);
    const first = found?.messages[0];
    if (found === undefined || first === undefined) throw threadNotFound();
    return { ...this.toItem({ ...found.thread, messageCount: found.messages.length, first }), messages: found.messages.map((message) => this.toMessage(message)) };
  }

  async getMessage(id: string): Promise<AssistantMessage> {
    this.requireCiphers();
    const message = await this.conversations.getMessage(id);
    if (message === undefined) throw messageNotFound();
    return this.toMessage(message);
  }

  /** What happened after the event with number `after`. */
  async listEvents(messageId: string, after: number): Promise<AssistantEvent[]> {
    return (await this.conversations.listEvents(messageId, after)).map(toEvent);
  }

  /** Whatever is being worked out is thrown away. A question that was over already stays as it is. */
  async cancel(messageId: string, { traceId }: Pick<MutationContext, "traceId">): Promise<AssistantReceipt> {
    return this.conversations.withConversation({ traceId, actorType: "user" }, async (own) => {
      const message = await own.findMessage(messageId);
      if (message === undefined) throw messageNotFound();
      await own.reportProgress(messageId, { type: "cancelled" });
      return { threadId: message.threadId, messageId };
    });
  }

  /** For good, with everything that was asked and answered. */
  async delete(threadId: string, { traceId }: Pick<MutationContext, "traceId">): Promise<void> {
    if (!await this.conversations.withConversation({ traceId, actorType: "user" }, (own) => own.deleteThread(threadId))) throw threadNotFound();
  }

  private async accept({ question, dataKinds, instrumentId }: AskAssistant, { traceId }: MutationContext, findThread: (own: AssistantRepository) => Promise<string>): Promise<AssistantReceipt> {
    const { assistant: cipher } = this.requireCiphers();
    const { jobs } = this.options;
    if (jobs === undefined) throw new ApiError(PROBLEM_CODES.assistantUnavailable, "Assistant tidak tersedia di proses ini.");
    const messageId = randomUUID();
    const threadId = await this.conversations.withConversation({ traceId, actorType: "user" }, async (own, transaction) => {
      if (instrumentId !== null && (await new UserSettingsRepository(transaction, this.userId).findKnownInstruments([instrumentId])).length === 0) {
        const message = "Instrumen ini tidak ditemukan.";
        throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", "instrumentId"], code: "custom", message }]);
      }
      const thread = await findThread(own);
      await own.addQuestion(thread, { id: messageId, question: cipher.seal({ id: messageId, userId: this.userId }, "question", question), keyVersion: cipher.keyVersion, dataKinds, instrumentId });
      return thread;
    });
    try {
      await jobs.enqueue({ type: ANSWER_QUESTION, payload: { messageId }, dedupeKey: messageId, userId: this.userId });
    } catch (error) {
      // Nobody would ever answer it, and the conversation would wait for that forever.
      await this.conversations.withConversation({ traceId, actorType: "user" }, (own) => own.reportProgress(messageId, { type: "failed", reason: "error" }));
      throw error;
    }
    return { threadId, messageId };
  }

  private toItem({ id, userId, messageCount, createdAt, lastAskedAt, first }: AssistantThreadListRow): AssistantThreadItem {
    return { id, title: toTitle(this.open({ ...first, userId }, "question", first.question)), messageCount, createdAt: createdAt.toISOString(), lastAskedAt: lastAskedAt.toISOString() };
  }

  private toMessage(row: AssistantMessageDetail): AssistantMessage {
    return {
      id: row.id,
      threadId: row.threadId,
      question: this.open(row, "question", row.question),
      dataKinds: AssistantDataKindSchema.array().parse(row.dataKinds),
      instrument: row.instrument,
      askedAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      status: AssistantStatusSchema.parse(row.status),
      failure: AssistantFailureSchema.nullable().parse(row.failure),
      events: row.events.map(toEvent),
      sent: row.sent === null ? null : AssistantSentSchema.parse(JSON.parse(this.open(row, "sent", row.sent))),
      answer: row.answer === null ? null : AssistantAnswerSchema.parse(JSON.parse(this.open(row, "answer", row.answer))),
    };
  }

  private open(message: Pick<AssistantMessageDetail, "id" | "userId" | "keyVersion">, field: AssistantField, sealed: string): string {
    try {
      return this.requireCiphers().assistant.open(message, field, sealed);
    } catch (error) {
      if (error instanceof MissingKeyError) throw new ApiError(PROBLEM_CODES.assistantUnavailable, "Sebagian percakapan belum bisa dibuka, karena kuncinya belum dipasang di server.");
      throw error;
    }
  }

  private requireCiphers() {
    if (this.options.ciphers === undefined) throw new ApiError(PROBLEM_CODES.assistantUnavailable, "Assistant belum aktif. Isi JOURNAL_ENCRYPTION_KEYS di server dulu, karena percakapan disimpan terenkripsi.");
    return this.options.ciphers;
  }
}

export type AssistantOperations = Pick<AssistantService, "getOptions" | "start" | "ask" | "list" | "get" | "getMessage" | "listEvents" | "cancel" | "delete">;
