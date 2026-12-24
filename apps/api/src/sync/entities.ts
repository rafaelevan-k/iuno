import type { JournalEntry, ReplacePortfolioTransaction, WriteJournalEntry } from "@iuno/contracts";
import { JournalRepository, PortfolioRepository, type IunoDatabase } from "@iuno/db";
import type { PriceMaxAge } from "@iuno/domain/prices";
import { mergeChange } from "@iuno/domain/sync";

import { canonicalJson } from "../canonical-json.js";
import { etagOf } from "../http/etag.js";
import type { MutationContext } from "../http/idempotency.js";
import type { JournalCipher } from "../journal/cipher.js";
import { JournalService } from "../journal/service.js";
import { PortfolioService } from "../portfolio/service.js";

type Stored = { id: string; version: number };
export type Combined<Data> = {
  data: Data;
  /** Nothing is left to change on the server. */
  isStored: boolean;
  /** Nothing from elsewhere was added to what the device sent. */
  isAsSent: boolean;
};

/**
 * What the operations of a device do with one kind of data. Every change goes
 * through the service that the ordinary routes use, so the same rules apply.
 */
export type SyncedEntity<Data> = {
  /** Undefined when there is nothing under this ID, `live: false` when it is deleted. */
  find: (id: string) => Promise<{ version: number; live: boolean } | undefined>;
  create: (id: string, data: Data, context: MutationContext) => Promise<Stored>;
  replace: (id: string, version: number, data: Data, context: MutationContext) => Promise<Stored>;
  remove: (id: string, version: number, context: MutationContext) => Promise<void>;
  /** Stores what was deleted again, because the user wants to keep it. */
  bringBack: (id: string, data: Data, context: MutationContext) => Promise<Stored>;
  /** Joins what the device and the server changed. Null when the user has to choose. */
  combine: (id: string, base: Data, device: Data) => Promise<Combined<Data> | null>;
};

const storedOf = ({ id, version }: Stored): Stored => ({ id, version });

/** A transaction is never put together from two versions: each stands for something that really happened. */
export function syncedLedger(db: IunoDatabase, userId: string, priceMaxAge: PriceMaxAge): SyncedEntity<ReplacePortfolioTransaction> {
  const repository = new PortfolioRepository(db, userId);
  const service = new PortfolioService(repository, priceMaxAge);
  return {
    async find(id) {
      const row = await repository.getTransaction(id);
      return row === null ? undefined : { version: row.version, live: row.voidedAt === null };
    },
    create: async (id, data, context) => storedOf((await service.createTransaction(data, context, id)).transaction),
    replace: async (id, version, data, context) => storedOf(await service.replaceTransaction(id, data, { ...context, ifMatch: etagOf({ version }) })),
    remove: (id, version, context) => service.voidTransaction(id, { ...context, ifMatch: etagOf({ version }) }),
    // A cancellation stays in the history, so what the user keeps is a new entry.
    bringBack: async (_id, data, context) => storedOf((await service.createTransaction(data, context)).transaction),
    combine: async (id, _base, device) => await service.isAlready(id, device) ? { data: device, isStored: true, isAsSent: true } : null,
  };
}

const fieldsOf = ({ thesis, expectation, emotion, reviewOn, instrument, transaction, recommendation, aiAllowed }: JournalEntry): WriteJournalEntry => ({
  thesis,
  expectation,
  emotion,
  reviewOn,
  instrumentId: instrument?.id ?? null,
  transactionId: transaction?.id ?? null,
  recommendationId: recommendation?.id ?? null,
  aiAllowed,
});
const isSame = (one: WriteJournalEntry, other: WriteJournalEntry) => canonicalJson(one) === canonicalJson(other);

export function syncedJournal(db: IunoDatabase, userId: string, cipher: JournalCipher | undefined): SyncedEntity<WriteJournalEntry> {
  const repository = new JournalRepository(db, userId);
  const service = new JournalService(repository, cipher);
  const replace = (id: string, version: number, data: WriteJournalEntry, context: MutationContext) => service.replace(id, data, { ...context, ifMatch: etagOf({ version }) });
  return {
    async find(id) {
      const row = await repository.findRow(id);
      return row && { version: row.version, live: row.deletedAt === null };
    },
    create: (id, data, context) => service.create(data, context, id),
    replace,
    remove: (id, version, context) => service.remove(id, { ...context, ifMatch: etagOf({ version }) }),
    async bringBack(id, data, context) {
      if (await repository.findRow(id) === undefined) return service.create(data, context, id);
      const { version } = await service.restore(id, context);
      return replace(id, version, data, context);
    },
    async combine(id, base, device) {
      const server = fieldsOf(await service.get(id));
      const { merged, disputed } = mergeChange({ base, device, server });
      return disputed.length > 0 ? null : { data: merged, isStored: isSame(merged, server), isAsSent: isSame(merged, device) };
    },
  };
}

