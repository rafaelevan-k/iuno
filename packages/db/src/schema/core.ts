import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { authSessions, authUsers } from "./auth.js";

const money = (name: string) => numeric(name, { precision: 20, scale: 2 });
/** Prices per unit keep 8 decimals because fund NAVs exceed money precision. */
const unitPrice = (name: string) =>
  numeric(name, { precision: 28, scale: 8 });
const quantity = (name: string) =>
  numeric(name, { precision: 24, scale: 8 });
const ratio = (name: string) => numeric(name, { precision: 12, scale: 10 });
const instant = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });
const id = (name = "id") => uuid(name).defaultRandom().primaryKey();
const bytes = customType<{ data: Uint8Array }>({ dataType: () => "bytea" });

export const users = pgTable(
  "users",
  {
    id: id(),
    identityProvider: text("identity_provider").notNull(),
    identitySubject: text("identity_subject").notNull(),
    /** The account that owns this data; empty until its first sign-in. */
    authUserId: uuid("auth_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    locale: text("locale").notNull().default("id-ID"),
    currency: text("currency").notNull().default("IDR"),
    timezone: text("timezone").notNull().default("Asia/Jakarta"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    deletedAt: instant("deleted_at"),
  },
  (table) => [
    uniqueIndex("users_identity_provider_subject_uidx").on(
      table.identityProvider,
      table.identitySubject,
    ),
    uniqueIndex("users_auth_user_uidx").on(table.authUserId),
    check("users_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
  ],
).enableRLS();

export const financialProfiles = pgTable(
  "financial_profiles",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    currency: text("currency").notNull().default("IDR"),
    monthlyIncome: money("monthly_income").notNull(),
    monthlyExpenses: money("monthly_expenses").notNull(),
    totalDebt: money("total_debt").notNull(),
    emergencyFundCurrent: money("emergency_fund_current").notNull(),
    emergencyFundTarget: money("emergency_fund_target").notNull(),
    /** The target was calculated because the user did not choose one. */
    emergencyFundTargetIsDefault: boolean("emergency_fund_target_is_default")
      .notNull()
      .default(false),
    investableBudget: money("investable_budget").notNull(),
    liquidityNeed: money("liquidity_need").notNull().default("0"),
    effectiveFrom: instant("effective_from").notNull(),
    effectiveTo: instant("effective_to"),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("financial_profiles_user_version_uidx").on(
      table.userId,
      table.version,
    ),
    index("financial_profiles_user_effective_idx").on(
      table.userId,
      table.effectiveFrom,
    ),
    // One open version per user; the others are closed by their successor.
    uniqueIndex("financial_profiles_user_open_uidx")
      .on(table.userId)
      .where(sql`${table.effectiveTo} is null`),
    check("financial_profiles_version_check", sql`${table.version} > 0`),
    check(
      "financial_profiles_currency_check",
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "financial_profiles_amounts_check",
      sql`${table.monthlyIncome} >= 0 and ${table.monthlyExpenses} >= 0 and ${table.totalDebt} >= 0 and ${table.emergencyFundCurrent} >= 0 and ${table.emergencyFundTarget} >= 0 and ${table.investableBudget} >= 0 and ${table.liquidityNeed} >= 0`,
    ),
    check(
      "financial_profiles_effective_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
  ],
).enableRLS();

export const riskAssessments = pgTable(
  "risk_assessments",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    questionnaireVersion: text("questionnaire_version").notNull(),
    capacityScore: smallint("capacity_score").notNull(),
    willingnessScore: smallint("willingness_score").notNull(),
    knowledgeScore: smallint("knowledge_score").notNull(),
    lossToleranceScore: smallint("loss_tolerance_score").notNull(),
    horizonScore: smallint("horizon_score").notNull(),
    riskLimitScore: smallint("risk_limit_score").notNull(),
    /** Highest instrument risk level that the limit allowed when it was set. */
    maxInstrumentRiskLevel: smallint("max_instrument_risk_level")
      .notNull()
      .default(1),
    answers: jsonb("answers").$type<Record<string, unknown>>().notNull(),
    effectiveFrom: instant("effective_from").notNull(),
    effectiveTo: instant("effective_to"),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("risk_assessments_user_version_uidx").on(
      table.userId,
      table.version,
    ),
    index("risk_assessments_user_effective_idx").on(
      table.userId,
      table.effectiveFrom,
    ),
    // One open version per user; the others are closed by their successor.
    uniqueIndex("risk_assessments_user_open_uidx")
      .on(table.userId)
      .where(sql`${table.effectiveTo} is null`),
    check(
      "risk_assessments_max_level_check",
      sql`${table.maxInstrumentRiskLevel} between 1 and 7`,
    ),
    check("risk_assessments_version_check", sql`${table.version} > 0`),
    check(
      "risk_assessments_scores_check",
      sql`${table.capacityScore} between 0 and 100 and ${table.willingnessScore} between 0 and 100 and ${table.knowledgeScore} between 0 and 100 and ${table.lossToleranceScore} between 0 and 100 and ${table.horizonScore} between 0 and 100 and ${table.riskLimitScore} between 0 and 100`,
    ),
    check(
      "risk_assessments_default_limit_check",
      sql`${table.riskLimitScore} <= least(${table.capacityScore}, ${table.willingnessScore})`,
    ),
    check(
      "risk_assessments_effective_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
  ],
).enableRLS();

/** Append-only: withdrawing adds an entry, so the history stays complete. */
export const consents = pgTable(
  "consents",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Order of the entries of one user. */
    version: integer("version").notNull(),
    type: text("type").notNull(),
    /** Who receives the data; only for the AI consents. */
    provider: text("provider"),
    granted: boolean("granted").notNull(),
    documentVersion: text("document_version").notNull(),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("consents_user_version_uidx").on(table.userId, table.version),
    index("consents_user_latest_idx").on(
      table.userId,
      table.type,
      table.provider,
      table.version.desc(),
    ),
    check("consents_version_check", sql`${table.version} > 0`),
    check(
      "consents_type_check",
      sql`${table.type} in ('privacy_notice', 'disclaimer', 'ai_processing', 'ai_journal_processing')`,
    ),
    check(
      "consents_provider_check",
      sql`(${table.type} in ('ai_processing', 'ai_journal_processing')) = (${table.provider} is not null)`,
    ),
  ],
).enableRLS();

const isModelChoice = (column: AnyPgColumn) =>
  sql`${column} is null or coalesce(jsonb_typeof(${column} -> 'provider') = 'string' and jsonb_typeof(${column} -> 'id') = 'string', false)`;

/** One row per user, written with the first change; see `DEFAULT_SETTINGS`. */
export const userSettings = pgTable(
  "user_settings",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Increases with every change; clients send it back to detect conflicts. */
    version: integer("version").notNull().default(1),
    maxAssetClassExposure: jsonb("max_asset_class_exposure")
      .$type<Record<string, string>>()
      .notNull(),
    maxIssuerExposure: numeric("max_issuer_exposure", { precision: 5, scale: 2 }).notNull(),
    excludedInstrumentIds: jsonb("excluded_instrument_ids").$type<string[]>().notNull(),
    excludedIssuers: jsonb("excluded_issuers").$type<string[]>().notNull(),
    cashBuffer: money("cash_buffer").notNull(),
    aiEnabled: boolean("ai_enabled").notNull().default(true),
    /** Null for the default of the server. */
    aiModel: jsonb("ai_model").$type<{ provider: string; id: string }>(),
    /** Null for none. */
    aiBackupModel: jsonb("ai_backup_model").$type<{ provider: string; id: string }>(),
    monthlyAiBudget: money("monthly_ai_budget").notNull(),
    retentionDays: jsonb("retention_days").$type<Record<string, number>>().notNull(),
    behaviorSignals: jsonb("behavior_signals").$type<Record<string, boolean>>().notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("user_settings_user_uidx").on(table.userId),
    check("user_settings_version_check", sql`${table.version} > 0`),
    check(
      "user_settings_issuer_exposure_check",
      sql`${table.maxIssuerExposure} between 0 and 100`,
    ),
    check(
      "user_settings_amounts_check",
      sql`${table.cashBuffer} >= 0 and ${table.monthlyAiBudget} >= 0`,
    ),
    check("user_settings_ai_model_check", isModelChoice(table.aiModel)),
    check("user_settings_ai_backup_model_check", isModelChoice(table.aiBackupModel)),
  ],
).enableRLS();

export const onboardingProgress = pgTable(
  "onboarding_progress",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    currentStep: text("current_step").notNull(),
    completedAt: instant("completed_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("onboarding_progress_user_uidx").on(table.userId),
    check("onboarding_progress_version_check", sql`${table.version} > 0`),
    check(
      "onboarding_progress_step_check",
      sql`${table.currentStep} in ('consent', 'baseline', 'risk_profile', 'goals', 'portfolio', 'confirmation')`,
    ),
  ],
).enableRLS();

export const goals = pgTable(
  "goals",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    currency: text("currency").notNull().default("IDR"),
    targetAmount: money("target_amount").notNull(),
    targetDate: date("target_date", { mode: "string" }).notNull(),
    priority: smallint("priority").notNull(),
    liquidityNeed: money("liquidity_need").notNull().default("0"),
    targetAllocation: jsonb("target_allocation")
      .$type<Record<string, string>>()
      .notNull(),
    status: text("status").notNull().default("active"),
    /** Increases with every change; clients send it back to detect conflicts. */
    version: integer("version").notNull().default(1),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    archivedAt: instant("archived_at"),
  },
  (table) => [
    index("goals_user_status_idx").on(table.userId, table.status),
    check("goals_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("goals_target_amount_check", sql`${table.targetAmount} > 0`),
    check("goals_priority_check", sql`${table.priority} between 1 and 5`),
    check("goals_liquidity_need_check", sql`${table.liquidityNeed} >= 0`),
    check(
      "goals_status_check",
      sql`${table.status} in ('active', 'paused', 'completed', 'archived')`,
    ),
    check(
      "goals_archived_at_check",
      sql`(${table.status} = 'archived') = (${table.archivedAt} is not null)`,
    ),
  ],
).enableRLS();

export const instruments = pgTable(
  "instruments",
  {
    id: id(),
    externalId: text("external_id").notNull(),
    assetClass: text("asset_class").notNull(),
    symbol: text("symbol"),
    name: text("name").notNull(),
    issuerOrManager: text("issuer_or_manager").notNull(),
    currency: text("currency").notNull().default("IDR"),
    /**
     * Facts count only once `metadataVerifiedOn` is set: rows from before it
     * existed hold placeholders such as a minimum of 0.
     */
    minimumOrder: money("minimum_order"),
    lotSize: quantity("lot_size"),
    feeSchedule: jsonb("fee_schedule").$type<Record<string, unknown>>(),
    riskLevel: smallint("risk_level"),
    horizonMonthsMinimum: integer("horizon_months_minimum"),
    liquidityTerms: jsonb("liquidity_terms").$type<Record<string, unknown>>(),
    category: text("category"),
    benchmark: text("benchmark"),
    /** Percent a year. */
    couponRate: numeric("coupon_rate", { precision: 9, scale: 4 }),
    couponsPerYear: smallint("coupons_per_year").$type<1 | 2 | 4 | 12>(),
    /** Principal of one unit. */
    faceValue: unitPrice("face_value"),
    maturityDate: date("maturity_date"),
    rating: text("rating"),
    /** Follows from the facts; stored so that the catalog can filter on it. */
    metadataStatus: text("metadata_status").notNull().default("unverified"),
    metadataSource: text("metadata_source"),
    metadataVerifiedOn: date("metadata_verified_on"),
    /**
     * The instrument that took over this duplicate. The row stays, because
     * snapshots and recommendations that refer to it can never change.
     */
    mergedIntoId: uuid("merged_into_id").references((): AnyPgColumn => instruments.id, { onDelete: "restrict" }),
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("active"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("instruments_external_id_uidx").on(table.externalId),
    index("instruments_asset_class_status_idx").on(
      table.assetClass,
      table.status,
    ),
    index("instruments_symbol_idx").on(table.symbol),
    index("instruments_merged_into_idx").on(table.mergedIntoId),
    check("instruments_not_merged_into_itself_check", sql`${table.mergedIntoId} <> ${table.id}`),
    check("instruments_coupon_rate_check", sql`${table.couponRate} >= 0`),
    check("instruments_coupons_per_year_check", sql`${table.couponsPerYear} in (1, 2, 4, 12)`),
    check("instruments_face_value_check", sql`${table.faceValue} > 0`),
    check(
      "instruments_metadata_check",
      sql`${table.metadataStatus} in ('complete', 'partial', 'unverified') and (${table.metadataStatus} = 'unverified') = (${table.metadataVerifiedOn} is null) and (${table.metadataVerifiedOn} is null) = (${table.metadataSource} is null)`,
    ),
    check(
      "instruments_asset_class_check",
      sql`${table.assetClass} in ('cash', 'money_market_fund', 'bond_fund', 'equity_fund', 'government_bond', 'corporate_bond', 'equity')`,
    ),
    check("instruments_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("instruments_minimum_order_check", sql`${table.minimumOrder} >= 0`),
    check("instruments_lot_size_check", sql`${table.lotSize} > 0`),
    check(
      "instruments_risk_level_check",
      sql`${table.riskLevel} is null or ${table.riskLevel} between 1 and 7`,
    ),
    check(
      "instruments_horizon_check",
      sql`${table.horizonMonthsMinimum} is null or ${table.horizonMonthsMinimum} >= 0`,
    ),
    check(
      "instruments_status_check",
      sql`${table.status} in ('active', 'suspended', 'matured', 'delisted', 'unavailable')`,
    ),
  ],
).enableRLS();

/**
 * Splits and the like of an instrument. Rows never change: a mistake is
 * cancelled by a row that repeats it and names it in `cancelsId`.
 */
export const corporateActions = pgTable(
  "corporate_actions",
  {
    id: id(),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    type: text("type").notNull(),
    /** First day in Jakarta that counts in the new units. */
    effectiveDate: date("effective_date").notNull(),
    unitsBefore: unitPrice("units_before"),
    unitsAfter: unitPrice("units_after"),
    fractionRule: text("fraction_rule"),
    principalPerUnit: unitPrice("principal_per_unit"),
    source: text("source").notNull(),
    cancelsId: uuid("cancels_id").references((): AnyPgColumn => corporateActions.id, { onDelete: "restrict" }),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("corporate_actions_cancels_uidx").on(table.cancelsId),
    index("corporate_actions_instrument_date_idx").on(table.instrumentId, table.effectiveDate),
    check(
      "corporate_actions_type_check",
      sql`${table.type} in ('stock_split', 'reverse_split', 'bonus_shares', 'unit_distribution', 'bond_maturity')`,
    ),
    check(
      "corporate_actions_fraction_rule_check",
      sql`${table.fractionRule} in ('keep', 'down', 'up', 'nearest')`,
    ),
    check(
      "corporate_actions_values_check",
      sql`coalesce(case when ${table.type} = 'bond_maturity'
        then ${table.principalPerUnit} > 0 and num_nonnulls(${table.unitsBefore}, ${table.unitsAfter}, ${table.fractionRule}) = 0
        else ${table.unitsBefore} > 0 and ${table.unitsAfter} > 0 and ${table.fractionRule} is not null and ${table.principalPerUnit} is null
      end, false)`,
    ),
  ],
).enableRLS();

export const marketSnapshots = pgTable(
  "market_snapshots",
  {
    id: id(),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    source: text("source").notNull(),
    sourceRecordId: text("source_record_id"),
    asOf: instant("as_of").notNull(),
    /** Rises when the source corrects the price of the same moment. */
    version: integer("version").notNull().default(1),
    receivedAt: instant("received_at").notNull(),
    qualityStatus: text("quality_status").notNull(),
    qualityIssues: text("quality_issues").array().notNull(),
    /** Price or NAV of one unit in the instrument's currency. */
    unitPrice: unitPrice("unit_price"),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().notNull(),
    normalizedValues: jsonb("normalized_values")
      .$type<Record<string, unknown>>()
      .notNull(),
    normalizationVersion: text("normalization_version").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("market_snapshots_version_uidx").on(
      table.instrumentId,
      table.source,
      table.asOf,
      table.version,
    ),
    index("market_snapshots_instrument_as_of_idx").on(table.instrumentId, table.asOf),
    index("market_snapshots_source_received_idx").on(
      table.source,
      table.receivedAt,
    ),
    check(
      "market_snapshots_quality_status_check",
      sql`${table.qualityStatus} in ('valid', 'warning', 'stale', 'invalid')`,
    ),
    check(
      "market_snapshots_unit_price_check",
      sql`${table.unitPrice} > 0`,
    ),
    check(
      "market_snapshots_received_check",
      sql`${table.receivedAt} >= ${table.asOf}`,
    ),
  ],
).enableRLS();

const alertTypes = sql.raw("('price_target', 'stale_price', 'review_due')");
const notificationTypes = sql.raw("('price_target', 'stale_price', 'review_due', 'decision_review_due')");

const timeOfDay = sql.raw("'^([01][0-9]|2[0-3]):[0-5][0-9]$'");

/** An instrument that the user follows, and why. */
export const watchlistItems = pgTable(
  "watchlist_items",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    note: text("note"),
    targetDirection: text("target_direction"),
    /** In the units that existed at `targetSetAt`; later splits change what it means. */
    targetPrice: unitPrice("target_price"),
    targetSetAt: instant("target_set_at"),
    /** Percent a year. */
    targetYield: numeric("target_yield", { precision: 7, scale: 4 }),
    reviewOn: date("review_on", { mode: "string" }),
    version: integer("version").notNull().default(1),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("watchlist_items_user_instrument_uidx").on(table.userId, table.instrumentId),
    index("watchlist_items_instrument_idx").on(table.instrumentId),
    check("watchlist_items_version_check", sql`${table.version} > 0`),
    check("watchlist_items_direction_check", sql`${table.targetDirection} in ('below', 'above')`),
    check(
      "watchlist_items_target_check",
      sql`num_nonnulls(${table.targetDirection}, ${table.targetPrice}, ${table.targetSetAt}) in (0, 3) and coalesce(${table.targetPrice} > 0, true)`,
    ),
    check("watchlist_items_yield_check", sql`${table.targetYield} > 0 and ${table.targetYield} <= 100`),
  ],
).enableRLS();

/**
 * Where each alert stands. It outlives the watchlist item, so that watching the
 * instrument again does not tell the same thing twice.
 */
export const alerts = pgTable(
  "alerts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    type: text("type").notNull(),
    /** The target or date that it is about. */
    subject: text("subject").notNull(),
    activeSince: instant("active_since").notNull(),
    /** Null while it is active. */
    resolvedAt: instant("resolved_at"),
    lastNotifiedAt: instant("last_notified_at").notNull(),
  },
  (table) => [
    uniqueIndex("alerts_user_instrument_type_uidx").on(table.userId, table.instrumentId, table.type),
    check("alerts_type_check", sql`${table.type} in ${alertTypes}`),
    check("alerts_resolved_check", sql`${table.resolvedAt} >= ${table.activeSince}`),
  ],
).enableRLS();

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    /** What it is about. */
    instrumentId: uuid("instrument_id").references(() => instruments.id, { onDelete: "restrict" }),
    createdAt: instant("created_at").notNull().defaultNow(),
    readAt: instant("read_at"),
  },
  (table) => [
    index("notifications_user_created_idx").on(table.userId, table.createdAt),
    index("notifications_user_unread_idx").on(table.userId).where(sql`${table.readAt} is null`),
    check("notifications_type_check", sql`${table.type} in ${notificationTypes}`),
  ],
).enableRLS();

