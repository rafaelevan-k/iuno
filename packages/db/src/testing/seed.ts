import { randomUUID } from "node:crypto";

import type { IunoDatabase } from "../client.js";
import {
  instruments,
  marketSnapshots,
  transactions,
  users,
} from "../schema/core.js";

type Overrides<Table extends { $inferInsert: object }> = Partial<
  Table["$inferInsert"]
>;

function firstRow<Row>(rows: Row[]): Row {
  const row = rows[0];
  if (row === undefined) throw new Error("Seed insert returned no row");
  return row;
}

export async function seedUser(
  db: IunoDatabase,
  overrides: Overrides<typeof users> = {},
) {
  return firstRow(
    await db
      .insert(users)
      .values({
        identityProvider: "test",
        identitySubject: randomUUID(),
        ...overrides,
      })
      .returning(),
  );
}

export async function seedInstrument(
  db: IunoDatabase,
  overrides: Overrides<typeof instruments> = {},
) {
  return firstRow(
    await db
      .insert(instruments)
      .values({
        externalId: `test:${randomUUID()}`,
        assetClass: "money_market_fund",
        symbol: "TMMF",
        name: "Test Money Market Fund",
        issuerOrManager: "Test Manager",
        minimumOrder: "10000",
        feeSchedule: {},
        liquidityTerms: {},
        ...overrides,
      })
      .returning(),
  );
}

/** Defaults to a Rp250.000 cash deposit. */
export async function seedTransaction(
  db: IunoDatabase,
  userId: string,
  overrides: Overrides<typeof transactions> = {},
) {
  return firstRow(
    await db
      .insert(transactions)
      .values({
        userId,
        type: "cash_deposit",
        grossAmount: "250000",
        cashAmount: "250000",
        occurredAt: new Date("2026-08-01T03:00:00.000Z"),
        idempotencyKey: randomUUID(),
        metadata: {},
        ...overrides,
      })
      .returning(),
  );
}

export async function seedMarketSnapshot(
  db: IunoDatabase,
  instrumentId: string,
  overrides: Overrides<typeof marketSnapshots> = {},
) {
  const asOf = overrides.asOf ?? new Date("2026-08-03T10:00:00.000Z");
  return firstRow(
    await db
      .insert(marketSnapshots)
      .values({
        instrumentId,
        source: "test",
        asOf,
        receivedAt: asOf,
        qualityStatus: "valid",
        qualityIssues: [],
        rawPayload: {},
        unitPrice: "1000",
        normalizedValues: {},
        normalizationVersion: "test-v1",
        ...overrides,
      })
      .returning(),
  );
}
