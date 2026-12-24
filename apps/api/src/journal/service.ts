import { randomUUID } from "node:crypto";

import {
  EmotionSchema,
  PROBLEM_CODES,
  type AssetClass,
  type JournalEntry,
  type JournalPage,
  type JournalQuery,
  type JournalReceipt,
  type WriteJournalEntry,
} from "@iuno/contracts";
import type { JournalEntryDetailRow, JournalEntryRecord, JournalEntryRow, JournalPosition, JournalRepository } from "@iuno/db";
import { z } from "zod";

import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import { assertIfMatch } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import { jakartaDateOf, startOfJakartaDate } from "../jakarta-time.js";
import { moneyFromMinor, moneyToMinor } from "../portfolio/amounts.js";
import { MissingKeyError } from "../text-cipher.js";
import type { JournalCipher, OpenTexts } from "./cipher.js";

/** How many entries are read at a time while looking for a text that the database cannot search. */
const SEARCH_STEP = 500;

const PositionSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);

function readCursor(cursor: string): JournalPosition {
  const position = PositionSchema.safeParse(decodeCursor(cursor));
  if (!position.success) throw new ApiError(PROBLEM_CODES.invalidCursor);
  const [createdAt, id] = position.data;
  return { createdAt: new Date(createdAt), id };
}

const notFound = () => new ApiError(PROBLEM_CODES.resourceNotFound, "Catatan jurnal tidak ditemukan.");
const invalid = (field: keyof WriteJournalEntry, message: string) => new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["body", field], code: "custom", message }]);
const receiptOf = ({ id, version }: JournalEntryRow): JournalReceipt => ({ id, version });