/** Which notifications also reach the devices of the user, and when not. Every type is off without a row. */
export const notificationSettings = pgTable(
  "notification_settings",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Increases with every change; clients send it back to detect conflicts. */
    version: integer("version").notNull().default(1),
    push: jsonb("push").$type<Record<string, boolean>>().notNull(),
    /** Times of day in Jakarta, such as 22:00. Both null for no quiet hours. */
    quietStart: text("quiet_start"),
    quietEnd: text("quiet_end"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("notification_settings_user_uidx").on(table.userId),
    check("notification_settings_version_check", sql`${table.version} > 0`),
    check("notification_settings_push_check", sql`jsonb_typeof(${table.push}) = 'object'`),
    check(
      "notification_settings_quiet_check",
      sql`num_nonnulls(${table.quietStart}, ${table.quietEnd}) in (0, 2) and coalesce(${table.quietStart} <> ${table.quietEnd} and ${table.quietStart} ~ ${timeOfDay} and ${table.quietEnd} ~ ${timeOfDay}, true)`,
    ),
  ],
).enableRLS();

/** A browser that agreed to receive notifications, as its push service knows it. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The address at the push service. Only this server can send there, because it was made for its key. */
    endpoint: text("endpoint").notNull(),
    /** What a message is encrypted with, so that the push service cannot read it. */
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    lastSentAt: instant("last_sent_at"),
  },
  (table) => [
    // A browser belongs to whoever signed in there last.
    uniqueIndex("push_subscriptions_endpoint_uidx").on(table.endpoint),
    index("push_subscriptions_user_idx").on(table.userId),
    check("push_subscriptions_endpoint_check", sql`${table.endpoint} like 'https://%'`),
  ],
).enableRLS();

