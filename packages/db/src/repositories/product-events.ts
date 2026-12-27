import { sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { productEvents } from "../schema/core.js";

export type NewProductEvent = { name: string; subjectId: string; durationMs?: number | undefined };

/** Long enough to compare with the year before. */
const KEPT_DAYS = 400;

export class ProductEventRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly userId: string,
  ) {}

  /** Only the first time for the same subject counts. */
  async add(event: NewProductEvent): Promise<void> {
    await this.db.insert(productEvents).values({ ...event, userId: this.userId })
      .onConflictDoNothing({ target: [productEvents.userId, productEvents.name, productEvents.subjectId] });
  }
}

export async function deleteOldProductEvents(db: IunoDatabase): Promise<number> {
  const deleted = await db.delete(productEvents).where(sql`${productEvents.occurredAt} < now() - make_interval(days => ${KEPT_DAYS})`).returning({ id: productEvents.id });
  return deleted.length;
}
