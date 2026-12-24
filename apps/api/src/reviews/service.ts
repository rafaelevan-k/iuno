import {
  PROBLEM_CODES,
  ProcessCheckSchema,
  ThesisStatusSchema,
  TradeOutcomeSchema,
  type CompleteOutcomeReview,
  type DecisionQuality,
  type OutcomeReview,
  type OutcomeReviewItem,
  type OutcomeReviewPage,
  type OutcomeReviewQuery,
  type OutcomeReviewReceipt,
  type PostponeOutcomeReview,
  type ProcessCheck,
  type RecommendationAction,
  type RecommendedInstrument,
  type TradeOutcome,
} from "@iuno/contracts";
import { OutcomeReviewRepository, type IunoDatabase, type OutcomeReviewDetailRow, type OutcomeReviewListOptions, type OutcomeReviewRow } from "@iuno/db";
import { REVIEW_FORMULA_VERSION, REVIEW_RULES, scoreProcess, summarizeProcess } from "@iuno/domain/reviews";
import { z } from "zod";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import type { JournalCipher } from "../journal/cipher.js";
import { MissingKeyError } from "../text-cipher.js";
import { describeCase } from "./case.js";
import type { ReviewCipher } from "./cipher.js";

type Change = Pick<MutationContext, "traceId" | "ifMatch">;
type Ciphers = { journal: JournalCipher; review: ReviewCipher };

const DAY_MS = 86_400_000;
const OpenPositionSchema = z.tuple([z.iso.date(), z.uuid()]);
const CompletedPositionSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);
const StoredProcessSchema = z.array(ProcessCheckSchema);
const StoredOutcomesSchema = z.array(TradeOutcomeSchema);

function readCursor<Position>(schema: z.ZodType<Position>, cursor: string | undefined): Position | undefined {
  if (cursor === undefined) return undefined;
  const position = schema.safeParse(decodeCursor(cursor));
  if (!position.success) throw new ApiError(PROBLEM_CODES.invalidCursor);
  return position.data;
}

const invalid = (field: string, message: string) => new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);
const statusOf = ({ completedAt }: Pick<OutcomeReviewRow, "completedAt">) => completedAt === null ? "open" : "completed";
const receiptOf = ({ id, version, dueOn, completedAt }: OutcomeReviewRow): OutcomeReviewReceipt => ({ id, version, dueOn, status: statusOf({ completedAt }) });

function assertLater(field: string, date: string): void {
  if (date <= jakartaDateOf(new Date())) throw invalid(field, "Pilih tanggal setelah hari ini.");
}

/** Null as well while its key is not on the server; everything else about a review can be shown without it. */
function openIfPossible(open: () => string): string | null {
  try {
    return open();
  } catch (error) {
    if (error instanceof MissingKeyError) return null;
    throw error;
  }
}

