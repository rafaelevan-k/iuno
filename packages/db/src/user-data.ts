import { and, asc, eq, getTableColumns, inArray, sql, type SQL } from "drizzle-orm";
import { getTableConfig, type AnyPgColumn, type PgTable } from "drizzle-orm/pg-core";

import type { IunoDatabase } from "./client.js";
import * as auth from "./schema/auth.js";
import * as core from "./schema/core.js";

export type ExportedColumn = Readonly<{
  /** As it is called in the rows. */
  name: string;
  /** A decimal number that is kept as text, so that no digit gets lost. */
  isDecimal: boolean;
}>;
export type ExportedEntity = Readonly<{ name: string; columns: readonly ExportedColumn[]; rows: readonly Record<string, unknown>[] }>;

type ExportRule = Readonly<{
  table: PgTable;
  /** Which rows belong to a user; everyone shares the table without it. */
  belongsTo?: (db: IunoDatabase, userId: string) => SQL | undefined;
  /** Columns that stay behind. Any other one goes along, a new one too. */
  except?: readonly string[];
}>;

const ownedBy = <Table extends PgTable & { userId: AnyPgColumn }>(table: Table, except?: readonly (keyof Table["$inferSelect"] & string)[]): ExportRule => ({
  table, belongsTo: (_db, userId) => eq(table.userId, userId), ...(except && { except }),
});

/** For a table that knows its user only through the row it is a part of. */
const partOf = <Parent extends PgTable & { id: AnyPgColumn; userId: AnyPgColumn }>(table: PgTable, key: AnyPgColumn, parent: Parent): ExportRule => ({
  table, belongsTo: (db, userId) => inArray(key, db.select({ id: parent.id }).from(parent as PgTable).where(eq(parent.userId, userId))),
});

const accountOf = (db: IunoDatabase, userId: string) => db.select({ id: core.users.authUserId }).from(core.users).where(eq(core.users.id, userId));

/** For the tables that hold how somebody signs in, whose secrets are of no use anywhere else. */
const ofAccount = <Table extends PgTable & { userId: AnyPgColumn }>(table: Table, except: readonly (keyof Table["$inferSelect"] & string)[]): ExportRule => ({
  table, belongsTo: (db, userId) => inArray(table.userId, accountOf(db, userId)), except,
});

/** Written by the user as well, unlike the prices of a provider, which are not theirs to take along. */
const TYPED_PRICES = ["manual@", "csv@"];

/** What an export consists of. Encrypted texts are still encrypted here. */
const EXPORTED: readonly ExportRule[] = [
  { table: core.users, belongsTo: (_db, userId) => eq(core.users.id, userId) },
  { table: auth.authUsers, belongsTo: (db, userId) => inArray(auth.authUsers.id, accountOf(db, userId)) },
  ofAccount(auth.authSessions, ["token"]),
  ofAccount(auth.authAccounts, ["accessToken", "refreshToken", "idToken", "password"]),
  ofAccount(auth.authPasskeys, ["publicKey", "credentialID"]),
  ownedBy(core.consents),
  ownedBy(core.financialProfiles),
  ownedBy(core.riskAssessments),
  ownedBy(core.onboardingProgress),
  ownedBy(core.userSettings),
  ownedBy(core.goals),
  ownedBy(core.transactions),
  ownedBy(core.importBatches),
  partOf(core.importRows, core.importRows.batchId, core.importBatches),
  ownedBy(core.importMappings),
  ownedBy(core.holdingSnapshots),
  partOf(core.holdingSnapshotPositions, core.holdingSnapshotPositions.holdingSnapshotId, core.holdingSnapshots),
  ownedBy(core.calculatedFacts),
  ownedBy(core.recommendationRequests),
  partOf(core.recommendationSnapshots, core.recommendationSnapshots.recommendationRequestId, core.recommendationRequests),
  partOf(core.recommendationJobEvents, core.recommendationJobEvents.recommendationRequestId, core.recommendationRequests),
  partOf(core.recommendationCandidates, core.recommendationCandidates.recommendationRequestId, core.recommendationRequests),
  ownedBy(core.recommendations),
  partOf(core.recommendationAllocations, core.recommendationAllocations.recommendationId, core.recommendations),
  partOf(core.recommendationFactLinks, core.recommendationFactLinks.recommendationId, core.recommendations),
  ownedBy(core.decisionLogs),
  ownedBy(core.outcomeReviews),
  ownedBy(core.journalEntries),
  ownedBy(core.behaviorSignals),
  ownedBy(core.assistantThreads),
  ownedBy(core.assistantMessages),
  partOf(core.assistantMessageEvents, core.assistantMessageEvents.messageId, core.assistantMessages),
  ownedBy(core.aiUsageEvents),
  ownedBy(core.watchlistItems),
  ownedBy(core.alerts),
  ownedBy(core.notifications),
  ownedBy(core.notificationSettings),
  ownedBy(core.pushSubscriptions, ["p256dh", "auth"]),
  ownedBy(core.syncOperations),
  ownedBy(core.auditEvents),
  ownedBy(core.accountDeletions),
  ownedBy(core.productEvents),
  { table: core.instruments },
  { table: core.corporateActions },
  { table: core.indicatorValues },
  {
    table: core.marketSnapshots,
    belongsTo: () => sql`(${sql.join(TYPED_PRICES.map((prefix) => sql`starts_with(${core.marketSnapshots.normalizationVersion}, ${prefix})`), sql` or `)})`,
  },
];

