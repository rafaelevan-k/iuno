import { asc, eq } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { recommendationPolicyVersions } from "../schema/core.js";

export type RecommendationPolicyRow = typeof recommendationPolicyVersions.$inferSelect;
export type RecommendationPolicyRecord = Omit<RecommendationPolicyRow, "id" | "isActive" | "createdAt">;

/** How candidates are judged. It is the same for everybody, so there is no owner. */
export class RecommendationPolicyRepository {
  constructor(private readonly db: IunoDatabase) {}

  async findActive(): Promise<RecommendationPolicyRow | undefined> {
    const [row] = await this.db.select().from(recommendationPolicyVersions).where(eq(recommendationPolicyVersions.isActive, true)).limit(1);
    return row;
  }

  async find(version: string): Promise<RecommendationPolicyRow | undefined> {
    const [row] = await this.db.select().from(recommendationPolicyVersions).where(eq(recommendationPolicyVersions.version, version)).limit(1);
    return row;
  }

  /** Oldest first. */
  async list(): Promise<RecommendationPolicyRow[]> {
    return this.db.select().from(recommendationPolicyVersions).orderBy(asc(recommendationPolicyVersions.createdAt), asc(recommendationPolicyVersions.version));
  }

  /** Adds a version that is not used until `activate`. The database refuses a name that is taken. */
  async add(record: RecommendationPolicyRecord): Promise<RecommendationPolicyRow> {
    const [row] = await this.db.insert(recommendationPolicyVersions).values({ ...record, isActive: false }).returning();
    if (row === undefined) throw new Error("The policy was not returned");
    return row;
  }

  /** Makes this the only active version. Nothing changes when it does not exist. */
  async activate(version: string): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [found] = await transaction.select({ id: recommendationPolicyVersions.id }).from(recommendationPolicyVersions).where(eq(recommendationPolicyVersions.version, version)).limit(1);
      if (found === undefined) return false;
      await transaction.update(recommendationPolicyVersions).set({ isActive: false }).where(eq(recommendationPolicyVersions.isActive, true));
      await transaction.update(recommendationPolicyVersions).set({ isActive: true }).where(eq(recommendationPolicyVersions.id, found.id));
      return true;
    });
  }
}
