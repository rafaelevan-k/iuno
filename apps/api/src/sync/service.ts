import { createHash } from "node:crypto";

import {
  PROBLEM_CODES,
  ReplacePortfolioTransactionSchema,
  SyncOperationSchema,
  SyncOutcomeSchema,
  TransactionFieldsSchema,
  WriteJournalEntrySchema,
  type ProblemCode,
  type ResolveSyncConflict,
  type SyncBatchEnvelope,
  type SyncBatchResult,
  type SyncChange,
  type SyncChangePage,
  type SyncChangeQuery,
  type SyncCompleted,
  type SyncConflict,
  type SyncConflictList,
  type SyncConflictPreview,
  type SyncEntity,
  type SyncOperation,
  type SyncOperationResult,
  type SyncOutcome,
} from "@iuno/contracts";
import { JournalRepository, PortfolioRepository, SyncRepository, type IunoDatabase, type SyncOperationRow, type SyncPayload } from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { recordMetric, reportError } from "@iuno/telemetry/node";
import { z, type ZodType } from "zod";

import { canonicalJson } from "../canonical-json.js";
import { decodeCursor, encodeCursor } from "../http/cursor.js";
import { ApiError } from "../http/errors.js";
import type { MutationContext } from "../http/idempotency.js";
import type { JournalCipher } from "../journal/cipher.js";
import { JournalService } from "../journal/service.js";
import { moneyFromMinor, quantityFromMicros } from "../portfolio/amounts.js";
import { mapInstrument, mapTransaction } from "../portfolio/service.js";
import { valueLedger, type ValuedLedger } from "../portfolio/value-ledger.js";
import { MissingKeyError } from "../text-cipher.js";
import type { SyncCipher } from "./cipher.js";
import { syncedJournal, syncedLedger, type SyncedEntity } from "./entities.js";

const CONFLICTS_LISTED = 50;

type SentOperation = SyncBatchEnvelope["operations"][number];
type Seen = { version: number } | { operationId: string };
type Change<Data> =
  | { operation: "create"; data: Data }
  | { operation: "update"; base: Seen & { data: Data }; data: Data }
  | { operation: "delete"; base: Seen };
type Ending = { outcome: SyncOutcome; entityId: string; entityVersion: number | null };
type SyncServiceOptions = { priceMaxAge: PriceMaxAge; ciphers?: { journal: JournalCipher; sync: SyncCipher } | undefined };

/** What can succeed later without a correction by the user. */
const TEMPORARY: ReadonlySet<ProblemCode> = new Set<ProblemCode>([
  PROBLEM_CODES.journalUnavailable,
  PROBLEM_CODES.serviceUnavailable,
  PROBLEM_CODES.internalServerError,
  // Changed by another request at this very moment; the next time it is compared with that.
  PROBLEM_CODES.preconditionFailed,
]);

const PayloadSchema = z.strictObject({ data: z.unknown(), base: z.unknown() });
const PositionSchema = z.tuple([z.string().regex(/^(0|[1-9]\d{0,14})$/)]);

/** Undoes what an operation did so far, because it cannot be finished now. */
class Unfinished extends Error {
  constructor(readonly status: "conflict" | "waiting", readonly about: string) {
    super(`The operation is ${status}`);
  }
}

/** Undoes a choice that the user only wanted to see. */
class Previewed extends Error {
  constructor(readonly preview: SyncConflictPreview) {
    super("Only a preview");
  }
}

const failed = (id: string, { code, message, issues = [] }: ApiError): SyncOperationResult => ({
  id,
  status: "failed",
  code,
  message,
  // The routes speak about a body, which is the data of an operation here.
  issues: issues.map(({ path: [first, ...rest], ...issue }) => ({ ...issue, path: first === undefined ? [] : [first === "body" ? "data" : first, ...rest] })),
  retry: TEMPORARY.has(code),
});

const completed = (id: string, { outcome, entityId, entityVersion }: Ending): SyncCompleted => ({ id, status: "completed", outcome, entityId, version: entityVersion });

