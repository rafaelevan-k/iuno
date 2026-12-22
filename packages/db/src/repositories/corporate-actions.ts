import { and, desc, eq, isNull, sql } from "drizzle-orm";

import type { IunoDatabase } from "../client.js";
import { corporateActions, instruments } from "../schema/core.js";
import { withLockedUserTransaction } from "../transaction.js";
import { selectActions, type CorporateActionRow } from "./corporate-action-queries.js";
import { PortfolioRepository } from "./portfolio.js";

export type CorporateActionRecord = Pick<CorporateActionRow,
  "instrumentId" | "type" | "effectiveDate" | "unitsBefore" | "unitsAfter" | "fractionRule" | "principalPerUnit" | "source">;

export class CorporateActionRepository {
  constructor(
    private readonly db: IunoDatabase,
    readonly ownerUserId: string,
  ) {}

  /** Holds the lock of the ledger, because an action decides how many units there are to sell. */
  withActionTransaction<Result>(
    context: { traceId: string },
    work: (repositories: { actions: CorporateActionRepository; ledger: PortfolioRepository }) => Promise<Result>,
  ): Promise<Result> {
    return withLockedUserTransaction(
      this.db,
      { userId: this.ownerUserId, actorType: "user", traceId: context.traceId },
      "ledger",
      (transaction) => work({
        actions: new CorporateActionRepository(transaction, this.ownerUserId),
        ledger: new PortfolioRepository(transaction, this.ownerUserId),
      }),
    );
  }

  /** An instrument that was merged answers as the one that replaced it. */
  async findInstrument(id: string) {
    const [row] = await this.db
      .select({ id: instruments.id, name: instruments.name, assetClass: instruments.assetClass })
      .from(instruments)
      .where(sql`${instruments.id} = (select coalesce(asked.merged_into_id, asked.id) from ${instruments} as asked where asked.id = ${id})`)
      .limit(1);
    return row;
  }

  /** Cancelled actions included, the latest effective date first. */
  async list(instrumentId: string): Promise<CorporateActionRow[]> {
    return selectActions(this.db)
      .where(and(eq(corporateActions.instrumentId, instrumentId), isNull(corporateActions.cancelsId)))
      .orderBy(desc(corporateActions.effectiveDate), desc(corporateActions.createdAt), desc(corporateActions.id));
  }

  async add(record: CorporateActionRecord): Promise<CorporateActionRow> {
    const [added] = await this.db.insert(corporateActions).values(record).returning({ id: corporateActions.id });
    if (added === undefined) throw new Error("The corporate action was not returned");
    const [row] = await selectActions(this.db).where(eq(corporateActions.id, added.id));
    if (row === undefined) throw new Error("The corporate action was not found");
    return row;
  }

  /** Repeats the action and names it, because a row never changes. */
  async cancel({ id, instrumentId, type, effectiveDate, unitsBefore, unitsAfter, fractionRule, principalPerUnit, source }: CorporateActionRow): Promise<void> {
    await this.db.insert(corporateActions).values({ instrumentId, type, effectiveDate, unitsBefore, unitsAfter, fractionRule, principalPerUnit, source, cancelsId: id });
  }
}