/** What an export does not have, and why. A table must be here or above. */
const LEFT_OUT: ReadonlyMap<PgTable, string> = new Map<PgTable, string>([
  [auth.authTwoFactors, "Holds nothing but secrets"],
  [auth.authVerifications, "Codes that are valid for minutes"],
  [core.idempotencyRecords, "Answers of the API that are kept for a day; what they are about is exported"],
  [core.syncChanges, "Only tells a device what to fetch again"],
  [core.jobs, "Work of the server; it holds IDs only"],
  [core.jobAttempts, "Work of the server"],
  [core.dataExports, "Is about the export itself"],
  [core.dataExportParts, "Is the export itself"],
  [core.recommendationPolicyVersions, "A part of Iuno, the same for everyone"],
  [core.dataFetches, "Answers of the providers of prices, the same for everyone"],
]);

const nameOf = (table: PgTable) => getTableConfig(table).name;

/** Every table that somebody has thought about; a test compares them with the database. */
export const EXPORT_DECISIONS: Readonly<{ exported: readonly string[]; shared: readonly string[]; leftOut: ReadonlyMap<string, string> }> = {
  exported: EXPORTED.map(({ table }) => nameOf(table)),
  shared: EXPORTED.filter(({ belongsTo }) => belongsTo === undefined).map(({ table }) => nameOf(table)),
  leftOut: new Map([...LEFT_OUT].map(([table, reason]) => [nameOf(table), reason])),
};

/** The first of these that a table has puts its rows in order. */
const ORDER = ["version", "position", "sequence", "rowNumber", "occurredAt", "recordedAt", "decidedAt", "requestedAt", "createdAt", "asOf", "detectedAt"];

/** Everything there is about a user, in the order of the tables above. Run it in `readAtOneMoment`. */
export async function readUserData(db: IunoDatabase, userId: string): Promise<ExportedEntity[]> {
  const entities: ExportedEntity[] = [];
  for (const { table, belongsTo, except = [] } of EXPORTED) {
    const columns = Object.fromEntries(Object.entries(getTableColumns(table)).filter(([name]) => !except.includes(name)));
    const order = [columns[ORDER.find((name) => columns[name] !== undefined) ?? ""], columns.id].filter((column) => column !== undefined);
    const rows = await db.select(columns).from(table).where(and(belongsTo?.(db, userId))).orderBy(...order.map((column) => asc(column)));
    entities.push({
      name: nameOf(table),
      columns: Object.entries(columns).map(([name, column]) => ({ name, isDecimal: column.getSQLType().startsWith("numeric") })),
      rows,
    });
  }
  return entities;
}