const toEntry = (row: JournalEntryDetailRow, { thesis, expectation, emotion }: OpenTexts): JournalEntry => ({
  id: row.id,
  version: row.version,
  thesis,
  expectation,
  emotion: EmotionSchema.nullable().parse(emotion),
  reviewOn: row.reviewAt === null ? null : jakartaDateOf(row.reviewAt),
  instrument: row.instrument && { ...row.instrument, assetClass: row.instrument.assetClass as AssetClass },
  transaction: row.transaction && {
    id: row.transaction.id,
    type: row.transaction.type as NonNullable<JournalEntry["transaction"]>["type"],
    grossAmount: moneyFromMinor(moneyToMinor(row.transaction.grossAmount)),
    occurredAt: row.transaction.occurredAt.toISOString(),
  },
  recommendation: row.recommendation && {
    id: row.recommendation.id,
    action: row.recommendation.action as NonNullable<JournalEntry["recommendation"]>["action"],
    summary: row.recommendation.summary,
    createdAt: row.recommendation.createdAt.toISOString(),
  },
  aiAllowed: row.aiProcessingConsent,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export class JournalService {
  /** Without a cipher there is no journal; it is never stored readable instead. */
  constructor(
    private readonly journal: JournalRepository,
    private readonly cipher: JournalCipher | undefined,
  ) {}

  async list({ search, emotion, review, cursor, limit, ...links }: JournalQuery): Promise<JournalPage> {
    const part = search?.toLocaleLowerCase("id");
    const matches = (texts: OpenTexts) =>
      (emotion === undefined || texts.emotion === emotion) &&
      (part === undefined || [texts.thesis, texts.expectation].some((text) => text?.toLocaleLowerCase("id").includes(part)));
    // One more than asked for tells whether another page follows.
    const step = part === undefined && emotion === undefined ? limit + 1 : SEARCH_STEP;
    const reviewBy = review === "due" ? new Date() : undefined;
    const found: JournalEntry[] = [];
    let after = cursor === undefined ? undefined : readCursor(cursor);
    this.requireCipher();
    for (;;) {
      const rows = await this.journal.list({ ...links, reviewBy, after, limit: step });
      for (const row of rows) {
        const texts = this.open(row);
        if (matches(texts)) found.push(toEntry(row, texts));
      }
      after = rows.at(-1);
      if (rows.length < step || found.length > limit) break;
    }
    const items = found.slice(0, limit);
    const last = found.length > limit ? items.at(-1) : undefined;
    return { items, pageInfo: { nextCursor: last === undefined ? null : encodeCursor([last.createdAt, last.id]), hasNextPage: last !== undefined } };
  }

  async get(id: string): Promise<JournalEntry> {
    this.requireCipher();
    const row = await this.journal.get(id);
    if (row === undefined) throw notFound();
    return toEntry(row, this.open(row));
  }

  /** Those of these entries that are not deleted, in no particular order. */
  async listByIds(ids: string[]): Promise<JournalEntry[]> {
    return (await this.journal.listByIds(ids)).map((row) => toEntry(row, this.open(row)));
  }

  /** A device that was offline has chosen the ID already. */
  async create(input: WriteJournalEntry, context: MutationContext, id: string = randomUUID()): Promise<JournalReceipt> {
    return this.journal.withJournalTransaction(context, async (journal) => receiptOf(await journal.create(id, await this.toRecord(journal, id, input))));
  }

  async replace(id: string, input: WriteJournalEntry, context: MutationContext): Promise<JournalReceipt> {
    return this.journal.withJournalTransaction(context, async (journal) => {
      const existing = await journal.findRow(id);
      if (existing === undefined || existing.deletedAt !== null) throw notFound();
      assertIfMatch(context.ifMatch, existing);
      return receiptOf(await journal.change(id, await this.toRecord(journal, id, input)));
    });
  }

  async remove(id: string, context: MutationContext): Promise<void> {
    await this.journal.withJournalTransaction(context, async (journal) => {
      const existing = await journal.findRow(id);
      if (existing === undefined) throw notFound();
      if (existing.deletedAt !== null) return;
      assertIfMatch(context.ifMatch, existing);
      await journal.change(id, { deletedAt: new Date() });
    });
  }

  async restore(id: string, context: MutationContext): Promise<JournalReceipt> {
    return this.journal.withJournalTransaction(context, async (journal) => {
      const existing = await journal.findRow(id);
      if (existing === undefined) throw notFound();
      return receiptOf(existing.deletedAt === null ? existing : await journal.change(id, { deletedAt: null }));
    });
  }

  private async toRecord(journal: JournalRepository, id: string, input: WriteJournalEntry): Promise<JournalEntryRecord> {
    const cipher = this.requireCipher();
    const instrumentId = input.instrumentId === null ? null : await journal.findInstrumentId(input.instrumentId);
    if (instrumentId === undefined) throw invalid("instrumentId", "Instrumen ini tidak ditemukan.");
    if (input.transactionId !== null && !await journal.ownsTransaction(input.transactionId)) throw invalid("transactionId", "Transaksi ini tidak ditemukan.");
    if (input.recommendationId !== null && !await journal.ownsRecommendation(input.recommendationId)) throw invalid("recommendationId", "Rekomendasi ini tidak ditemukan.");
    return {
      ...cipher.seal({ id, userId: journal.ownerUserId }, input),
      reviewAt: input.reviewOn === null ? null : startOfJakartaDate(input.reviewOn),
      instrumentId,
      transactionId: input.transactionId,
      recommendationId: input.recommendationId,
      aiProcessingConsent: input.aiAllowed,
    };
  }

  private open(row: JournalEntryRow): OpenTexts {
    try {
      return this.requireCipher().open(row);
    } catch (error) {
      if (error instanceof MissingKeyError) throw new ApiError(PROBLEM_CODES.journalUnavailable, "Sebagian jurnal belum bisa dibuka, karena kuncinya belum dipasang di server.");
      throw error;
    }
  }

  private requireCipher(): JournalCipher {
    if (this.cipher === undefined) throw new ApiError(PROBLEM_CODES.journalUnavailable, "Jurnal belum aktif. Isi JOURNAL_ENCRYPTION_KEYS di server dulu.");
    return this.cipher;
  }
}

export type JournalOperations = Pick<JournalService, "list" | "get" | "create" | "replace" | "remove" | "restore">;