/** One file of transactions, from its preview until it is taken back. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    status: text("status").notNull().default("previewed"),
    format: jsonb("format").$type<Record<string, unknown>>().notNull(),
    totalCount: integer("total_count").notNull(),
    validCount: integer("valid_count").notNull(),
    duplicateCount: integer("duplicate_count").notNull(),
    errorCount: integer("error_count").notNull(),
    importedCount: integer("imported_count"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    /** An unused preview is deleted from then on. */
    expiresAt: instant("expires_at"),
    committedAt: instant("committed_at"),
    rolledBackAt: instant("rolled_back_at"),
  },
  (table) => [
    index("import_batches_user_created_idx").on(table.userId, table.createdAt),
    index("import_batches_expires_idx").on(table.expiresAt),
    check(
      "import_batches_status_check",
      sql`(${table.status} = 'previewed' and ${table.expiresAt} is not null and ${table.committedAt} is null and ${table.importedCount} is null and ${table.rolledBackAt} is null) or (${table.status} = 'committed' and ${table.expiresAt} is null and ${table.committedAt} is not null and ${table.importedCount} is not null and ${table.rolledBackAt} is null) or (${table.status} = 'rolled_back' and ${table.expiresAt} is null and ${table.committedAt} is not null and ${table.importedCount} is not null and ${table.rolledBackAt} is not null)`,
    ),
    check(
      "import_batches_counts_check",
      sql`${table.validCount} >= 0 and ${table.duplicateCount} >= 0 and ${table.errorCount} >= 0 and ${table.totalCount} = ${table.validCount} + ${table.duplicateCount} + ${table.errorCount} and (${table.importedCount} is null or ${table.importedCount} between 1 and ${table.totalCount})`,
    ),
  ],
).enableRLS();

/** How each row of a preview was understood. Deleted once the batch is used. */
export const importRows = pgTable(
  "import_rows",
  {
    batchId: uuid("batch_id")
      .notNull()
      .references(() => importBatches.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    status: text("status").notNull(),
    issues: jsonb("issues").$type<unknown[]>().notNull(),
    duplicateOf: jsonb("duplicate_of").$type<Record<string, unknown>>(),
    transaction: jsonb("transaction").$type<Record<string, unknown>>(),
  },
  (table) => [
    primaryKey({ columns: [table.batchId, table.rowNumber] }),
    check("import_rows_row_number_check", sql`${table.rowNumber} > 0`),
    check(
      "import_rows_status_check",
      sql`${table.status} in ('valid', 'duplicate', 'error') and (${table.status} = 'error' or ${table.transaction} is not null)`,
    ),
  ],
).enableRLS();

/** The format of files from one source, such as a broker. */
export const importMappings = pgTable(
  "import_mappings",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    format: jsonb("format").$type<Record<string, unknown>>().notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("import_mappings_user_source_uidx").on(table.userId, table.source),
  ],
).enableRLS();

export const transactions = pgTable(
  "transactions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
    instrumentId: uuid("instrument_id").references(() => instruments.id, {
      onDelete: "restrict",
    }),
    type: text("type").notNull(),
    currency: text("currency").notNull().default("IDR"),
    quantity: quantity("quantity"),
    unitPrice: unitPrice("unit_price"),
    grossAmount: money("gross_amount").notNull(),
    feeAmount: money("fee_amount").notNull().default("0"),
    taxAmount: money("tax_amount").notNull().default("0"),
    cashAmount: money("cash_amount").notNull(),
    occurredAt: instant("occurred_at").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    source: text("source").notNull().default("manual"),
    externalReference: text("external_reference"),
    /** The file that this entry came from. */
    importBatchId: uuid("import_batch_id").references(() => importBatches.id),
    /** The accepted recommendation that this follows. */
    recommendationId: uuid("recommendation_id").references((): AnyPgColumn => recommendations.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
    /** Increases with every change; clients send it back to detect conflicts. */
    version: integer("version").notNull().default(1),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    voidedAt: instant("voided_at"),
  },
  (table) => [
    uniqueIndex("transactions_user_idempotency_uidx").on(
      table.userId,
      table.idempotencyKey,
    ),
    index("transactions_user_occurred_idx").on(table.userId, table.occurredAt),
    index("transactions_goal_idx").on(table.goalId),
    index("transactions_import_batch_idx").on(table.importBatchId),
    index("transactions_recommendation_idx").on(table.recommendationId),
    index("transactions_instrument_occurred_idx").on(
      table.instrumentId,
      table.occurredAt,
    ),
    check(
      "transactions_type_check",
      sql`${table.type} in ('buy', 'sell', 'subscription', 'redemption', 'dividend', 'coupon', 'fee', 'tax', 'cash_deposit', 'cash_withdrawal')`,
    ),
    check("transactions_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check(
      "transactions_amounts_check",
      sql`${table.grossAmount} >= 0 and ${table.feeAmount} >= 0 and ${table.taxAmount} >= 0`,
    ),
    check(
      "transactions_quantity_check",
      sql`${table.quantity} is null or ${table.quantity} > 0`,
    ),
    check(
      "transactions_unit_price_check",
      sql`${table.unitPrice} is null or ${table.unitPrice} >= 0`,
    ),
    check(
      "transactions_instrument_check",
      sql`(${table.type} in ('cash_deposit', 'cash_withdrawal', 'fee', 'tax')) or ${table.instrumentId} is not null`,
    ),
  ],
).enableRLS();

/**
 * Outcome of recent mutations, so a retried request gets the first response
 * instead of running twice. Responses contain financial data and are therefore
 * deleted once they expire.
 */
export const idempotencyRecords = pgTable(
  "idempotency_records",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    method: text("method").notNull(),
    route: text("route").notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: text("status").notNull().default("in_progress"),
    responseStatus: smallint("response_status"),
    responseHeaders: jsonb("response_headers").$type<Record<string, string>>(),
    responseBody: jsonb("response_body").$type<unknown>(),
    createdAt: instant("created_at").notNull().defaultNow(),
    expiresAt: instant("expires_at").notNull(),
  },
  (table) => [
    uniqueIndex("idempotency_records_user_key_uidx").on(
      table.userId,
      table.key,
    ),
    index("idempotency_records_expires_idx").on(table.expiresAt),
    check(
      "idempotency_records_status_check",
      sql`(${table.status} = 'in_progress' and ${table.responseStatus} is null) or (${table.status} = 'completed' and ${table.responseStatus} is not null and ${table.responseStatus} between 200 and 299)`,
    ),
  ],
).enableRLS();

