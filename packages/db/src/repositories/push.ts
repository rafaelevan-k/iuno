import { and, asc, eq, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { notificationSettings, pushSubscriptions } from "../schema/core.js";
import { withLockedUserTransaction, withUserTransaction, type UserTransactionContext } from "../transaction.js";

export type NotificationSettingsRow = typeof notificationSettings.$inferSelect;
export type NotificationSettingsRecord = Pick<NotificationSettingsRow, "push" | "quietStart" | "quietEnd">;

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type PushSubscriptionRecord = Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">;

export class NotificationSettingsRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while no other change to these settings can run. */
  withSettingsTransaction<Result>({ traceId }: { traceId: string }, work: (settings: NotificationSettingsRepository) => Promise<Result>): Promise<Result> {
    return withLockedUserTransaction(this.db, { userId: this.ownerUserId, actorType: "user", traceId }, "notification-settings", (transaction) =>
      work(new NotificationSettingsRepository(transaction, this.ownerUserId)));
  }

  /** Nothing until the user changes a setting for the first time. */
  async get(): Promise<NotificationSettingsRow | undefined> {
    const [settings] = await this.db.select().from(notificationSettings).where(eq(notificationSettings.userId, this.ownerUserId));
    return settings;
  }

  async save(record: NotificationSettingsRecord): Promise<NotificationSettingsRow> {
    const [saved] = await this.db
      .insert(notificationSettings)
      .values({ ...record, userId: this.ownerUserId })
      .onConflictDoUpdate({ target: notificationSettings.userId, set: { ...record, version: sql`${notificationSettings.version} + 1` } })
      .returning();
    if (saved === undefined) throw new Error("The notification settings were not returned");
    return saved;
  }
}

export class PushSubscriptionRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** The oldest first. */
  async list(): Promise<PushSubscriptionRow[]> {
    return this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, this.ownerUserId)).orderBy(asc(pushSubscriptions.createdAt), asc(pushSubscriptions.id));
  }

  /** A browser that somebody else used before is theirs no longer. */
  async save(record: PushSubscriptionRecord, context: Pick<UserTransactionContext, "traceId">): Promise<PushSubscriptionRow> {
    return this.change({ ...context, actorType: "user" }, async (transaction) => {
      await transaction.execute(sql`select public.iuno_release_push_endpoint(${record.endpoint}, ${this.ownerUserId})`);
      const [saved] = await transaction
        .insert(pushSubscriptions)
        .values({ ...record, userId: this.ownerUserId })
        .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: record })
        .returning();
      if (saved === undefined) throw new Error("The push subscription was not returned");
      return saved;
    });
  }

  async remove(id: string, context: Pick<UserTransactionContext, "traceId" | "actorType">): Promise<void> {
    await this.change(context, (transaction) => transaction.delete(pushSubscriptions).where(this.isOwn(id)));
  }

  async markSent(id: string): Promise<void> {
    await this.db.update(pushSubscriptions).set({ lastSentAt: sql`now()` }).where(this.isOwn(id));
  }

  private change<Result>(context: Pick<UserTransactionContext, "traceId" | "actorType">, work: (transaction: IunoDatabase) => Promise<Result>): Promise<Result> {
    return withUserTransaction(this.db, { userId: this.ownerUserId, ...context }, work);
  }

  private isOwn(id: string) {
    return and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, this.ownerUserId));
  }
}
