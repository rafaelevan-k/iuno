import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { authTables } from "./auth.js";
import {
  auditEvents,
  calculatedFacts,
  coreTables,
  financialProfiles,
  holdingSnapshots,
  marketSnapshots,
  recommendations,
  transactions,
} from "./core.js";

describe("core database schema", () => {
  it("defines every PRD core entity plus normalized supporting tables", () => {
    expect(coreTables.map((table) => getTableConfig(table).name)).toEqual([
      "users",
      "financial_profiles",
      "risk_assessments",
      "consents",
      "user_settings",
      "onboarding_progress",
      "goals",
      "instruments",
      "corporate_actions",
      "market_snapshots",
      "watchlist_items",
      "alerts",
      "notifications",
      "notification_settings",
      "push_subscriptions",
      "import_batches",
      "import_rows",
      "import_mappings",
      "transactions",
      "idempotency_records",
      "holding_snapshots",
      "holding_snapshot_positions",
      "calculated_facts",
      "recommendation_requests",
      "recommendation_policy_versions",
      "recommendation_snapshots",
      "recommendation_job_events",
      "recommendation_candidates",
      "recommendations",
      "recommendation_allocations",
      "recommendation_fact_links",
      "assistant_threads",
      "assistant_messages",
      "assistant_message_events",
      "ai_usage_events",
      "decision_logs",
      "behavior_signals",
      "journal_entries",
      "outcome_reviews",
      "sync_operations",
      "sync_changes",
      "audit_events",
      "indicator_values",
      "data_fetches",
      "jobs",
      "job_attempts",
      "data_exports",
      "data_export_parts",
      "account_deletions",
      "product_events",
    ]);
  });

  it("enables RLS on every table in the exposed public schema", () => {
    for (const table of [...authTables, ...coreTables]) {
      expect(getTableConfig(table).enableRLS).toBe(true);
    }
  });

  it("uses exact numeric columns for every representative monetary value", () => {
    for (const column of [
      financialProfiles.monthlyIncome,
      transactions.grossAmount,
      holdingSnapshots.totalValue,
      recommendations.investableCash,
    ]) {
      expect(column.getSQLType()).toBe("numeric(20, 2)");
      expect(column.dataType).toBe("string");
    }
  });

  it("uses timezone-aware timestamps for point-in-time and audit data", () => {
    for (const column of [
      marketSnapshots.asOf,
      marketSnapshots.receivedAt,
      calculatedFacts.asOf,
      holdingSnapshots.asOf,
      auditEvents.occurredAt,
    ]) {
      expect(column.getSQLType()).toBe("timestamp with time zone");
    }
  });
});