/** What the portfolio was worth at the end of a day. A correction adds a version. */
export const holdingSnapshots = pgTable(
  "holding_snapshots",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
    asOf: instant("as_of").notNull(),
    version: integer("version").notNull().default(1),
    transactionCutoffAt: instant("transaction_cutoff_at").notNull(),
    currency: text("currency").notNull().default("IDR"),
    totalCost: money("total_cost").notNull(),
    totalValue: money("total_value").notNull(),
    cashBalance: money("cash_balance").notNull(),
    realizedPnl: money("realized_pnl").notNull(),
    unrealizedPnl: money("unrealized_pnl").notNull(),
    /** Of that day only. */
    deposits: money("deposits").notNull(),
    withdrawals: money("withdrawals").notNull(),
    priceCoverage: text("price_coverage").notNull(),
    formulaVersion: text("formula_version").notNull(),
    /** Of everything in the snapshot and its positions; equal means that nothing changed. */
    fingerprint: text("fingerprint").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    // Without a goal it is the whole portfolio, which also has one version of each number.
    unique("holding_snapshots_version_unique").on(table.userId, table.goalId, table.asOf, table.version).nullsNotDistinct(),
    index("holding_snapshots_user_as_of_idx").on(table.userId, table.asOf),
    index("holding_snapshots_goal_idx").on(table.goalId),
    check("holding_snapshots_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check(
      "holding_snapshots_values_check",
      // Cash, and with it the total, is below zero while a deposit is missing.
      sql`${table.totalCost} >= 0 and ${table.deposits} >= 0 and ${table.withdrawals} >= 0 and ${table.version} > 0`,
    ),
    check("holding_snapshots_price_coverage_check", sql`${table.priceCoverage} in ('complete', 'partial', 'none')`),
  ],
).enableRLS();

export const holdingSnapshotPositions = pgTable(
  "holding_snapshot_positions",
  {
    holdingSnapshotId: uuid("holding_snapshot_id")
      .notNull()
      .references(() => holdingSnapshots.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    marketSnapshotId: uuid("market_snapshot_id").references(
      () => marketSnapshots.id,
      { onDelete: "restrict" },
    ),
    quantity: quantity("quantity").notNull(),
    averageCost: unitPrice("average_cost").notNull(),
    unitPrice: unitPrice("unit_price").notNull(),
    priceAsOf: instant("price_as_of"),
    priceQuality: text("price_quality").notNull(),
    costBasis: money("cost_basis").notNull(),
    marketValue: money("market_value").notNull(),
    realizedPnl: money("realized_pnl").notNull(),
    unrealizedPnl: money("unrealized_pnl").notNull(),
    incomeAmount: money("income_amount").notNull().default("0"),
    feeAmount: money("fee_amount").notNull().default("0"),
    taxAmount: money("tax_amount").notNull().default("0"),
    allocation: ratio("allocation").notNull(),
  },
  (table) => [
    primaryKey({
      name: "holding_snapshot_positions_pk",
      columns: [table.holdingSnapshotId, table.instrumentId],
    }),
    index("holding_snapshot_positions_instrument_idx").on(table.instrumentId),
    index("holding_snapshot_positions_market_snapshot_idx").on(
      table.marketSnapshotId,
    ),
    check(
      "holding_snapshot_positions_values_check",
      sql`${table.quantity} >= 0 and ${table.averageCost} >= 0 and ${table.unitPrice} >= 0 and ${table.costBasis} >= 0 and ${table.marketValue} >= 0 and ${table.incomeAmount} >= 0 and ${table.feeAmount} >= 0 and ${table.taxAmount} >= 0 and ${table.allocation} between 0 and 1`,
    ),
    check("holding_snapshot_positions_price_quality_check", sql`${table.priceQuality} in ('valid', 'warning', 'stale', 'unavailable')`),
  ],
).enableRLS();

export const calculatedFacts = pgTable(
  "calculated_facts",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id").references(() => instruments.id, {
      onDelete: "restrict",
    }),
    holdingSnapshotId: uuid("holding_snapshot_id").references(
      () => holdingSnapshots.id,
      { onDelete: "cascade" },
    ),
    marketSnapshotId: uuid("market_snapshot_id").references(
      () => marketSnapshots.id,
      { onDelete: "restrict" },
    ),
    factType: text("fact_type").notNull(),
    /** What it is about when that is not an instrument, such as an asset class or an issuer. */
    subject: text("subject"),
    numericValue: numeric("numeric_value", { precision: 30, scale: 12 }),
    textValue: text("text_value"),
    jsonValue: jsonb("json_value").$type<unknown>(),
    unit: text("unit"),
    asOf: instant("as_of").notNull(),
    receivedAt: instant("received_at").notNull(),
    formulaVersion: text("formula_version").notNull(),
    snapshotVersion: text("snapshot_version").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("calculated_facts_user_as_of_idx").on(table.userId, table.asOf),
    index("calculated_facts_instrument_as_of_idx").on(
      table.instrumentId,
      table.asOf,
    ),
    index("calculated_facts_holding_snapshot_idx").on(table.holdingSnapshotId),
    index("calculated_facts_market_snapshot_idx").on(table.marketSnapshotId),
    // The same inputs give the same fact about an instrument, so it is stored once.
    uniqueIndex("calculated_facts_instrument_inputs_uidx")
      .on(table.instrumentId, table.factType, table.formulaVersion, table.snapshotVersion)
      .where(sql`${table.userId} is null and ${table.instrumentId} is not null`),
    check(
      "calculated_facts_single_value_check",
      sql`num_nonnulls(${table.numericValue}, ${table.textValue}, ${table.jsonValue}) = 1`,
    ),
    check(
      "calculated_facts_received_check",
      sql`${table.receivedAt} >= ${table.asOf}`,
    ),
  ],
).enableRLS();

export const recommendationRequests = pgTable(
  "recommendation_requests",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
    holdingSnapshotId: uuid("holding_snapshot_id").references(
      () => holdingSnapshots.id,
      { onDelete: "restrict" },
    ),
    financialProfileId: uuid("financial_profile_id")
      .notNull()
      .references(() => financialProfiles.id, { onDelete: "restrict" }),
    riskAssessmentId: uuid("risk_assessment_id")
      .notNull()
      .references(() => riskAssessments.id, { onDelete: "restrict" }),
    currency: text("currency").notNull().default("IDR"),
    budgetAmount: money("budget_amount").notNull(),
    confirmedFreeCash: money("confirmed_free_cash").notNull(),
    horizonMonths: integer("horizon_months").notNull(),
    requestedAssetClass: text("requested_asset_class"),
    constraints: jsonb("constraints").$type<Record<string, unknown>>().notNull(),
    status: text("status").notNull().default("pending"),
    idempotencyKey: text("idempotency_key").notNull(),
    requestedAt: instant("requested_at").notNull().defaultNow(),
    completedAt: instant("completed_at"),
  },
  (table) => [
    uniqueIndex("recommendation_requests_user_idempotency_uidx").on(
      table.userId,
      table.idempotencyKey,
    ),
    index("recommendation_requests_user_requested_idx").on(
      table.userId,
      table.requestedAt,
    ),
    index("recommendation_requests_goal_idx").on(table.goalId),
    index("recommendation_requests_holding_snapshot_idx").on(
      table.holdingSnapshotId,
    ),
    index("recommendation_requests_financial_profile_idx").on(
      table.financialProfileId,
    ),
    index("recommendation_requests_risk_assessment_idx").on(
      table.riskAssessmentId,
    ),
    check(
      "recommendation_requests_amounts_check",
      sql`${table.budgetAmount} >= 0 and ${table.confirmedFreeCash} >= 0`,
    ),
    // 0 for money that is needed within a month.
    check(
      "recommendation_requests_horizon_check",
      sql`${table.horizonMonths} >= 0`,
    ),
    check(
      "recommendation_requests_status_check",
      sql`${table.status} in ('pending', 'evaluating', 'synthesizing', 'validating', 'completed', 'failed', 'cancelled')`,
    ),
  ],
).enableRLS();

/**
 * How candidates are judged and scored. A version never changes, so an old
 * recommendation can be worked out again; only which one is active does.
 */
export const recommendationPolicyVersions = pgTable(
  "recommendation_policy_versions",
  {
    id: id(),
    version: text("version").notNull(),
    /** Percentages per component of the score. */
    weights: jsonb("weights").$type<Record<string, unknown>>().notNull(),
    /** What each component is made of, and between which values it runs. */
    normalization: jsonb("normalization").$type<Record<string, unknown>>().notNull(),
    /** Days per asset class after which a price is too old. */
    staleThresholds: jsonb("stale_thresholds").$type<Record<string, unknown>>().notNull(),
    /** For users who did not choose their own. */
    exposureLimits: jsonb("exposure_limits").$type<Record<string, unknown>>().notNull(),
    eligibility: jsonb("eligibility").$type<Record<string, unknown>>().notNull(),
    isActive: boolean("is_active").notNull().default(false),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("recommendation_policy_versions_version_uidx").on(table.version),
    uniqueIndex("recommendation_policy_versions_active_uidx")
      .on(table.isActive)
      .where(sql`${table.isActive}`),
    check("recommendation_policy_versions_version_check", sql`btrim(${table.version}) <> ''`),
    // Without the coalesce a missing weight would make this unknown, and so accepted.
    check(
      "recommendation_policy_versions_weights_check",
      sql`coalesce((${table.weights} ->> 'goalFit')::numeric + (${table.weights} ->> 'riskFit')::numeric + (${table.weights} ->> 'liquidityFit')::numeric + (${table.weights} ->> 'diversificationBenefit')::numeric + (${table.weights} ->> 'quality')::numeric + (${table.weights} ->> 'costEfficiency')::numeric = 100, false)`,
    ),
  ],
).enableRLS();