function resultOf({ clientOperationId, entityId, status, outcome, entityVersion }: SyncOperationRow): SyncOperationResult {
  if (entityId === null) throw new Error("An operation without the entry that it is about");
  return status === "conflict"
    ? { id: clientOperationId, status, entityId }
    : completed(clientOperationId, { outcome: SyncOutcomeSchema.parse(outcome), entityId, entityVersion });
}

function parseOperation(sent: SentOperation): SyncOperation {
  const parsed = SyncOperationSchema.safeParse(sent);
  if (parsed.success) return parsed.data;
  throw new ApiError(PROBLEM_CODES.validationError, undefined, parsed.error.issues.map(({ path, code, message }) => ({ path: path.map(String), code, message })));
}

function comparePortfolios(before: ValuedLedger, after: ValuedLedger): SyncConflictPreview {
  const heldIn = ({ positions }: ValuedLedger) => new Map(positions.map(({ instrument, holding }) => [instrument.id, { instrument, quantity: quantityFromMicros(holding.quantityMicros), costBasis: moneyFromMinor(holding.costBasisMinor) }]));
  const [held, willHold] = [heldIn(before), heldIn(after)];
  const holdings = [...new Set([...held.keys(), ...willHold.keys()])].flatMap((id) => {
    const [one, other] = [held.get(id), willHold.get(id)];
    const shown = one ?? other;
    if (shown === undefined || (one?.quantity === other?.quantity && one?.costBasis === other?.costBasis)) return [];
    return [{
      instrument: mapInstrument(shown.instrument),
      quantityBefore: one?.quantity ?? "0",
      quantityAfter: other?.quantity ?? "0",
      costBasisBefore: one?.costBasis ?? "0",
      costBasisAfter: other?.costBasis ?? "0",
    }];
  });
  return { cashBefore: moneyFromMinor(before.cashMinor), cashAfter: moneyFromMinor(after.cashMinor), holdings };
}

export class SyncService {
  private readonly sync: SyncRepository;

  constructor(
    private readonly db: IunoDatabase,
    private readonly userId: string,
    private readonly options: SyncServiceOptions,
  ) {
    this.sync = new SyncRepository(db, userId);
  }

  /** Every operation succeeds or fails by itself, and is stored together with how it ended. */
  async apply({ operations }: SyncBatchEnvelope, { traceId }: { traceId: string }): Promise<SyncBatchResult> {
    const results = new Map<string, SyncOperationResult>();
    let open = operations;
    // What was not completed may only have come too early, such as a sale before its purchase.
    for (let progress = true; progress && open.length > 0;) {
      progress = false;
      const left: SentOperation[] = [];
      for (const operation of open) {
        const result = await this.applyOne(operation, traceId);
        results.set(operation.id, result);
        if (result.status === "completed") progress = true;
        else if (result.status !== "conflict") left.push(operation);
      }
      open = left;
    }
    for (const { status } of results.values()) recordMetric("sync.change", 1, { outcome: status });
    return { results: operations.flatMap(({ id }) => results.get(id) ?? []) };
  }

  async changes({ cursor, limit }: SyncChangeQuery): Promise<SyncChangePage> {
    const position = cursor === undefined ? undefined : PositionSchema.safeParse(decodeCursor(cursor));
    if (position?.success === false) throw new ApiError(PROBLEM_CODES.invalidCursor);
    const after = Number(position?.data[0] ?? 0);
    // One more than asked for tells whether another page follows.
    return this.sync.readChanges({ after, limit: limit + 1 }, async ({ latest, changes }, db) => {
      // Only a database that was put back to an earlier state is behind a device. The device has to start again.
      if (after > latest) throw new ApiError(PROBLEM_CODES.invalidCursor);
      const listed = changes.slice(0, limit);
      const { transactions, entries } = await this.read(db, listed);
      const items = listed.map(({ entityType, entityId }): SyncChange => {
        const entity = entityType as SyncEntity;
        const transaction = transactions.get(entityId);
        const entry = entries.get(entityId);
        if (entity === "transaction" && transaction) return { change: "saved", entity, entityId, data: transaction };
        if (entity === "journal_entry" && entry) return { change: "saved", entity, entityId, data: entry };
        return { change: "deleted", entity, entityId };
      });
      return { items, cursor: encodeCursor([String(listed.at(-1)?.changeNumber ?? after)]), hasMore: changes.length > limit };
    });
  }