/** Looking back at decisions: how they were made, and apart from that what became of them. */
export class OutcomeReviewService {
  private readonly reviews: OutcomeReviewRepository;

  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly ciphers: Ciphers | undefined,
  ) {
    this.reviews = new OutcomeReviewRepository(db, userId);
  }

  async list({ status, cursor, limit }: OutcomeReviewQuery): Promise<OutcomeReviewPage> {
    // One more than asked for tells whether another page follows.
    const rows = await this.reviews.list({ ...toListOptions(status, cursor), limit: limit + 1 });
    const shown = rows.slice(0, limit);
    const last = rows.length > limit ? shown.at(-1) : undefined;
    return {
      items: shown.map((row) => this.toItem(row)),
      pageInfo: { nextCursor: last === undefined ? null : encodeCursor([last.completedAt?.toISOString() ?? last.dueOn, last.id]), hasNextPage: last !== undefined },
    };
  }

  async get(id: string): Promise<OutcomeReview> {
    const review = await find(this.reviews, id);
    const facts = readStored(review) ?? await describeCase(this.db, this.userId, review, { now: new Date(), triggersChecked: null });
    return { ...this.toItem(review), ...facts, answers: this.toAnswers(review) };
  }

  /** Later answers replace the first ones, but what was known at that time stays as it was. */
  async complete(id: string, { thesisStatus, triggersChecked, lesson, nextReviewOn }: CompleteOutcomeReview, { traceId, ifMatch }: Change): Promise<OutcomeReviewReceipt> {
    return this.reviews.withReviewTransaction({ traceId }, async (reviews, transaction) => {
      const review = await find(reviews, id);
      assertIfMatch(ifMatch, review);
      const stored = readStored(review);
      if (nextReviewOn !== null) {
        if (stored !== null) throw invalid("nextReviewOn", "Tinjauan berikutnya hanya bisa dijadwalkan saat tinjauan ini pertama kali diisi.");
        assertLater("nextReviewOn", nextReviewOn);
      }
      const sealed = lesson === null ? { lesson, keyVersion: null } : this.requireCiphers().review.seal(review, lesson);
      const now = new Date();
      const current = await describeCase(transaction, this.userId, review, { now: review.completedAt ?? now, triggersChecked });
      const process = stored === null ? current.process : stored.process.map((known) => known.check === "triggers" ? current.process.find(({ check }) => check === "triggers")! : known);
      const completed = await reviews.complete(id, {
        ...sealed, thesisStatus, triggersChecked, process,
        completedAt: review.completedAt ?? now,
        outcomes: stored?.outcomes ?? current.outcomes,
        formulaVersion: review.formulaVersion ?? REVIEW_FORMULA_VERSION,
      });
      if (stored === null) await reviews.plan(review, nextReviewOn);
      return receiptOf(completed);
    });
  }

  async postpone(id: string, { dueOn }: PostponeOutcomeReview, { traceId, ifMatch }: Change): Promise<OutcomeReviewReceipt> {
    return this.reviews.withReviewTransaction({ traceId }, async (reviews) => {
      const review = await find(reviews, id);
      assertIfMatch(ifMatch, review);
      if (review.completedAt !== null) throw new ApiError(PROBLEM_CODES.reviewConflict, "Tinjauan ini sudah selesai, jadi tanggalnya tidak bisa dipindah lagi.");
      assertLater("dueOn", dueOn);
      if (review.dueOn === dueOn) return receiptOf(review);
      await reviews.plan(review, dueOn);
      return receiptOf(await find(reviews, id));
    });
  }

  /** Only about how decisions were made; what they returned is left out on purpose. */
  async summarize(): Promise<DecisionQuality> {
    const today = jakartaDateOf(new Date());
    const since = new Date(Date.parse(today) - REVIEW_RULES.summaryDays * DAY_MS).toISOString().slice(0, 10);
    const answers = await this.reviews.listAnswers(startOfJakartaDate(since));
    const { scored, score, checks } = summarizeProcess(answers.map(({ process }) => StoredProcessSchema.parse(process)));
    const countOf = (status: string) => answers.filter(({ thesisStatus }) => thesisStatus === status).length;
    return {
      ...await this.reviews.countOpen(today),
      since,
      completed: answers.length,
      scored,
      minimumScored: REVIEW_RULES.minimumReviews,
      score,
      checks: [...checks],
      theses: { holds: countOf("holds"), changed: countOf("changed"), broken: countOf("broken") },
    };
  }

  private toItem(review: OutcomeReviewDetailRow): OutcomeReviewItem {
    const { id, version, dueOn, completedAt, instrument, recommendation } = review;
    return {
      id,
      version,
      source: toSource(review),
      status: statusOf(review),
      dueOn,
      isDue: completedAt === null && dueOn <= jakartaDateOf(new Date()),
      completedAt: completedAt?.toISOString() ?? null,
      reasoning: this.openReasoning(review),
      instrument: instrument && { ...instrument, assetClass: instrument.assetClass as RecommendedInstrument["assetClass"] },
      recommendation: recommendation && { ...recommendation, action: recommendation.action as RecommendationAction, createdAt: recommendation.createdAt.toISOString() },
      score: scoreProcess(readStored(review)?.process ?? []),
    };
  }

  private toAnswers({ id, userId, completedAt, thesisStatus, triggersChecked, lesson, keyVersion }: OutcomeReviewDetailRow): OutcomeReview["answers"] {
    if (completedAt === null || triggersChecked === null) return null;
    const cipher = this.ciphers?.review;
    return {
      thesisStatus: ThesisStatusSchema.parse(thesisStatus),
      triggersChecked,
      lesson: lesson === null || keyVersion === null || cipher === undefined ? null : openIfPossible(() => cipher.open({ id, userId, lesson, keyVersion })),
      hasLesson: lesson !== null,
    };
  }

  private openReasoning({ entry, decision }: OutcomeReviewDetailRow): string | null {
    if (entry === null) return decision?.reason ?? null;
    const cipher = this.ciphers?.journal;
    return cipher === undefined ? null : openIfPossible(() => cipher.openThesis(entry));
  }

  private requireCiphers(): Ciphers {
    if (this.ciphers === undefined) throw new ApiError(PROBLEM_CODES.journalUnavailable, "Pelajaran belum bisa disimpan. Isi JOURNAL_ENCRYPTION_KEYS di server dulu, atau kosongkan bagian itu.");
    return this.ciphers;
  }
}

async function find(reviews: OutcomeReviewRepository, id: string): Promise<OutcomeReviewDetailRow> {
  const review = await reviews.get(id);
  if (review === undefined) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Tinjauan tidak ditemukan.");
  return review;
}

function toListOptions(status: OutcomeReviewQuery["status"], cursor: string | undefined): Omit<Extract<OutcomeReviewListOptions, { status: "open" }>, "limit"> | Omit<Extract<OutcomeReviewListOptions, { status: "completed" }>, "limit"> {
  if (status === "completed") {
    const after = readCursor(CompletedPositionSchema, cursor);
    return { status, after: after && { completedAt: new Date(after[0]), id: after[1] } };
  }
  const after = readCursor(OpenPositionSchema, cursor);
  return { status: "open", dueBy: status === "due" ? jakartaDateOf(new Date()) : undefined, after: after && { dueOn: after[0], id: after[1] } };
}

/** What was known when the review was completed; null while it is open. */
function readStored({ completedAt, process, outcomes }: OutcomeReviewRow): { process: ProcessCheck[]; outcomes: TradeOutcome[] } | null {
  return completedAt === null ? null : { process: StoredProcessSchema.parse(process), outcomes: StoredOutcomesSchema.parse(outcomes) };
}

function toSource({ entry, decision }: OutcomeReviewDetailRow): OutcomeReviewItem["source"] {
  if (entry !== null) return { type: "journal_entry", journalEntryId: entry.id, writtenOn: jakartaDateOf(entry.createdAt) };
  if (decision !== null) return { type: "decision", decisionId: decision.id, decidedOn: jakartaDateOf(decision.decidedAt) };
  throw new Error("A review always belongs to an entry or a decision");
}

export type OutcomeReviewOperations = Pick<OutcomeReviewService, "list" | "get" | "complete" | "postpone" | "summarize">;