/** Everything that one request was judged with. Goals, settings, and facts change; this does not. */
export const recommendationSnapshots = pgTable(
  "recommendation_snapshots",
  {
    recommendationRequestId: uuid("recommendation_request_id").primaryKey(),
    version: text("version").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    /** SHA-256 of the input with its keys in alphabetical order. */
    fingerprint: text("fingerprint").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "recommendation_snapshots_request_fk",
      columns: [table.recommendationRequestId],
      foreignColumns: [recommendationRequests.id],
    }).onDelete("cascade"),
    check("recommendation_snapshots_fingerprint_check", sql`${table.fingerprint} ~ '^[0-9a-f]{64}$'`),
  ],
).enableRLS();

/**
 * How far a request has come, one row per step. The number counts up per
 * request, so a client that lost its connection can ask for what came after.
 */
export const recommendationJobEvents = pgTable(
  "recommendation_job_events",
  {
    recommendationRequestId: uuid("recommendation_request_id").notNull(),
    sequence: integer("sequence").notNull(),
    type: text("type").notNull(),
    stage: text("stage"),
    /** Why an attempt failed; a kind, never a message. */
    reason: text("reason"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "recommendation_job_events_pk", columns: [table.recommendationRequestId, table.sequence] }),
    foreignKey({
      name: "recommendation_job_events_request_fk",
      columns: [table.recommendationRequestId],
      foreignColumns: [recommendationRequests.id],
    }).onDelete("cascade"),
    check("recommendation_job_events_sequence_check", sql`${table.sequence} > 0`),
    check("recommendation_job_events_type_check", sql`${table.type} in ('stage', 'retrying', 'completed', 'failed', 'cancelled')`),
    check(
      "recommendation_job_events_stage_check",
      sql`(${table.type} = 'stage') = (${table.stage} is not null) and coalesce(${table.stage} in ('data', 'eligibility', 'scoring', 'allocation', 'explanation', 'validation'), true)`,
    ),
    check(
      "recommendation_job_events_reason_check",
      sql`(${table.type} in ('retrying', 'failed')) = (${table.reason} is not null) and coalesce(${table.reason} in ('timeout', 'error'), true)`,
    ),
  ],
).enableRLS();

export const recommendationCandidates = pgTable(
  "recommendation_candidates",
  {
    id: id(),
    recommendationRequestId: uuid("recommendation_request_id")
      .notNull()
      .references(() => recommendationRequests.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    /** The price it was judged with; null when there was none, which rules it out. */
    marketSnapshotId: uuid("market_snapshot_id")
      .references(() => marketSnapshots.id, { onDelete: "restrict" }),
    eligible: boolean("eligible").notNull(),
    reasonCodes: text("reason_codes").array().notNull(),
    /** The same reasons, each with the value that was found and its limit. */
    reasons: jsonb("reasons").$type<unknown[]>().notNull(),
    metrics: jsonb("metrics").$type<Record<string, unknown>>().notNull(),
    componentScores: jsonb("component_scores")
      .$type<Record<string, string>>()
      .notNull(),
    totalScore: numeric("total_score", { precision: 8, scale: 4 }),
    policyVersion: text("policy_version").notNull(),
    formulaVersion: text("formula_version").notNull(),
    evaluatedAt: instant("evaluated_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "recommendation_candidates_policy_version_fk",
      columns: [table.policyVersion],
      foreignColumns: [recommendationPolicyVersions.version],
    }).onDelete("restrict"),
    uniqueIndex("recommendation_candidates_request_instrument_uidx").on(
      table.recommendationRequestId,
      table.instrumentId,
    ),
    index("recommendation_candidates_instrument_idx").on(table.instrumentId),
    index("recommendation_candidates_market_snapshot_idx").on(
      table.marketSnapshotId,
    ),
    check(
      "recommendation_candidates_score_check",
      sql`${table.totalScore} is null or ${table.totalScore} between 0 and 100`,
    ),
    check(
      "recommendation_candidates_eligible_check",
      sql`${table.eligible} = (cardinality(${table.reasonCodes}) = 0) and (not ${table.eligible} or ${table.marketSnapshotId} is not null)`,
    ),
  ],
).enableRLS();

export const recommendations = pgTable(
  "recommendations",
  {
    id: id(),
    recommendationRequestId: uuid("recommendation_request_id")
      .notNull()
      .references(() => recommendationRequests.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    explanation: jsonb("explanation")
      .$type<Record<string, unknown>>()
      .notNull(),
    confidence: text("confidence").notNull(),
    confidenceReasons: text("confidence_reasons").array().notNull(),
    assumptions: jsonb("assumptions").$type<unknown[]>().notNull(),
    alternatives: jsonb("alternatives").$type<unknown[]>().notNull(),
    invalidationTriggers: jsonb("invalidation_triggers")
      .$type<unknown[]>()
      .notNull(),
    investableCash: money("investable_cash").notNull(),
    unallocatedCash: money("unallocated_cash").notNull(),
    feasibilityGap: money("feasibility_gap").notNull().default("0"),
    /** Both are null when no price was used. */
    dataAsOfOldest: instant("data_as_of_oldest"),
    dataAsOfNewest: instant("data_as_of_newest"),
    modelVersion: text("model_version").notNull(),
    promptVersion: text("prompt_version").notNull(),
    policyVersion: text("policy_version").notNull(),
    formulaVersion: text("formula_version").notNull(),
    schemaVersion: text("schema_version").notNull(),
    snapshotVersion: text("snapshot_version").notNull(),
    validatorVersion: text("validator_version").notNull(),
    /** Who ran the model, and the shape it had to answer in; "none" when no AI took part. */
    aiProvider: text("ai_provider").notNull().default("none"),
    aiOutputVersion: text("ai_output_version").notNull().default("none"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "recommendations_policy_version_fk",
      columns: [table.policyVersion],
      foreignColumns: [recommendationPolicyVersions.version],
    }).onDelete("restrict"),
    uniqueIndex("recommendations_request_uidx").on(
      table.recommendationRequestId,
    ),
    index("recommendations_user_created_idx").on(table.userId, table.createdAt),
    check(
      "recommendations_action_check",
      sql`${table.action} in ('CONSIDER_BUY', 'HOLD', 'WATCH', 'ACCUMULATE_CASH', 'REVIEW', 'INSUFFICIENT_DATA')`,
    ),
    check(
      "recommendations_confidence_check",
      sql`${table.confidence} in ('low', 'medium', 'high')`,
    ),
    check(
      "recommendations_cash_check",
      sql`${table.investableCash} >= 0 and ${table.unallocatedCash} >= 0 and ${table.feasibilityGap} >= 0 and ${table.unallocatedCash} <= ${table.investableCash}`,
    ),
    check(
      "recommendations_data_range_check",
      sql`num_nonnulls(${table.dataAsOfOldest}, ${table.dataAsOfNewest}) in (0, 2) and coalesce(${table.dataAsOfNewest} >= ${table.dataAsOfOldest}, true)`,
    ),
    check(
      "recommendations_alternatives_check",
      sql`jsonb_typeof(${table.alternatives}) = 'array' and jsonb_array_length(${table.alternatives}) <= 3`,
    ),
  ],
).enableRLS();

/**
 * One row per request to a model, written before it is sent. It says what a
 * request cost and how it ended, never what was asked or answered.
 */
/** An initialization vector, a dot, and what AES-GCM made of the text; both in base64url. */
const isEncrypted = (column: AnyPgColumn) => sql`${column} ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$'`;

/** A conversation with the assistant. It is what its messages are; its title is its first question. */
export const assistantThreads = pgTable(
  "assistant_threads",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: instant("created_at").notNull().defaultNow(),
    /** How long it is kept counts from here. */
    lastAskedAt: instant("last_asked_at").notNull().defaultNow(),
  },
  (table) => [
    index("assistant_threads_user_asked_idx").on(table.userId, table.lastAskedAt),
    index("assistant_threads_asked_idx").on(table.lastAskedAt),
  ],
).enableRLS();

/** A question with its answer. The API encrypts what was asked, sent, and answered. */
export const assistantMessages = pgTable(
  "assistant_messages",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").notNull(),
    /** Counts up from 1 per conversation. */
    position: integer("position").notNull(),
    status: text("status").notNull().default("pending"),
    /** Why there is no answer; a kind, never a message. */
    failure: text("failure"),
    question: text("question").notNull(),
    /** What the user allowed for this question. */
    dataKinds: text("data_kinds").array().notNull(),
    instrumentId: uuid("instrument_id").references(() => instruments.id, { onDelete: "set null" }),
    /** What left Iuno for it; null as long as nothing did. */
    sent: text("sent"),
    /** Whether that held entries of the journal, so that later questions do not carry them along. */
    usesJournal: boolean("uses_journal").notNull().default(false),
    answer: text("answer"),
    /** Which key the texts were encrypted with. */
    keyVersion: integer("key_version").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    completedAt: instant("completed_at"),
  },
  (table) => [
    foreignKey({ name: "assistant_messages_thread_fk", columns: [table.threadId], foreignColumns: [assistantThreads.id] }).onDelete("cascade"),
    unique("assistant_messages_thread_position_unique").on(table.threadId, table.position),
    // The next question may build on the answer to this one.
    uniqueIndex("assistant_messages_unfinished_unique").on(table.threadId).where(sql`${table.status} in ('pending', 'running')`),
    index("assistant_messages_user_idx").on(table.userId),
    index("assistant_messages_instrument_idx").on(table.instrumentId),
    index("assistant_messages_key_version_idx").on(table.keyVersion),
    check("assistant_messages_position_check", sql`${table.position} >= 1 and ${table.keyVersion} >= 1`),
    check("assistant_messages_status_check", sql`${table.status} in ('pending', 'running', 'completed', 'failed', 'cancelled')`),
    check("assistant_messages_end_check", sql`(${table.status} in ('pending', 'running')) = (${table.completedAt} is null) and (${table.status} = 'failed') = (${table.failure} is not null) and (${table.status} = 'completed') = (${table.answer} is not null)`),
    check("assistant_messages_data_kinds_check", sql`${table.dataKinds} <@ array['portfolio', 'goals', 'finances', 'risk_profile', 'journal']::text[]`),
    check("assistant_messages_encrypted_check", sql`${isEncrypted(table.question)} and coalesce(${isEncrypted(table.sent)}, true) and coalesce(${isEncrypted(table.answer)}, true)`),
  ],
).enableRLS();

