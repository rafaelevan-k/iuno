import { randomUUID } from "node:crypto";

import { and, asc, desc, eq, isNull } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { holdingSnapshotPositions, holdingSnapshots } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { PortfolioRepository } from "./portfolio.js";
import { PriceRepository } from "./prices.js";

export type HoldingSnapshotPositionRecord = Omit<typeof holdingSnapshotPositions.$inferInsert, "holdingSnapshotId">;

export type HoldingSnapshotRecord = Omit<typeof holdingSnapshots.$inferInsert, "id" | "userId" | "goalId" | "createdAt" | "version"> & {
  version: number;
  positions: HoldingSnapshotPositionRecord[];
};

export type LatestHoldingSnapshotRow = { id: string; asOf: Date; version: number; fingerprint: string };

/** PostgreSQL takes at most 65,535 parameters per statement. */
const INSERT_SIZE = 1_000;

/** Daily values of the whole portfolio of one user. */
export class HoldingSnapshotRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Holds the lock of the ledger, so the snapshots belong to one state of it and nobody else adds the same ones. */
  withSnapshotTransaction<Result>(
    context: { traceId: string },
    work: (repositories: { snapshots: HoldingSnapshotRepository; ledger: PortfolioRepository; prices: PriceRepository }) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "worker", traceId: context.traceId },
      "ledger",
      (transaction) => work({
        snapshots: new HoldingSnapshotRepository(transaction, this.ownerUserId),
        ledger: new PortfolioRepository(transaction, this.ownerUserId),
        prices: new PriceRepository(transaction, this.ownerUserId),
      }),
    );
  }

  /** The version that counts of every day, the earliest day first. */
  async listLatest(): Promise<LatestHoldingSnapshotRow[]> {
    return this.db
      .selectDistinctOn([holdingSnapshots.asOf], {
        id: holdingSnapshots.id,
        asOf: holdingSnapshots.asOf,
        version: holdingSnapshots.version,
        fingerprint: holdingSnapshots.fingerprint,
      })
      .from(holdingSnapshots)
      .where(and(eq(holdingSnapshots.userId, this.ownerUserId), isNull(holdingSnapshots.goalId)))
      .orderBy(asc(holdingSnapshots.asOf), desc(holdingSnapshots.version));
  }

  async add(records: readonly HoldingSnapshotRecord[]): Promise<void> {
    const rows = records.map(({ positions, ...record }) => {
      const id = randomUUID();
      return { snapshot: { ...record, id, userId: this.ownerUserId }, positions: positions.map((position) => ({ ...position, holdingSnapshotId: id })) };
    });
    const snapshots = rows.map(({ snapshot }) => snapshot);
    const positions = rows.flatMap((row) => row.positions);
    for (let start = 0; start < snapshots.length; start += INSERT_SIZE) await this.db.insert(holdingSnapshots).values(snapshots.slice(start, start + INSERT_SIZE));
    for (let start = 0; start < positions.length; start += INSERT_SIZE) await this.db.insert(holdingSnapshotPositions).values(positions.slice(start, start + INSERT_SIZE));
  }
}
