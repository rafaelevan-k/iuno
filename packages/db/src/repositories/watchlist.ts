import { and, asc, count, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { alerts, notifications, watchlistItems } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { findActiveCorporateActions } from "./corporate-action-queries.js";
import { InstrumentRepository } from "./instruments.js";
import { JobRepository } from "./jobs.js";

export type WatchlistItemRow = typeof watchlistItems.$inferSelect;
export type WatchlistItemRecord = Pick<WatchlistItemRow, "reason" | "note" | "targetDirection" | "targetPrice" | "targetSetAt" | "targetYield" | "reviewOn">;

export type AlertRow = typeof alerts.$inferSelect;
export type AlertRecord = Omit<AlertRow, "id" | "userId">;

export type NotificationRow = typeof notifications.$inferSelect;
export type NotificationRecord = Pick<NotificationRow, "type" | "title" | "message" | "instrumentId" | "createdAt">;
/** Place of a notification in the list, which is ordered by these two values. */
export type NotificationPosition = { createdAt: Date; id: string };

/** The job that sends a notification to the devices of its user. */
export const PUSH_NOTIFICATION = "push_notification";

/** Whose alerts have to be checked. */
export async function listWatchingUserIds(db: IunoDatabase): Promise<string[]> {
  const rows = await db.selectDistinct({ id: watchlistItems.userId }).from(watchlistItems).orderBy(asc(watchlistItems.userId));
  return rows.map(({ id }) => id);
}

export class WatchlistRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while nothing else changes this watchlist or its alerts. */
  withWatchlistTransaction<Result>(
    context: { traceId: string; actorType?: "user" | "system" },
    work: (repositories: { watchlist: WatchlistRepository; catalog: InstrumentRepository; notifications: NotificationRepository }) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", ...context },
      "watchlist",
      (transaction) => work({
        watchlist: new WatchlistRepository(transaction, this.ownerUserId),
        catalog: new InstrumentRepository(transaction, this.ownerUserId),
        notifications: new NotificationRepository(transaction, this.ownerUserId),
      }),
    );
  }

  /** In no particular order. */
  async list(): Promise<WatchlistItemRow[]> {
    return this.db.select().from(watchlistItems).where(eq(watchlistItems.userId, this.ownerUserId));
  }

  async get(id: string): Promise<WatchlistItemRow | undefined> {
    const [item] = await this.db.select().from(watchlistItems).where(this.isOwn(id)).limit(1);
    return item;
  }

  async create(record: WatchlistItemRecord & { instrumentId: string }): Promise<WatchlistItemRow> {
    const [created] = await this.db.insert(watchlistItems).values({ ...record, userId: this.ownerUserId }).returning();
    if (created === undefined) throw new Error("The watchlist item was not returned");
    return created;
  }

  async replace(id: string, record: WatchlistItemRecord): Promise<WatchlistItemRow | undefined> {
    const [updated] = await this.db
      .update(watchlistItems)
      .set({ ...record, version: sql`${watchlistItems.version} + 1` })
      .where(this.isOwn(id))
      .returning();
    return updated;
  }

  async remove(id: string): Promise<void> {
    await this.db.delete(watchlistItems).where(this.isOwn(id));
  }

  /** Those of instruments that are no longer watched included. */
  async listAlerts(): Promise<AlertRow[]> {
    return this.db.select().from(alerts).where(eq(alerts.userId, this.ownerUserId));
  }

  async saveAlert({ instrumentId, type, ...state }: AlertRecord): Promise<void> {
    await this.db
      .insert(alerts)
      .values({ ...state, instrumentId, type, userId: this.ownerUserId })
      .onConflictDoUpdate({ target: [alerts.userId, alerts.instrumentId, alerts.type], set: state });
  }

  /** Splits and the like of these instruments. */
  listCorporateActions(instrumentIds: string[]) {
    return findActiveCorporateActions(this.db, instrumentIds);
  }

  private isOwn(id: string) {
    return and(eq(watchlistItems.id, id), eq(watchlistItems.userId, this.ownerUserId));
  }
}

export class NotificationRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** The job that tells the devices is stored with it, so neither exists without the other. Call this in a transaction. */
  async add(record: NotificationRecord): Promise<void> {
    const [added] = await this.db.insert(notifications).values({ ...record, userId: this.ownerUserId }).returning({ id: notifications.id });
    if (added === undefined) throw new Error("The notification was not returned");
    await new JobRepository(this.db).enqueue({ type: PUSH_NOTIFICATION, payload: { notificationId: added.id }, userId: this.ownerUserId, maxAttempts: 5 });
  }

  async get(id: string): Promise<NotificationRow | undefined> {
    const [notification] = await this.db.select().from(notifications).where(and(eq(notifications.id, id), eq(notifications.userId, this.ownerUserId)));
    return notification;
  }

  /** The newest first. */
  async list({ unreadOnly, after, limit }: { unreadOnly: boolean; after?: NotificationPosition | undefined; limit: number }): Promise<NotificationRow[]> {
    return this.db
      .select()
      .from(notifications)
      .where(and(
        eq(notifications.userId, this.ownerUserId),
        unreadOnly ? isNull(notifications.readAt) : undefined,
        after && sql`(${notifications.createdAt}, ${notifications.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
      ))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit);
  }

  async countUnread(): Promise<number> {
    const [row] = await this.db
      .select({ count: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, this.ownerUserId), isNull(notifications.readAt)));
    return row?.count ?? 0;
  }

  /** One that was read before keeps the moment at which that happened. */
  async markRead(which: { ids: string[] } | { through: Date }): Promise<void> {
    await this.db
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(and(
        eq(notifications.userId, this.ownerUserId),
        isNull(notifications.readAt),
        "ids" in which ? inArray(notifications.id, which.ids) : lte(notifications.createdAt, which.through),
      ));
  }
}