/** What happened to a message, in order. Holds nothing of the question or the answer. */
export const assistantMessageEvents = pgTable(
  "assistant_message_events",
  {
    messageId: uuid("message_id").notNull(),
    sequence: integer("sequence").notNull(),
    type: text("type").notNull(),
    stage: text("stage"),
    /** Why an attempt failed; a kind, never a message. */
    reason: text("reason"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "assistant_message_events_pk", columns: [table.messageId, table.sequence] }),
    foreignKey({ name: "assistant_message_events_message_fk", columns: [table.messageId], foreignColumns: [assistantMessages.id] }).onDelete("cascade"),
    check("assistant_message_events_sequence_check", sql`${table.sequence} > 0`),
    check("assistant_message_events_type_check", sql`${table.type} in ('stage', 'retrying', 'completed', 'failed', 'cancelled')`),
    check("assistant_message_events_stage_check", sql`(${table.type} = 'stage') = (${table.stage} is not null) and coalesce(${table.stage} in ('data', 'answer'), true)`),
    check("assistant_message_events_reason_check", sql`(${table.type} in ('retrying', 'failed')) = (${table.reason} is not null)`),
  ],
).enableRLS();

export const aiUsageEvents = pgTable(
  "ai_usage_events",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    /** At most one of these two, and none once what it was for is deleted. */
    recommendationRequestId: uuid("recommendation_request_id"),
    assistantMessageId: uuid("assistant_message_id"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    /** "running" until it is over, and for good when the process died in between. */
    outcome: text("outcome").notNull().default("running"),
    /** Codes of what was wrong with an answer. Never its words. */
    problems: text("problems").array().notNull().default(sql`'{}'::text[]`),
    /** The most that it could cost, in rupiah. Counts until the real cost is known. */
    reservedCost: money("reserved_cost").notNull(),
    /** In rupiah; null while it is unknown, and when the provider never told. */
    cost: money("cost"),
    costUsd: numeric("cost_usd", { precision: 20, scale: 12 }),
    idrPerUsd: money("idr_per_usd").notNull(),
    inputTokens: integer("input_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    /** Holds the reasoning tokens as well. */
    outputTokens: integer("output_tokens"),
    reasoningTokens: integer("reasoning_tokens"),
    durationMs: integer("duration_ms"),
    traceId: text("trace_id"),
    createdAt: instant("created_at").notNull().defaultNow(),
    completedAt: instant("completed_at"),
  },
  (table) => [
    foreignKey({
      name: "ai_usage_events_request_fk",
      columns: [table.recommendationRequestId],
      foreignColumns: [recommendationRequests.id],
    }).onDelete("set null"),
    foreignKey({ name: "ai_usage_events_message_fk", columns: [table.assistantMessageId], foreignColumns: [assistantMessages.id] }).onDelete("set null"),
    index("ai_usage_events_user_created_idx").on(table.userId, table.createdAt),
    index("ai_usage_events_request_idx").on(table.recommendationRequestId),
    index("ai_usage_events_message_idx").on(table.assistantMessageId),
    check("ai_usage_events_purpose_check", sql`(${table.purpose} = 'recommendation' and ${table.assistantMessageId} is null) or (${table.purpose} = 'assistant' and ${table.recommendationRequestId} is null)`),
    check("ai_usage_events_outcome_check", sql`(${table.outcome} = 'running') = (${table.completedAt} is null)`),
    check("ai_usage_events_cost_check", sql`${table.reservedCost} >= 0 and coalesce(${table.cost} >= 0 and ${table.costUsd} >= 0, ${table.cost} is null and ${table.costUsd} is null)`),
    check("ai_usage_events_tokens_check", sql`num_nulls(${table.inputTokens}, ${table.cachedInputTokens}, ${table.cacheWriteTokens}, ${table.outputTokens}, ${table.reasoningTokens}) in (0, 5) and least(${table.inputTokens}, ${table.cachedInputTokens}, ${table.cacheWriteTokens}, ${table.outputTokens}, ${table.reasoningTokens}, ${table.durationMs}, 0) >= 0`),
  ],
).enableRLS();

export const recommendationAllocations = pgTable(
  "recommendation_allocations",
  {
    recommendationId: uuid("recommendation_id")
      .notNull()
      .references(() => recommendations.id, { onDelete: "cascade" }),
    instrumentId: uuid("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "restrict" }),
    amount: money("amount").notNull(),
    quantity: quantity("quantity").notNull(),
    feeAmount: money("fee_amount").notNull().default("0"),
    /** Set apart in case the price rises before the order is carried out. */
    priceBufferAmount: money("price_buffer_amount").notNull(),
    unitPrice: unitPrice("unit_price").notNull(),
    limitedBy: text("limited_by").notNull(),
    minimumOrder: money("minimum_order").notNull(),
    lotSize: quantity("lot_size").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "recommendation_allocations_pk",
      columns: [table.recommendationId, table.instrumentId],
    }),
    index("recommendation_allocations_instrument_idx").on(table.instrumentId),
    check(
      "recommendation_allocations_values_check",
      sql`${table.amount} > 0 and ${table.quantity} > 0 and ${table.feeAmount} >= 0 and ${table.priceBufferAmount} >= 0 and ${table.unitPrice} > 0 and ${table.minimumOrder} >= 0 and ${table.lotSize} > 0`,
    ),
  ],
).enableRLS();

export const recommendationFactLinks = pgTable(
  "recommendation_fact_links",
  {
    recommendationId: uuid("recommendation_id")
      .notNull()
      .references(() => recommendations.id, { onDelete: "cascade" }),
    factId: uuid("fact_id")
      .notNull()
      .references(() => calculatedFacts.id, { onDelete: "restrict" }),
    contextType: text("context_type").notNull(),
    contextKey: text("context_key").notNull(),
  },
  (table) => [
    primaryKey({
      name: "recommendation_fact_links_pk",
      columns: [
        table.recommendationId,
        table.factId,
        table.contextType,
        table.contextKey,
      ],
    }),
    index("recommendation_fact_links_fact_idx").on(table.factId),
    check(
      "recommendation_fact_links_context_check",
      sql`${table.contextType} in ('reason', 'risk', 'assumption', 'allocation', 'confidence', 'alternative', 'invalidation', 'candidate')`,
    ),
  ],
).enableRLS();