  async conflicts(): Promise<SyncConflictList> {
    const { rows, total } = await this.sync.listConflicts(CONFLICTS_LISTED);
    const { transactions, entries } = await this.read(this.db, rows.map(({ entityType, entityId }) => ({ entityType, entityId: String(entityId) })));
    const items = rows.map((row): SyncConflict => {
      const shared = { id: row.clientOperationId, entityId: String(row.entityId), createdAt: row.createdAt.toISOString() };
      const { data, base } = this.sent(row);
      const read = <Data>(schema: ZodType<Data>) => ({ device: schema.nullable().parse(data), base: schema.nullable().parse(base) });
      return row.entityType === "transaction"
        ? { ...shared, entity: "transaction", ...read(TransactionFieldsSchema), server: transactions.get(shared.entityId) ?? null }
        : { ...shared, entity: "journal_entry", ...read(WriteJournalEntrySchema), server: entries.get(shared.entityId) ?? null };
    });
    return { items, total };
  }

  async resolve(operationId: string, input: ResolveSyncConflict, { traceId }: { traceId: string }): Promise<SyncCompleted> {
    return this.sync.withOperation({ traceId }, async (sync, db) => {
      const row = await this.openConflict(sync, operationId);
      const context = { traceId, idempotencyKey: operationId };
      const ending = row.entityType === "transaction"
        ? await this.settle(this.ledger(db), ReplacePortfolioTransactionSchema, row, input, context)
        : await this.settle(this.journal(db), WriteJournalEntrySchema, row, input, context);
      await sync.settle(operationId, ending);
      return completed(operationId, ending);
    });
  }

  /** Goes through the same steps as the choice itself, and then takes them back. */
  async preview(operationId: string, input: ResolveSyncConflict, { traceId }: { traceId: string }): Promise<SyncConflictPreview> {
    try {
      return await this.sync.withOperation({ traceId }, async (sync, db) => {
        const row = await this.openConflict(sync, operationId);
        if (row.entityType !== "transaction") throw new ApiError(PROBLEM_CODES.validationError, "Hanya konflik transaksi yang mengubah portofolio.");
        const before = await valueLedger(new PortfolioRepository(db, this.userId), { priceMaxAge: this.options.priceMaxAge });
        await this.settle(this.ledger(db), ReplacePortfolioTransactionSchema, row, input, { traceId, idempotencyKey: operationId });
        const after = await valueLedger(new PortfolioRepository(db, this.userId), { priceMaxAge: this.options.priceMaxAge });
        throw new Previewed(comparePortfolios(before, after));
      });
    } catch (error) {
      if (error instanceof Previewed) return error.preview;
      throw error;
    }
  }

  private async openConflict(sync: SyncRepository, operationId: string): Promise<SyncOperationRow> {
    const row = await sync.find(operationId);
    if (row === undefined || row.status === "failed") throw new ApiError(PROBLEM_CODES.resourceNotFound, "Konflik ini tidak ditemukan.");
    if (row.status !== "conflict") throw new ApiError(PROBLEM_CODES.preconditionFailed, "Konflik ini sudah diselesaikan. Muat ulang untuk melihat hasilnya.");
    return row;
  }

