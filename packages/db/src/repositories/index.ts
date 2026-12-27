export {
  connectAccountToOwner,
  findAccountMethods,
  findUserIdByAccount,
  resetAccountPassword,
  type OwnerIdentity,
  type PasswordReset,
  listUserIds,
  deleteExpiredSignIns,
} from "./accounts.js";
import type { IunoDatabase } from "../client.js";

export type RepositoryContext = {
  db: IunoDatabase;
};
export {
  FinancialProfileRepository,
  type FinancialProfileRecord,
  type FinancialProfileRow,
} from "./financial-profiles.js";
export {
  deleteExpiredIdempotencyRecords,
  IdempotencyRepository,
  type IdempotencyClaim,
  type IdempotentRequest,
  type StoredResponse,
} from "./idempotency.js";
export {
  PortfolioRepository,
  type GoalTargetRow,
  type LatestMarketSnapshotRow,
  type ManualInstrumentRecord,
  type PortfolioTransactionRow,
  type TransactionAuditRow,
  type TransactionListOptions,
  type TransactionPosition,
  type TransactionWriteRecord,
} from "./portfolio.js";
export {
  deleteExpiredImportPreviews,
  ImportRepository,
  type ImportBatchRow,
  type ImportMappingRow,
  type ImportPreviewRecord,
  type ImportRowRecord,
} from "./imports.js";
export {
  InstrumentRepository,
  type CatalogInstrumentRow,
  type InstrumentFactsRecord,
  type InstrumentIdentityRecord,
  type InstrumentListOptions,
  type InstrumentPosition,
  type InstrumentSort,
} from "./instruments.js";
export { findLatestPrices } from "./price-queries.js";
export {
  CorporateActionRepository,
  type CorporateActionRecord,
} from "./corporate-actions.js";
export type { CorporateActionRow } from "./corporate-action-queries.js";
export { readMarketHistory, type MarketHistory } from "./market-history.js";
export {
  PriceRepository,
  type PriceHistoryOptions,
  type PricePosition,
  type PriceRecord,
  type PriceRow,
  type UnitPriceRow,
} from "./prices.js";
export { deleteOldJobs, JobOverviewRepository, JobRepository, WORKER_LOST, type ClaimedJob, type DeadJobRow, type JobCounts, type LostJob, type NewJob } from "./jobs.js";
export {
  DataFetchRepository,
  deleteOldDataFetches,
  type DataFetchRecord,
  type HeldFetchRow,
  type ProviderStateRow,
} from "./data-fetches.js";
export { IndicatorRepository, type IndicatorRecord, type IndicatorRow } from "./indicators.js";
export {
  listWatchingUserIds,
  NotificationRepository,
  PUSH_NOTIFICATION,
  WatchlistRepository,
  type AlertRecord,
  type AlertRow,
  type NotificationPosition,
  type NotificationRecord,
  type NotificationRow,
  type WatchlistItemRecord,
  type WatchlistItemRow,
} from "./watchlist.js";
export {
  NotificationSettingsRepository,
  PushSubscriptionRepository,
  type NotificationSettingsRow,
  type PushSubscriptionRow,
} from "./push.js";
export {
  HoldingSnapshotRepository,
  type HoldingSnapshotPositionRecord,
  type HoldingSnapshotRecord,
  type LatestHoldingSnapshotRow,
} from "./holding-snapshots.js";
export { ConsentRepository, type ConsentEntry, type ConsentRow } from "./consents.js";
export { OnboardingRepository, type OnboardingProgressRow } from "./onboarding.js";
export {
  UserSettingsRepository,
  type UserSettingsRecord,
  type UserSettingsRow,
} from "./settings.js";
export {
  GoalRepository,
  type GoalPosition,
  type GoalRecord,
  type GoalRow,
  type GoalStatus,
  type GoalTransactionRow,
} from "./goals.js";
export {
  RiskAssessmentRepository,
  type RiskAssessmentRecord,
  type RiskAssessmentRow,
} from "./risk-assessments.js";
export { MetricRepository, type InstrumentFactRow } from "./metrics.js";
export {
  RecommendationPolicyRepository,
  type RecommendationPolicyRecord,
  type RecommendationPolicyRow,
} from "./recommendation-policies.js";
export {
  RecommendationRepository,
  type PersonalFactRecord,
  type RecommendationAllocationRow,
  type RecommendationCandidateRow,
  type RecommendationDetailRow,
  type RecommendationFactLink,
  type RecommendationFactRow,
  type RecommendationListRow,
  type RecommendationPosition,
  type RecommendationRecord,
  type RecommendationRequestRecord,
  type RecommendationRequestRow,
  type RecommendationFailure,
  type RecommendationJobEventRow,
  type RecommendationProgress,
  type RecommendationRequestStatus,
  type RecommendationSnapshotRow,
  type RecommendationStage,
} from "./recommendations.js";
export {
  BehaviorSignalRepository,
  purgeDeletedBehaviorSignals,
  type BehaviorSignalAnswer,
  type BehaviorSignalFinding,
  type BehaviorSignalListOptions,
  type BehaviorSignalPosition,
  type BehaviorSignalRow,
  type BehaviorSignalStatus,
} from "./behavior.js";
export { DecisionRepository, type DecisionRecord, type DecisionRow } from "./decisions.js";
export {
  countJournalKeys,
  encryptJournalAgain,
  JournalRepository,
  purgeDeletedJournalEntries,
  type JournalEntryDetailRow,
  type JournalEntryRecord,
  type JournalEmotionRow,
  type JournalEntryRow,
  type JournalListOptions,
  type JournalPosition,
  type JournalTexts,
} from "./journal.js";
export {
  countReviewKeys,
  encryptReviewsAgain,
  listUserIdsWithNewDueReviews,
  OutcomeReviewRepository,
  type OutcomeReviewAnswer,
  type OutcomeReviewDetailRow,
  type OutcomeReviewListOptions,
  type OutcomeReviewRow,
  type OutcomeReviewSource,
} from "./outcome-reviews.js";
export {
  countSyncKeys,
  encryptSyncAgain,
  purgeSyncPayloads,
  SyncRepository,
  type SyncChangeRow,
  type SyncEnding,
  type SyncOperationIdentity,
  type SyncOperationRow,
  type SyncPayload,
} from "./sync.js";
export { AiUsageRepository, deleteOldAiUsage, type AiModelUsage, type AiMonth, type AiOutcome, type AiReservation, type AiSubject } from "./ai-usage.js";
export {
  AssistantRepository,
  countAssistantKeys,
  deleteOldConversations,
  encryptAssistantAgain,
  type AssistantEventRow,
  type AssistantMessageDetail,
  type AssistantMessageRow,
  type AssistantMessageStatus,
  type AssistantProgress,
  type AssistantQuestionRecord,
  type AssistantTexts,
  type AssistantThreadListRow,
  type AssistantThreadPosition,
  type AssistantThreadRow,
} from "./assistant.js";
export {
  DataExportRepository,
  deleteExpiredDataExports,
  type DataExportFile,
  type DataExportRow,
} from "./data-exports.js";
export { deleteOldProductEvents, ProductEventRepository, type NewProductEvent } from "./product-events.js";
export { AccountDeletionRepository, listDueAccountDeletions, purgeAccount, type AccountDeletionRow } from "./account-deletions.js";