export const decisionLogs = pgTable(
  "decision_logs",
  {
    id: id(),
    recommendationId: uuid("recommendation_id")
      .notNull()
      .references(() => recommendations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    decision: text("decision").notNull(),
    actualAmount: money("actual_amount"),
    reason: text("reason"),
    emotionTag: text("emotion_tag"),
    /** When a deferred decision comes up again. */
    reviewOn: date("review_on"),
    /** The pause of the recommendation, when it was not over yet. */
    pausedUntil: instant("paused_until"),
    decidedAt: instant("decided_at").notNull().defaultNow(),
  },
  (table) => [
    index("decision_logs_user_decided_idx").on(table.userId, table.decidedAt),
    index("decision_logs_recommendation_idx").on(table.recommendationId),
    check(
      "decision_logs_decision_check",
      sql`${table.decision} in ('accept', 'reject', 'defer')`,
    ),
    check(
      "decision_logs_actual_amount_check",
      sql`${table.actualAmount} is null or ${table.actualAmount} >= 0`,
    ),
    check("decision_logs_accept_check", sql`${table.decision} = 'accept' or ${table.actualAmount} is null`),
    check("decision_logs_reason_check", sql`${table.decision} = 'accept' or ${table.reason} is not null`),
    check("decision_logs_review_check", sql`(${table.decision} = 'defer') = (${table.reviewOn} is not null)`),
  ],
).enableRLS();

/** One case that a signal rests on; what else it holds depends on its kind. */
export type StoredEvidence = { key: string; kind?: string; [detail: string]: unknown };

/** A pattern in what the user did. What somebody felt is never repeated here; only the journal has it, encrypted. */
export const behaviorSignals = pgTable(
  "behavior_signals",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    signalType: text("signal_type").notNull(),
    /** Only the keys are left once the user deletes the signal. */
    evidenceReferences: jsonb("evidence_references").$type<StoredEvidence[]>().notNull(),
    /** How many cases could have become evidence. */
    considered: integer("considered").notNull(),
    /** What the user said does not count; it can be brought back. */
    leftOutEvidence: jsonb("left_out_evidence").$type<StoredEvidence[]>().notNull().default([]),
    confidence: ratio("confidence").notNull(),
    formulaVersion: text("formula_version").notNull(),
    status: text("status").notNull().default("active"),
    /** What the user wrote about it. */
    correction: text("correction"),
    version: integer("version").notNull().default(1),
    detectedAt: instant("detected_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    /** When the user last said something about it. */
    correctedAt: instant("corrected_at"),
    /** When there was not enough evidence any more, or it was switched off. */
    endedAt: instant("ended_at"),
    deletedAt: instant("deleted_at"),
  },
  (table) => [
    index("behavior_signals_user_detected_idx").on(table.userId, table.detectedAt),
    // One at a time of each kind; whatever comes up again starts a new one.
    uniqueIndex("behavior_signals_open_unique").on(table.userId, table.signalType)
      .where(sql`${table.endedAt} is null and ${table.deletedAt} is null and ${table.status} <> 'dismissed'`),
    check("behavior_signals_evidence_check", sql`coalesce(jsonb_typeof(${table.evidenceReferences}) = 'array' and jsonb_typeof(${table.leftOutEvidence}) = 'array', false)`),
    check("behavior_signals_counts_check", sql`${table.considered} >= 0 and ${table.version} >= 1`),
    check("behavior_signals_corrected_check", sql`${table.status} = 'active' or ${table.correctedAt} is not null`),
    check(
      "behavior_signals_type_check",
      sql`${table.signalType} in ('fomo', 'loss_aversion', 'recency_bias', 'risk_drift', 'budget_drift')`,
    ),
    check(
      "behavior_signals_confidence_check",
      sql`${table.confidence} between 0 and 1`,
    ),
    check(
      "behavior_signals_status_check",
      sql`${table.status} in ('active', 'confirmed', 'corrected', 'dismissed')`,
    ),
  ],
).enableRLS();

/** The three texts are encrypted by the API; whoever reads this table cannot read them. */
export const journalEntries = pgTable(
  "journal_entries",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recommendationId: uuid("recommendation_id").references(
      () => recommendations.id,
      { onDelete: "set null" },
    ),
    instrumentId: uuid("instrument_id").references(() => instruments.id, { onDelete: "set null" }),
    transactionId: uuid("transaction_id").references(() => transactions.id, { onDelete: "set null" }),
    thesis: text("thesis").notNull(),
    emotion: text("emotion"),
    expectation: text("expectation"),
    /** Which key the texts were encrypted with. */
    keyVersion: integer("key_version").notNull(),
    /** The start of that day in Jakarta. */
    reviewAt: instant("review_at"),
    aiProcessingConsent: boolean("ai_processing_consent").notNull().default(false),
    /** Increases when the user changes something, not when the key is replaced. */
    version: integer("version").notNull().default(1),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    deletedAt: instant("deleted_at"),
  },
  (table) => [
    index("journal_entries_user_created_idx").on(table.userId, table.createdAt),
    index("journal_entries_recommendation_idx").on(table.recommendationId),
    index("journal_entries_instrument_idx").on(table.instrumentId),
    index("journal_entries_transaction_idx").on(table.transactionId),
    index("journal_entries_key_version_idx").on(table.keyVersion),
    check("journal_entries_encrypted_check", sql`${isEncrypted(table.thesis)} and coalesce(${isEncrypted(table.emotion)}, true) and coalesce(${isEncrypted(table.expectation)}, true)`),
    check("journal_entries_version_check", sql`${table.version} >= 1 and ${table.keyVersion} >= 1`),
  ],
).enableRLS();

/**
 * Looking back at a decision. One that is open belongs to the review date of a
 * journal entry or to a decision that was put off, and moves along with it.
 */
export const outcomeReviews = pgTable(
  "outcome_reviews",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id").references(() => decisionLogs.id, { onDelete: "cascade" }),
    /** As a date in Jakarta. */
    dueOn: date("due_on").notNull(),
    notifiedAt: instant("notified_at"),
    completedAt: instant("completed_at"),
    /** What the user answers. */
    thesisStatus: text("thesis_status"),
    triggersChecked: boolean("triggers_checked"),
    /** Encrypted, with the key of that version. */
    lesson: text("lesson"),
    keyVersion: integer("key_version"),
    /** How the decision was made and what became of it, as it was known when the review was completed. */
    process: jsonb("process").$type<unknown[]>(),
    outcomes: jsonb("outcomes").$type<unknown[]>(),
    formulaVersion: text("formula_version"),
    version: integer("version").notNull().default(1),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("outcome_reviews_user_completed_idx").on(table.userId, table.completedAt),
    index("outcome_reviews_open_idx").on(table.userId, table.dueOn).where(sql`${table.completedAt} is null`),
    uniqueIndex("outcome_reviews_open_entry_unique").on(table.journalEntryId).where(sql`${table.completedAt} is null`),
    uniqueIndex("outcome_reviews_open_decision_unique").on(table.decisionId).where(sql`${table.completedAt} is null`),
    index("outcome_reviews_entry_idx").on(table.journalEntryId),
    index("outcome_reviews_decision_idx").on(table.decisionId),
    index("outcome_reviews_key_version_idx").on(table.keyVersion),
    check("outcome_reviews_source_check", sql`num_nonnulls(${table.journalEntryId}, ${table.decisionId}) = 1`),
    check(
      "outcome_reviews_completed_check",
      sql`num_nonnulls(${table.completedAt}, ${table.thesisStatus}, ${table.triggersChecked}, ${table.process}, ${table.outcomes}, ${table.formulaVersion}) = case when ${table.completedAt} is null then 0 else 6 end`,
    ),
    check("outcome_reviews_thesis_status_check", sql`${table.thesisStatus} in ('holds', 'changed', 'broken')`),
    check("outcome_reviews_lesson_check", sql`(${table.lesson} is null) = (${table.keyVersion} is null) and (${table.lesson} is null or (${isEncrypted(table.lesson)} and ${table.completedAt} is not null))`),
    check("outcome_reviews_facts_check", sql`coalesce(jsonb_typeof(${table.process}), 'array') = 'array' and coalesce(jsonb_typeof(${table.outcomes}), 'array') = 'array'`),
    check("outcome_reviews_version_check", sql`${table.version} >= 1`),
  ],
).enableRLS();

/**
 * What was changed on a device without a connection, and how that ended. The row
 * stays, so that an operation is never applied twice; its payload does not.
 */
export const syncOperations = pgTable(
  "sync_operations",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientOperationId: text("client_operation_id").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    operation: text("operation").notNull(),
    /** Null when there is nothing in it, or once it was kept long enough. What belongs to the journal is encrypted. */
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    /** Which key an encrypted payload was encrypted with. */
    keyVersion: integer("key_version"),
    payloadHash: text("payload_hash").notNull(),
    status: text("status").notNull().default("pending"),
    /** What a completed one did, and the version that it left behind. */
    outcome: text("outcome"),
    entityVersion: integer("entity_version"),
    attemptCount: integer("attempt_count").notNull().default(0),
    /** Not used: a conflict is worked out from the payload and what is stored now, so that it cannot get out of date. */
    conflict: jsonb("conflict").$type<Record<string, unknown>>(),
    lastErrorCode: text("last_error_code"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    completedAt: instant("completed_at"),
  },
  (table) => [
    uniqueIndex("sync_operations_user_client_operation_uidx").on(
      table.userId,
      table.clientOperationId,
    ),
    index("sync_operations_user_status_created_idx").on(
      table.userId,
      table.status,
      table.createdAt,
    ),
    check(
      "sync_operations_operation_check",
      sql`${table.operation} in ('create', 'update', 'delete')`,
    ),
    check(
      "sync_operations_status_check",
      sql`${table.status} in ('pending', 'processing', 'completed', 'failed', 'conflict', 'dead_letter')`,
    ),
    check(
      "sync_operations_attempt_count_check",
      sql`${table.attemptCount} >= 0`,
    ),
    check("sync_operations_entity_type_check", sql`${table.entityType} in ('transaction', 'journal_entry')`),
    check("sync_operations_outcome_check", sql`(${table.status} = 'completed') = (${table.outcome} is not null) and (${table.status} = 'completed') = (${table.completedAt} is not null) and coalesce(${table.outcome} in ('applied', 'merged', 'server_kept', 'custom'), true)`),
    check("sync_operations_encrypted_check", sql`(${table.keyVersion} is not null) = (${table.entityType} = 'journal_entry' and ${table.payload} is not null) and (${table.keyVersion} is null or coalesce(${table.payload} - 'sealed' = '{}'::jsonb and ${table.payload} ->> 'sealed' ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{64,}$', false))`),
  ],
).enableRLS();

/**
 * What a device has to fetch: everything that can be used without a connection,
 * once, numbered per user in the order in which it last changed. A trigger keeps
 * it. An entry stays when what it is about is purged, so that a device that comes
 * back much later still learns about that.
 */