  private async applyOne(sent: SentOperation, traceId: string): Promise<SyncOperationResult> {
    const { id, entity, entityId, operation } = sent;
    const identity = { clientOperationId: id, entityType: entity, entityId, operation, payloadHash: createHash("sha256").update(canonicalJson(sent)).digest("hex") };
    const context = { traceId, idempotencyKey: id };
    try {
      return await this.sync.withOperation(context, async (sync, transaction) => {
        const known = await sync.find(id);
        if (known !== undefined && known.status !== "failed") {
          return known.payloadHash === identity.payloadHash
            ? resultOf(known)
            : failed(id, new ApiError(PROBLEM_CODES.idempotencyConflict, "ID operasi ini sudah dipakai untuk perubahan lain."));
        }
        let kept: SyncPayload = { payload: null, keyVersion: null };
        try {
          const change = parseOperation(sent);
          kept = this.keep(change);
          // The services undo what they do not finish, so what fails leaves nothing behind but this note.
          const ending = await this.change(change, transaction, context);
          await sync.record(identity, { status: "completed", ...ending, ...kept });
          return completed(id, ending);
        } catch (error) {
          if (error instanceof Unfinished) {
            if (error.status === "waiting") return { id, status: "waiting", waitingFor: error.about };
            await sync.record(identity, { status: "conflict", entityId: error.about, ...kept });
            return { id, status: "conflict", entityId: error.about };
          }
          if (!(error instanceof ApiError)) throw error;
          await sync.record(identity, { status: "failed", errorCode: error.code });
          return failed(id, error);
        }
      });
    } catch (error) {
      // One change that Iuno cannot handle must not hold up the others. When the
      // database is what fails, so does this note, and with it the whole batch.
      reportError("sync_change_failed", error);
      await this.sync.withOperation(context, (sync) => sync.record(identity, { status: "failed", errorCode: PROBLEM_CODES.internalServerError }));
      return failed(id, new ApiError(PROBLEM_CODES.internalServerError));
    }
  }

  private change(operation: SyncOperation, db: IunoDatabase, context: MutationContext): Promise<Ending> {
    return operation.entity === "transaction"
      ? this.changeEntity(this.ledger(db), operation, operation, db, context)
      : this.changeEntity(this.journal(db), operation, operation, db, context);
  }

  private async changeEntity<Data>(
    synced: SyncedEntity<Data>,
    { entity, entityId: sentId }: Pick<SyncOperation, "entity" | "entityId">,
    change: Change<Data>,
    db: IunoDatabase,
    context: MutationContext,
  ): Promise<Ending> {
    const sync = new SyncRepository(db, this.userId);
    if (change.operation === "create") {
      if (await sync.isIdTaken(entity, sentId)) {
        const message = "ID ini sudah dipakai. Buat ID baru di perangkat.";
        throw new ApiError(PROBLEM_CODES.validationError, message, [{ path: ["entityId"], code: "custom", message }]);
      }
      const { id, version } = await synced.create(sentId, change.data, context);
      return { outcome: "applied", entityId: id, entityVersion: version };
    }

    const seen = await this.seen(sync, sentId, change.base);
    const { entityId } = seen;
    const stored = await synced.find(entityId);
    if (stored === undefined && !await sync.everHad(entity, entityId)) throw new ApiError(PROBLEM_CODES.resourceNotFound, "Data yang diubah tidak ditemukan.");

    if (change.operation === "delete") {
      if (stored?.live) {
        if (stored.version !== seen.version) throw new Unfinished("conflict", entityId);
        await synced.remove(entityId, stored.version, context);
      }
      return { outcome: "applied", entityId, entityVersion: (await synced.find(entityId))?.version ?? null };
    }

    if (!stored?.live) throw new Unfinished("conflict", entityId);
    if (stored.version === seen.version) return { outcome: "applied", entityId, entityVersion: (await synced.replace(entityId, stored.version, change.data, context)).version };
    const combined = await synced.combine(entityId, change.base.data, change.data);
    if (combined === null) throw new Unfinished("conflict", entityId);
    const { version } = combined.isStored ? stored : await synced.replace(entityId, stored.version, combined.data, context);
    return { outcome: combined.isAsSent ? "applied" : "merged", entityId, entityVersion: version };
  }

