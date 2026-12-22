import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { instruments, userSettings } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";

export type UserSettingsRow = typeof userSettings.$inferSelect;

export type UserSettingsRecord = Omit<
  UserSettingsRow,
  "id" | "userId" | "version" | "createdAt" | "updatedAt"
>;

export class UserSettingsRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Runs a check-then-write while no other change to these settings can run. */
  withSettingsTransaction<Result>(
    context: { traceId: string },
    work: (settings: UserSettingsRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "settings",
      (transaction) => work(new UserSettingsRepository(transaction, this.ownerUserId)),
    );
  }

  /** Nothing until the user changes a setting for the first time. */
  async get(): Promise<UserSettingsRow | undefined> {
    const [settings] = await this.db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, this.ownerUserId))
      .limit(1);
    return settings;
  }

  async save(record: UserSettingsRecord): Promise<UserSettingsRow> {
    const [saved] = await this.db
      .insert(userSettings)
      .values({ ...record, userId: this.ownerUserId })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { ...record, version: sql`${userSettings.version} + 1` },
      })
      .returning();
    if (saved === undefined) throw new Error("The settings were not returned");
    return saved;
  }

  async findKnownInstruments(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select({ id: instruments.id }).from(instruments).where(and(inArray(instruments.id, ids), isNull(instruments.mergedIntoId)));
    return rows.map(({ id }) => id);
  }
}
