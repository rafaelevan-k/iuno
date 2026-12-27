import { z } from "zod";

import { JournalEntrySchema, WriteJournalEntrySchema } from "./decisions.js";
import {
  CreatePortfolioTransactionSchema,
  CursorPaginationQuerySchema,
  CursorTokenSchema,
  PortfolioHoldingSchema,
  PortfolioInstrumentSchema,
  PortfolioSummarySchema,
  PortfolioTransactionSchema,
  ProblemCodeSchema,
  ReplacePortfolioTransactionSchema,
  TransactionFieldsSchema,
  ValidationIssueSchema,
} from "./schemas.js";

/** Each change takes a moment by itself, and an answer should take less than a second. */
export const SYNC_BATCH_MAX = 10;

const version = z.number().int().positive();
const timestamp = z.iso.datetime({ offset: true });

/** What can be changed on a device without a connection. */
export const SyncEntitySchema = z.enum(["transaction", "journal_entry"]);
export type SyncEntity = z.infer<typeof SyncEntitySchema>;

const change = {
  /** Chosen on the device, once per change. Sending it again never applies the change again. */
  id: z.uuid(),
  /** Chosen on the device as well for what is new, so that later changes can already name it. */
  entityId: z.uuid(),
};
/**
 * What the user saw when they made the change: a version of the server, or what
 * an own earlier operation makes of it that the server has not confirmed yet.
 */
const seenVersion = { version };
const seenOperation = { operationId: z.uuid() };
const seen = z.union([z.strictObject(seenVersion), z.strictObject(seenOperation)]);
const seenWith = <Data extends z.ZodType>(data: Data) => z.union([z.strictObject({ ...seenVersion, data }), z.strictObject({ ...seenOperation, data })]);

const transaction = { ...change, entity: z.literal("transaction") };
const journalEntry = { ...change, entity: z.literal("journal_entry") };

/** One change that was made on a device. */
export const SyncOperationSchema = z.discriminatedUnion("entity", [
  z.discriminatedUnion("operation", [
    z.strictObject({ ...transaction, operation: z.literal("create"), data: CreatePortfolioTransactionSchema }),
    z.strictObject({ ...transaction, operation: z.literal("update"), base: seenWith(TransactionFieldsSchema), data: ReplacePortfolioTransactionSchema }),
    z.strictObject({ ...transaction, operation: z.literal("delete"), base: seen }),
  ]),
  z.discriminatedUnion("operation", [
    z.strictObject({ ...journalEntry, operation: z.literal("create"), data: WriteJournalEntrySchema }),
    z.strictObject({ ...journalEntry, operation: z.literal("update"), base: seenWith(WriteJournalEntrySchema), data: WriteJournalEntrySchema }),
    z.strictObject({ ...journalEntry, operation: z.literal("delete"), base: seen }),
  ]),
]);
export type SyncOperation = z.infer<typeof SyncOperationSchema>;
/** As a device writes it, before the defaults are filled in. */
export type SyncOperationInput = z.input<typeof SyncOperationSchema>;

export const SyncBatchSchema = z.strictObject({ operations: z.array(SyncOperationSchema).min(1).max(SYNC_BATCH_MAX) });
export type SyncBatch = z.input<typeof SyncBatchSchema>;

/**
 * Only what tells the operations of a batch apart. The rest is checked per
 * operation, so that one which is not valid does not hold up the others.
 */
export const SyncBatchEnvelopeSchema = z.strictObject({
  operations: z.array(z.looseObject({ ...change, entity: SyncEntitySchema, operation: z.enum(["create", "update", "delete"]) })).min(1).max(SYNC_BATCH_MAX)
    .refine((operations) => new Set(operations.map(({ id }) => id)).size === operations.length, "Every operation needs its own ID"),
});
export type SyncBatchEnvelope = z.infer<typeof SyncBatchEnvelopeSchema>;

/**
 * `applied`: stored as the device sent it. `merged`: combined with what was
 * changed elsewhere. `server_kept` and `custom`: how the user settled a conflict.
 */
export const SyncOutcomeSchema = z.enum(["applied", "merged", "server_kept", "custom"]);
export type SyncOutcome = z.infer<typeof SyncOutcomeSchema>;

