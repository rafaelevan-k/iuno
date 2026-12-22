export {
  connectAccountToOwner,
  findAccountMethods,
  findUserIdByAccount,
  resetAccountPassword,
  type OwnerIdentity,
  type PasswordReset,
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
  type LatestMarketSnapshotRow,
  type ManualInstrumentRecord,
  type PortfolioTransactionRow,
  type TransactionWriteRecord,
} from "./portfolio.js";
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
