import { eq, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { onboardingProgress } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";

export type OnboardingProgressRow = typeof onboardingProgress.$inferSelect;

/** Where the user left the onboarding. What is done follows from the data itself. */
export class OnboardingRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  withOnboardingTransaction<Result>(
    context: { traceId: string },
    work: (onboarding: OnboardingRepository) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "onboarding",
      (transaction) => work(new OnboardingRepository(transaction, this.ownerUserId)),
    );
  }

  async get(): Promise<OnboardingProgressRow | undefined> {
    const [progress] = await this.db
      .select()
      .from(onboardingProgress)
      .where(eq(onboardingProgress.userId, this.ownerUserId))
      .limit(1);
    return progress;
  }

  /** A completed onboarding stays completed. */
  async save(change: { currentStep: string; completed: boolean }): Promise<OnboardingProgressRow> {
    const completedAt = change.completed ? sql`now()` : sql`null`;
    const [saved] = await this.db
      .insert(onboardingProgress)
      .values({ userId: this.ownerUserId, currentStep: change.currentStep, completedAt })
      .onConflictDoUpdate({
        target: onboardingProgress.userId,
        set: {
          currentStep: change.currentStep,
          completedAt: sql`coalesce(${onboardingProgress.completedAt}, ${completedAt})`,
          version: sql`${onboardingProgress.version} + 1`,
        },
      })
      .returning();
    if (saved === undefined) throw new Error("The onboarding progress was not returned");
    return saved;
  }
}