export const syncChanges = pgTable(
  "sync_changes",
  {
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    changeNumber: bigint("change_number", { mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entityType, table.entityId] }),
    uniqueIndex("sync_changes_user_number_uidx").on(table.userId, table.changeNumber),
    check("sync_changes_entity_type_check", sql`${table.entityType} in ('transaction', 'journal_entry')`),
    check("sync_changes_number_check", sql`${table.changeNumber} >= 1`),
  ],
).enableRLS();

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeHash: text("before_hash"),
    afterHash: text("after_hash"),
    traceId: text("trace_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
    occurredAt: instant("occurred_at").notNull().defaultNow(),
  },
  (table) => [
    index("audit_events_user_occurred_idx").on(table.userId, table.occurredAt),
    index("audit_events_entity_idx").on(table.entityType, table.entityId),
    index("audit_events_trace_idx").on(table.traceId),
    check(
      "audit_events_actor_type_check",
      sql`${table.actorType} in ('user', 'system', 'worker', 'provider')`,
    ),
    check(
      "audit_events_hash_check",
      sql`${table.beforeHash} is not null or ${table.afterHash} is not null`,
    ),
  ],
).enableRLS();

/**
 * Figures about the economy, in percent a year. Everyone shares them, and a
 * correction is a new version.
 */
export const indicatorValues = pgTable(
  "indicator_values",
  {
    id: id(),
    indicator: text("indicator").notNull(),
    /** The day it applies from, or the last day of the period it describes. */
    asOf: date("as_of").notNull(),
    version: integer("version").notNull().default(1),
    value: numeric("value", { precision: 9, scale: 4 }).notNull(),
    source: text("source").notNull(),
    receivedAt: instant("received_at").notNull().defaultNow(),
  },
  (table) => [uniqueIndex("indicator_values_version_uidx").on(table.indicator, table.asOf, table.version)],
).enableRLS();

/**
 * Every answer of a source that is asked automatically, as it came. It also
 * tells whether a source is down, so that this survives a restart.
 */
export const dataFetches = pgTable(
  "data_fetches",
  {
    id: id(),
    provider: text("provider").notNull(),
    instrumentId: uuid("instrument_id").references(() => instruments.id, { onDelete: "restrict" }),
    outcome: text("outcome").notNull(),
    /** Why it failed or was not used. A code, never the text of the source. */
    reason: text("reason"),
    rawPayload: jsonb("raw_payload").$type<unknown>(),
    receivedAt: instant("received_at").notNull().defaultNow(),
  },
  (table) => [
    index("data_fetches_provider_received_idx").on(table.provider, table.receivedAt),
    index("data_fetches_instrument_received_idx").on(table.instrumentId, table.receivedAt),
    check("data_fetches_outcome_check", sql`${table.outcome} in ('stored', 'unchanged', 'held', 'failed')`),
    check("data_fetches_reason_check", sql`(${table.outcome} in ('held', 'failed')) = (${table.reason} is not null)`),
  ],
).enableRLS();

/**
 * Work that runs outside a request. The row decides whether a job may run, so
 * a message that arrives twice does nothing the second time.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    type: text("type").notNull(),
    /** Identifiers only. Whatever else the work needs is read when it runs. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    /** Whose data it works on; null for the data that everyone shares. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("queued"),
    /** The same work is accepted once per key. */
    dedupeKey: text("dedupe_key"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull(),
    runAfter: instant("run_after").notNull().defaultNow(),
    /** While running: after this the worker counts as lost. */
    lockedUntil: instant("locked_until"),
    /** Why the last attempt failed. A code, never a message, which could hold data. */
    errorCode: text("error_code"),
    /** Of the request that asked for it; null for work that nobody asked for, which has its own ID instead. */
    traceId: text("trace_id"),
    createdAt: instant("created_at").notNull().defaultNow(),
    finishedAt: instant("finished_at"),
  },
  (table) => [
    uniqueIndex("jobs_type_dedupe_key_uidx").on(table.type, table.dedupeKey),
    index("jobs_status_run_after_idx").on(table.status, table.runAfter),
    index("jobs_user_idx").on(table.userId),
    check("jobs_status_check", sql`${table.status} in ('queued', 'running', 'succeeded', 'dead')`),
    check("jobs_attempts_check", sql`${table.attempts} between 0 and ${table.maxAttempts} and ${table.maxAttempts} > 0`),
    check("jobs_running_check", sql`(${table.status} = 'running') = (${table.lockedUntil} is not null)`),
    check("jobs_finished_check", sql`(${table.status} in ('succeeded', 'dead')) = (${table.finishedAt} is not null)`),
  ],
).enableRLS();

export const jobAttempts = pgTable(
  "job_attempts",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    status: text("status").notNull().default("running"),
    errorCode: text("error_code"),
    startedAt: instant("started_at").notNull().defaultNow(),
    finishedAt: instant("finished_at"),
  },
  (table) => [
    uniqueIndex("job_attempts_job_number_uidx").on(table.jobId, table.number),
    check("job_attempts_status_check", sql`${table.status} in ('running', 'succeeded', 'failed', 'lost')`),
  ],
).enableRLS();

/**
 * A copy of everything about one user, to take along. Only the session that asked
 * for it can fetch it, so it goes when that session ends.
 */
export const dataExports = pgTable(
  "data_exports",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => authSessions.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("queued"),
    requestedAt: instant("requested_at").notNull().defaultNow(),
    completedAt: instant("completed_at"),
    /** The parts are removed then. */
    expiresAt: instant("expires_at").notNull(),
    sizeBytes: integer("size_bytes"),
    partCount: integer("part_count"),
    /** Which key the parts are encrypted with. */
    keyVersion: integer("key_version"),
  },
  (table) => [
    uniqueIndex("data_exports_session_uidx").on(table.sessionId),
    index("data_exports_user_idx").on(table.userId),
    index("data_exports_expires_idx").on(table.expiresAt),
    check("data_exports_status_check", sql`${table.status} in ('queued', 'ready', 'failed')`),
    check("data_exports_completed_check", sql`(${table.status} = 'queued') = (${table.completedAt} is null)`),
    check("data_exports_ready_check", sql`num_nonnulls(${table.sizeBytes}, ${table.partCount}, ${table.keyVersion}) = case when ${table.status} = 'ready' then 3 else 0 end`),
    check("data_exports_size_check", sql`${table.sizeBytes} > 0 and ${table.partCount} > 0`),
  ],
).enableRLS();

/** The file of an export in encrypted pieces, so that none of them is large. */
export const dataExportParts = pgTable(
  "data_export_parts",
  {
    exportId: uuid("export_id")
      .notNull()
      .references(() => dataExports.id, { onDelete: "cascade" }),
    /** From 0. */
    number: integer("number").notNull(),
    content: bytes("content").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.exportId, table.number] }),
    check("data_export_parts_number_check", sql`${table.number} >= 0`),
  ],
).enableRLS();

/**
 * That an account is going to be deleted, and afterwards the proof that it was.
 * By then nothing is left that says whose it was: only the user knows the ID.
 */
export const accountDeletions = pgTable(
  "account_deletions",
  {
    id: id(),
    /** Null once everything is gone. */
    userId: uuid("user_id").references(() => users.id),
    requestedAt: instant("requested_at").notNull().defaultNow(),
    /** Until then it can be called off. */
    scheduledFor: instant("scheduled_for").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (table) => [
    uniqueIndex("account_deletions_user_uidx").on(table.userId),
    index("account_deletions_scheduled_idx").on(table.scheduledFor).where(sql`${table.deletedAt} is null`),
    check("account_deletions_done_check", sql`(${table.userId} is null) = (${table.deletedAt} is not null)`),
    check("account_deletions_grace_check", sql`${table.scheduledFor} >= ${table.requestedAt} + interval '168 hours'`),
  ],
).enableRLS();

/**
 * What only the browser knows about how Iuno is used. Everything else is worked
 * out from the tables above, see docs/observability.md. There is no column that
 * could hold an amount or a text.
 */
export const productEvents = pgTable(
  "product_events",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The recommendation, or the visit: a random number that a tab has until it is closed. */
    subjectId: uuid("subject_id").notNull(),
    durationMs: integer("duration_ms"),
    occurredAt: instant("occurred_at").notNull().defaultNow(),
  },
  (table) => [
    // The first time counts.
    uniqueIndex("product_events_subject_uidx").on(table.userId, table.name, table.subjectId),
    index("product_events_occurred_idx").on(table.occurredAt),
    check("product_events_name_check", sql`${table.name} in ('app_started', 'app_crashed', 'dashboard_shown', 'recommendation_opened')`),
    check("product_events_duration_check", sql`(${table.durationMs} is not null) = (${table.name} = 'dashboard_shown') and coalesce(${table.durationMs} between 0 and 600000, true)`),
  ],
).enableRLS();

export const coreTables = [
  users,
  financialProfiles,
  riskAssessments,
  consents,
  userSettings,
  onboardingProgress,
  goals,
  instruments,
  corporateActions,
  marketSnapshots,
  watchlistItems,
  alerts,
  notifications,
  notificationSettings,
  pushSubscriptions,
  importBatches,
  importRows,
  importMappings,
  transactions,
  idempotencyRecords,
  holdingSnapshots,
  holdingSnapshotPositions,
  calculatedFacts,
  recommendationRequests,
  recommendationPolicyVersions,
  recommendationSnapshots,
  recommendationJobEvents,
  recommendationCandidates,
  recommendations,
  recommendationAllocations,
  recommendationFactLinks,
  assistantThreads,
  assistantMessages,
  assistantMessageEvents,
  aiUsageEvents,
  decisionLogs,
  behaviorSignals,
  journalEntries,
  outcomeReviews,
  syncOperations,
  syncChanges,
  auditEvents,
  indicatorValues,
  dataFetches,
  jobs,
  jobAttempts,
  dataExports,
  dataExportParts,
  accountDeletions,
  productEvents,
] as const;