  /** The entry that the user changed, and the version they had before them. Null when the server never had that one. */
  private async seen(sync: SyncRepository, entityId: string, base: Seen): Promise<{ entityId: string; version: number | null }> {
    if ("version" in base) return { entityId, version: base.version };
    const earlier = await sync.find(base.operationId);
    if (earlier?.status !== "completed") throw new Unfinished("waiting", base.operationId);
    return { entityId: earlier.entityId ?? entityId, version: earlier.outcome === "applied" ? earlier.entityVersion : null };
  }

  private async settle<Data>(synced: SyncedEntity<Data>, schema: ZodType<Data>, row: SyncOperationRow, input: ResolveSyncConflict, context: MutationContext): Promise<Ending> {
    const entityId = String(row.entityId);
    const stored = await synced.find(entityId);
    const current = stored?.live ? stored.version : null;
    if (input.serverVersion !== current) throw new ApiError(PROBLEM_CODES.preconditionFailed, "Data ini berubah lagi di server. Muat ulang lalu pilih kembali.");
    if (input.choice === "server") return { outcome: "server_kept", entityId, entityVersion: stored?.version ?? null };

    const outcome = input.choice === "custom" ? "custom" : "applied";
    let data = schema.nullable().parse(this.sent(row).data);
    if (input.choice === "custom") {
      const parsed = schema.safeParse(input.data);
      if (!parsed.success) throw new ApiError(PROBLEM_CODES.validationError, undefined, parsed.error.issues.map(({ path, code, message }) => ({ path: ["body", "data", ...path.map(String)], code, message })));
      data = parsed.data;
    }
    if (data === null) {
      if (current !== null) await synced.remove(entityId, current, context);
      return { outcome, entityId, entityVersion: (await synced.find(entityId))?.version ?? null };
    }
    const { id, version } = current === null ? await synced.bringBack(entityId, data, context) : await synced.replace(entityId, current, data, context);
    return { outcome, entityId: id, entityVersion: version };
  }

  /** What is stored of an operation. Nobody can read what belongs to the journal without its key. */
  private keep(change: SyncOperation): SyncPayload {
    if (change.operation === "delete") return { payload: null, keyVersion: null };
    const content = { data: change.data, base: change.operation === "update" ? change.base.data : null };
    if (change.entity === "transaction") return { payload: content, keyVersion: null };
    return this.requireCiphers().sync.seal({ userId: this.userId, clientOperationId: change.id }, content);
  }

  /** What the device sent, and what it was based on. Nulls when it says that the user deleted it. */
  private sent(row: SyncOperationRow): z.infer<typeof PayloadSchema> {
    if (row.payload === null) return { data: null, base: null };
    try {
      return PayloadSchema.parse(row.keyVersion === null ? row.payload : this.requireCiphers().sync.open(row));
    } catch (error) {
      if (error instanceof MissingKeyError) throw new ApiError(PROBLEM_CODES.journalUnavailable);
      throw error;
    }
  }

  /** What is on the server of these entries, by ID, without what is deleted. */
  private async read(db: IunoDatabase, entries: readonly { entityType: string; entityId: string }[]) {
    const idsOf = (entity: SyncEntity) => entries.filter(({ entityType }) => entityType === entity).map(({ entityId }) => entityId);
    const transactions = (await new PortfolioRepository(db, this.userId).listByIds(idsOf("transaction"))).map(mapTransaction);
    const journal = await new JournalService(new JournalRepository(db, this.userId), this.options.ciphers?.journal).listByIds(idsOf("journal_entry"));
    return { transactions: new Map(transactions.map((item) => [item.id, item])), entries: new Map(journal.map((item) => [item.id, item])) };
  }

  private ledger(db: IunoDatabase) {
    return syncedLedger(db, this.userId, this.options.priceMaxAge);
  }

  private journal(db: IunoDatabase) {
    return syncedJournal(db, this.userId, this.options.ciphers?.journal);
  }

  private requireCiphers() {
    if (this.options.ciphers === undefined) throw new ApiError(PROBLEM_CODES.journalUnavailable);
    return this.options.ciphers;
  }
}

export type SyncOperations = Pick<SyncService, "apply" | "changes" | "conflicts" | "preview" | "resolve">;
