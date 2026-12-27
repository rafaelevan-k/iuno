import type { JournalKey } from "@iuno/config";
import { DataExportRepository, PortfolioRepository, readAtOneMoment, readUserData, type AssistantMessageRow, type ExportedEntity, type IunoDatabase, type JournalEntryRow, type OutcomeReviewRow, type SyncOperationRow } from "@iuno/db";
import { strToU8, zipSync } from "fflate";

import { AssistantCipher } from "../assistant/cipher.js";
import { JobError, type JobFailure } from "../jobs/job.js";
import { JournalCipher } from "../journal/cipher.js";
import { ReviewCipher } from "../reviews/cipher.js";
import { SyncCipher } from "../sync/cipher.js";
import { ExportCipher } from "./cipher.js";
import { createExportFiles } from "./files.js";

/** Small enough for one statement, and for the memory of the request that hands it out. */
const PART_BYTES = 1_024 * 1_024;

type Work = { exportId: string; userId: string; traceId: string };

/** Makes what a user wrote readable again. A table with encrypted texts that is not here would leave them unreadable. */
function createOpener(keys: readonly JournalKey[]): (entity: ExportedEntity) => ExportedEntity {
  const [journal, assistant, review, sync] = [new JournalCipher(keys), new AssistantCipher(keys), new ReviewCipher(keys), new SyncCipher(keys)];
  const openers: Record<string, (row: never) => object> = {
    journal_entries: (row: JournalEntryRow) => journal.open(row),
    assistant_messages: (row: AssistantMessageRow) => ({
      question: assistant.open(row, "question", row.question),
      sent: row.sent && assistant.open(row, "sent", row.sent),
      answer: row.answer && assistant.open(row, "answer", row.answer),
    }),
    outcome_reviews: ({ lesson, keyVersion, ...row }: OutcomeReviewRow) => ({ lesson: lesson === null || keyVersion === null ? null : review.open({ ...row, lesson, keyVersion }) }),
    sync_operations: (row: SyncOperationRow) => ({ payload: sync.open(row) }),
  };
  return (entity) => {
    const open = openers[entity.name];
    if (open === undefined) return entity;
    return {
      ...entity,
      columns: entity.columns.filter(({ name }) => name !== "keyVersion"),
      rows: entity.rows.map((row) => {
        const { keyVersion, ...rest } = row;
        void keyVersion;
        return { ...rest, ...open(row as never) };
      }),
    };
  };
}

/** Puts everything about a user in one encrypted file. Doing it twice stores it once. */
export async function createDataExport(db: IunoDatabase, { exportId, userId, traceId }: Work, { journalKeys, signal }: { journalKeys: readonly JournalKey[] | undefined; signal: AbortSignal }): Promise<void> {
  if (journalKeys === undefined) throw new JobError("NO_ENCRYPTION_KEY", { retry: false });
  const exports = new DataExportRepository(db, userId);
  // Whoever asked may have signed out meanwhile.
  if ((await exports.find(exportId))?.status !== "queued") return;

  const { entities, ledger, catalog } = await readAtOneMoment(db, async (transaction) => {
    const portfolio = new PortfolioRepository(transaction, userId);
    return { entities: await readUserData(transaction, userId), ledger: await portfolio.listActiveLedger(), catalog: await portfolio.listInstruments() };
  });
  const files = createExportFiles({ entities: entities.map(createOpener(journalKeys)), ledger, catalog, exportedAt: new Date() });
  signal.throwIfAborted();
  const archive = zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])));

  const cipher = new ExportCipher(journalKeys);
  const parts = Array.from({ length: Math.ceil(archive.length / PART_BYTES) }, (_, number) =>
    cipher.seal({ userId, exportId, number }, archive.subarray(number * PART_BYTES, (number + 1) * PART_BYTES)));
  signal.throwIfAborted();
  await exports.complete(exportId, { parts, sizeBytes: archive.length, keyVersion: cipher.keyVersion }, { traceId });
}

export async function reportFailedExport(db: IunoDatabase, { exportId, userId, traceId }: Work, { willRetry }: Pick<JobFailure, "willRetry">): Promise<void> {
  if (!willRetry) await new DataExportRepository(db, userId).fail(exportId, { traceId });
}