const completed = z.strictObject({
  id: z.uuid(),
  status: z.literal("completed"),
  outcome: SyncOutcomeSchema,
  /** Differs from the one that was sent when the server had stored it under another ID. */
  entityId: z.uuid(),
  /** Null when nothing of it is left on the server. */
  version: version.nullable(),
});
export const SyncOperationResultSchema = z.discriminatedUnion("status", [
  completed,
  /** Nothing changed. The user decides; until then it is kept on the server. */
  z.strictObject({ id: z.uuid(), status: z.literal("conflict"), entityId: z.uuid() }),
  /** Nothing changed, and nothing is kept. The operation may be sent again under the same ID, corrected or not. */
  z.strictObject({
    id: z.uuid(),
    status: z.literal("failed"),
    code: ProblemCodeSchema,
    message: z.string(),
    /** Paths start at the operation, such as `["data", "grossAmount"]`. */
    issues: z.array(ValidationIssueSchema),
    /** The same operation can succeed later, without anything for the user to correct. */
    retry: z.boolean(),
  }),
  /** Its turn comes once the operation that it builds on is completed. Send it again then. */
  z.strictObject({ id: z.uuid(), status: z.literal("waiting"), waitingFor: z.uuid() }),
]);
export type SyncOperationResult = z.infer<typeof SyncOperationResultSchema>;
export type SyncCompleted = z.infer<typeof completed>;

/** In the order in which the operations were sent. */
export const SyncBatchResultSchema = z.strictObject({ results: z.array(SyncOperationResultSchema) });
export type SyncBatchResult = z.infer<typeof SyncBatchResultSchema>;

/** Something that is new or different on the server, or is no longer there. */
export const SyncChangeSchema = z.union([
  z.strictObject({ change: z.literal("saved"), entity: z.literal("transaction"), entityId: z.uuid(), data: PortfolioTransactionSchema }),
  z.strictObject({ change: z.literal("saved"), entity: z.literal("journal_entry"), entityId: z.uuid(), data: JournalEntrySchema }),
  z.strictObject({ change: z.literal("deleted"), entity: SyncEntitySchema, entityId: z.uuid() }),
]);
export type SyncChange = z.infer<typeof SyncChangeSchema>;

export const SyncChangeQuerySchema = CursorPaginationQuerySchema;
export type SyncChangeQuery = z.infer<typeof SyncChangeQuerySchema>;

/** What changed first comes first. Something that changed twice is only listed where it changed last. */
export const SyncChangePageSchema = z.strictObject({
  items: z.array(SyncChangeSchema),
  /** Where to go on, now or the next time. Always given, also when nothing changed. */
  cursor: CursorTokenSchema,
  hasMore: z.boolean(),
});
export type SyncChangePage = z.infer<typeof SyncChangePageSchema>;

const conflict = { id: z.uuid(), entityId: z.uuid(), createdAt: timestamp };
/** The versions between which the user has to choose. Null means that it is deleted there. */
export const SyncConflictSchema = z.discriminatedUnion("entity", [
  z.strictObject({
    ...conflict,
    entity: z.literal("transaction"),
    device: TransactionFieldsSchema.nullable(),
    /** What the device saw before. Null when it only says that the user deleted it. */
    base: TransactionFieldsSchema.nullable(),
    server: PortfolioTransactionSchema.nullable(),
  }),
  z.strictObject({
    ...conflict,
    entity: z.literal("journal_entry"),
    device: WriteJournalEntrySchema.nullable(),
    base: WriteJournalEntrySchema.nullable(),
    server: JournalEntrySchema.nullable(),
  }),
]);
export type SyncConflict = z.infer<typeof SyncConflictSchema>;

/** The oldest first. `total` also counts those that are not listed. */
export const SyncConflictListSchema = z.strictObject({ items: z.array(SyncConflictSchema), total: z.number().int().nonnegative() });
export type SyncConflictList = z.infer<typeof SyncConflictListSchema>;

export const SyncConflictParamsSchema = z.strictObject({ operationId: z.uuid() });

/** The version of the server that the user saw while choosing, or null when it was deleted there. */
const serverVersion = version.nullable();
export const ResolveSyncConflictSchema = z.discriminatedUnion("choice", [
  z.strictObject({ choice: z.literal("device"), serverVersion }),
  z.strictObject({ choice: z.literal("server"), serverVersion }),
  /** Something else than either. `data` is what a PUT on the transaction or journal entry takes. */
  z.strictObject({ choice: z.literal("custom"), serverVersion, data: z.union([ReplacePortfolioTransactionSchema, WriteJournalEntrySchema]) }),
]);
export type ResolveSyncConflict = z.infer<typeof ResolveSyncConflictSchema>;
export const SyncCompletedSchema = completed;

const { quantity, costBasis } = PortfolioHoldingSchema.shape;
const { cashBalance } = PortfolioSummarySchema.shape;
/** What a choice about a transaction would change in the portfolio. Nothing is stored. */
export const SyncConflictPreviewSchema = z.strictObject({
  cashBefore: cashBalance,
  cashAfter: cashBalance,
  /** Only what changes. An amount of nothing is "0". */
  holdings: z.array(z.strictObject({ instrument: PortfolioInstrumentSchema, quantityBefore: quantity, quantityAfter: quantity, costBasisBefore: costBasis, costBasisAfter: costBasis })),
});
export type SyncConflictPreview = z.infer<typeof SyncConflictPreviewSchema>;
