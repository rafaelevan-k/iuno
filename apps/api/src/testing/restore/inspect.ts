import { type JournalKey } from "@iuno/config";
import { PortfolioRepository, type IunoDatabase } from "@iuno/db";
import { journalEntries, recommendationRequests, recommendations, users } from "@iuno/db/schema";
import { eq } from "drizzle-orm";

import { JournalCipher } from "../../journal/cipher.js";
import { PortfolioService } from "../../portfolio/service.js";
import { reconstruct } from "../../recommendations/reconstruct.js";

export type Inspection = {
  portfolio: Awaited<ReturnType<PortfolioService["getSummary"]>>;
  /** Decided again on what was stored; `different` names those that came out in another way. */
  recommendations: { count: number; different: string[] };
  /** Undefined without a key to try. */
  journal: { count: number; unreadable: number } | undefined;
};

/** Calculates what matters most to each user from what the database holds. */
export async function inspect(db: IunoDatabase, journalKeys: readonly JournalKey[] | undefined): Promise<Record<string, Inspection>> {
  const cipher = journalKeys && new JournalCipher(journalKeys);
  const inspections: Record<string, Inspection> = {};
  for (const { id: userId } of await db.select({ id: users.id }).from(users).orderBy(users.id)) {
    const decided = await db.select({ id: recommendations.id }).from(recommendations).innerJoin(recommendationRequests, eq(recommendationRequests.id, recommendations.recommendationRequestId)).where(eq(recommendationRequests.userId, userId)).orderBy(recommendations.id);
    const different: string[] = [];
    for (const { id } of decided) {
      const again = await reconstruct(db, userId, id).catch(() => undefined);
      if (!again?.matches) different.push(id);
    }
    const entries = cipher && await db.select().from(journalEntries).where(eq(journalEntries.userId, userId));
    const canOpen = (entry: typeof journalEntries.$inferSelect) => {
      try {
        cipher?.open(entry);
        return true;
      } catch {
        return false;
      }
    };
    inspections[userId] = {
      portfolio: await new PortfolioService(new PortfolioRepository(db, userId)).getSummary(),
      recommendations: { count: decided.length, different },
      journal: entries && { count: entries.length, unreadable: entries.filter((entry) => !canOpen(entry)).length },
    };
  }
  return inspections;
}
