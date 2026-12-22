CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"before_hash" text,
	"after_hash" text,
	"trace_id" text,
	"metadata" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_events_actor_type_check" CHECK ("audit_events"."actor_type" in ('user', 'system', 'worker', 'provider')),
	CONSTRAINT "audit_events_hash_check" CHECK ("audit_events"."before_hash" is not null or "audit_events"."after_hash" is not null)
);
--> statement-breakpoint
ALTER TABLE "audit_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "behavior_signals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"signal_type" text NOT NULL,
	"evidence_references" jsonb NOT NULL,
	"confidence" numeric(12, 10) NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"correction" text,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"corrected_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "behavior_signals_type_check" CHECK ("behavior_signals"."signal_type" in ('fomo', 'loss_aversion', 'recency_bias', 'risk_drift', 'budget_drift')),
	CONSTRAINT "behavior_signals_confidence_check" CHECK ("behavior_signals"."confidence" between 0 and 1),
	CONSTRAINT "behavior_signals_status_check" CHECK ("behavior_signals"."status" in ('active', 'confirmed', 'corrected', 'dismissed'))
);
--> statement-breakpoint
ALTER TABLE "behavior_signals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "calculated_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"instrument_id" uuid,
	"holding_snapshot_id" uuid,
	"market_snapshot_id" uuid,
	"fact_type" text NOT NULL,
	"numeric_value" numeric(30, 12),
	"text_value" text,
	"json_value" jsonb,
	"unit" text,
	"as_of" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"formula_version" text NOT NULL,
	"snapshot_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calculated_facts_single_value_check" CHECK (num_nonnulls("calculated_facts"."numeric_value", "calculated_facts"."text_value", "calculated_facts"."json_value") = 1),
	CONSTRAINT "calculated_facts_received_check" CHECK ("calculated_facts"."received_at" >= "calculated_facts"."as_of")
);
--> statement-breakpoint
ALTER TABLE "calculated_facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "decision_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recommendation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"actual_amount" numeric(20, 2),
	"reason" text,
	"emotion_tag" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decision_logs_decision_check" CHECK ("decision_logs"."decision" in ('accept', 'reject', 'defer')),
	CONSTRAINT "decision_logs_actual_amount_check" CHECK ("decision_logs"."actual_amount" is null or "decision_logs"."actual_amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "decision_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "financial_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"monthly_income" numeric(20, 2) NOT NULL,
	"monthly_expenses" numeric(20, 2) NOT NULL,
	"total_debt" numeric(20, 2) NOT NULL,
	"emergency_fund_current" numeric(20, 2) NOT NULL,
	"emergency_fund_target" numeric(20, 2) NOT NULL,
	"investable_budget" numeric(20, 2) NOT NULL,
	"liquidity_need" numeric(20, 2) DEFAULT '0' NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "financial_profiles_version_check" CHECK ("financial_profiles"."version" > 0),
	CONSTRAINT "financial_profiles_currency_check" CHECK ("financial_profiles"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "financial_profiles_amounts_check" CHECK ("financial_profiles"."monthly_income" >= 0 and "financial_profiles"."monthly_expenses" >= 0 and "financial_profiles"."total_debt" >= 0 and "financial_profiles"."emergency_fund_current" >= 0 and "financial_profiles"."emergency_fund_target" >= 0 and "financial_profiles"."investable_budget" >= 0 and "financial_profiles"."liquidity_need" >= 0),
	CONSTRAINT "financial_profiles_effective_range_check" CHECK ("financial_profiles"."effective_to" is null or "financial_profiles"."effective_to" > "financial_profiles"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "financial_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"target_amount" numeric(20, 2) NOT NULL,
	"target_date" date NOT NULL,
	"priority" smallint NOT NULL,
	"liquidity_need" numeric(20, 2) DEFAULT '0' NOT NULL,
	"target_allocation" jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "goals_currency_check" CHECK ("goals"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "goals_target_amount_check" CHECK ("goals"."target_amount" > 0),
	CONSTRAINT "goals_priority_check" CHECK ("goals"."priority" between 1 and 5),
	CONSTRAINT "goals_liquidity_need_check" CHECK ("goals"."liquidity_need" >= 0),
	CONSTRAINT "goals_status_check" CHECK ("goals"."status" in ('active', 'paused', 'completed', 'archived'))
);
--> statement-breakpoint
ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "holding_snapshot_positions" (
	"holding_snapshot_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"market_snapshot_id" uuid,
	"quantity" numeric(24, 8) NOT NULL,
	"average_cost" numeric(20, 2) NOT NULL,
	"cost_basis" numeric(20, 2) NOT NULL,
	"market_value" numeric(20, 2) NOT NULL,
	"realized_pnl" numeric(20, 2) NOT NULL,
	"unrealized_pnl" numeric(20, 2) NOT NULL,
	"income_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"fee_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"allocation" numeric(12, 10) NOT NULL,
	CONSTRAINT "holding_snapshot_positions_pk" PRIMARY KEY("holding_snapshot_id","instrument_id"),
	CONSTRAINT "holding_snapshot_positions_values_check" CHECK ("holding_snapshot_positions"."quantity" >= 0 and "holding_snapshot_positions"."average_cost" >= 0 and "holding_snapshot_positions"."cost_basis" >= 0 and "holding_snapshot_positions"."market_value" >= 0 and "holding_snapshot_positions"."income_amount" >= 0 and "holding_snapshot_positions"."fee_amount" >= 0 and "holding_snapshot_positions"."tax_amount" >= 0 and "holding_snapshot_positions"."allocation" between 0 and 1)
);
--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "holding_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid,
	"as_of" timestamp with time zone NOT NULL,
	"transaction_cutoff_at" timestamp with time zone NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"total_cost" numeric(20, 2) NOT NULL,
	"total_value" numeric(20, 2) NOT NULL,
	"cash_balance" numeric(20, 2) NOT NULL,
	"realized_pnl" numeric(20, 2) NOT NULL,
	"unrealized_pnl" numeric(20, 2) NOT NULL,
	"formula_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holding_snapshots_currency_check" CHECK ("holding_snapshots"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "holding_snapshots_values_check" CHECK ("holding_snapshots"."total_cost" >= 0 and "holding_snapshots"."total_value" >= 0 and "holding_snapshots"."cash_balance" >= 0)
);
--> statement-breakpoint
ALTER TABLE "holding_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "instruments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_id" text NOT NULL,
	"asset_class" text NOT NULL,
	"symbol" text,
	"name" text NOT NULL,
	"issuer_or_manager" text NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"minimum_order" numeric(20, 2) NOT NULL,
	"lot_size" numeric(24, 8) DEFAULT '1' NOT NULL,
	"fee_schedule" jsonb NOT NULL,
	"risk_level" smallint,
	"horizon_months_minimum" integer,
	"liquidity_terms" jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "instruments_asset_class_check" CHECK ("instruments"."asset_class" in ('cash', 'money_market_fund', 'bond_fund', 'equity_fund', 'government_bond', 'corporate_bond', 'equity')),
	CONSTRAINT "instruments_currency_check" CHECK ("instruments"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "instruments_minimum_order_check" CHECK ("instruments"."minimum_order" >= 0),
	CONSTRAINT "instruments_lot_size_check" CHECK ("instruments"."lot_size" > 0),
	CONSTRAINT "instruments_risk_level_check" CHECK ("instruments"."risk_level" is null or "instruments"."risk_level" between 1 and 7),
	CONSTRAINT "instruments_horizon_check" CHECK ("instruments"."horizon_months_minimum" is null or "instruments"."horizon_months_minimum" >= 0),
	CONSTRAINT "instruments_status_check" CHECK ("instruments"."status" in ('active', 'suspended', 'matured', 'delisted', 'unavailable'))
);
--> statement-breakpoint
ALTER TABLE "instruments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"recommendation_id" uuid,
	"thesis" text NOT NULL,
	"emotion" text,
	"expectation" text,
	"review_at" timestamp with time zone,
	"ai_processing_consent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "journal_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "market_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instrument_id" uuid NOT NULL,
	"source" text NOT NULL,
	"source_record_id" text,
	"as_of" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"quality_status" text NOT NULL,
	"quality_issues" text[] NOT NULL,
	"raw_payload" jsonb NOT NULL,
	"normalized_values" jsonb NOT NULL,
	"normalization_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_snapshots_quality_status_check" CHECK ("market_snapshots"."quality_status" in ('valid', 'warning', 'stale', 'invalid')),
	CONSTRAINT "market_snapshots_received_check" CHECK ("market_snapshots"."received_at" >= "market_snapshots"."as_of")
);
--> statement-breakpoint
ALTER TABLE "market_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recommendation_allocations" (
	"recommendation_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"amount" numeric(20, 2) NOT NULL,
	"quantity" numeric(24, 8) NOT NULL,
	"fee_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"minimum_order" numeric(20, 2) NOT NULL,
	"lot_size" numeric(24, 8) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_allocations_pk" PRIMARY KEY("recommendation_id","instrument_id"),
	CONSTRAINT "recommendation_allocations_values_check" CHECK ("recommendation_allocations"."amount" > 0 and "recommendation_allocations"."quantity" > 0 and "recommendation_allocations"."fee_amount" >= 0 and "recommendation_allocations"."minimum_order" >= 0 and "recommendation_allocations"."lot_size" > 0)
);
--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recommendation_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recommendation_request_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"market_snapshot_id" uuid NOT NULL,
	"eligible" boolean NOT NULL,
	"reason_codes" text[] NOT NULL,
	"metrics" jsonb NOT NULL,
	"component_scores" jsonb NOT NULL,
	"total_score" numeric(8, 4),
	"policy_version" text NOT NULL,
	"formula_version" text NOT NULL,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_candidates_score_check" CHECK ("recommendation_candidates"."total_score" is null or "recommendation_candidates"."total_score" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "recommendation_candidates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recommendation_fact_links" (
	"recommendation_id" uuid NOT NULL,
	"fact_id" uuid NOT NULL,
	"context_type" text NOT NULL,
	"context_key" text NOT NULL,
	CONSTRAINT "recommendation_fact_links_pk" PRIMARY KEY("recommendation_id","fact_id","context_type","context_key"),
	CONSTRAINT "recommendation_fact_links_context_check" CHECK ("recommendation_fact_links"."context_type" in ('reason', 'risk', 'allocation', 'confidence', 'alternative', 'invalidation'))
);
--> statement-breakpoint
ALTER TABLE "recommendation_fact_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recommendation_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid,
	"holding_snapshot_id" uuid,
	"financial_profile_id" uuid NOT NULL,
	"risk_assessment_id" uuid NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"budget_amount" numeric(20, 2) NOT NULL,
	"confirmed_free_cash" numeric(20, 2) NOT NULL,
	"horizon_months" integer NOT NULL,
	"requested_asset_class" text,
	"constraints" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"idempotency_key" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "recommendation_requests_amounts_check" CHECK ("recommendation_requests"."budget_amount" >= 0 and "recommendation_requests"."confirmed_free_cash" >= 0),
	CONSTRAINT "recommendation_requests_horizon_check" CHECK ("recommendation_requests"."horizon_months" > 0),
	CONSTRAINT "recommendation_requests_status_check" CHECK ("recommendation_requests"."status" in ('pending', 'evaluating', 'synthesizing', 'validating', 'completed', 'failed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "recommendation_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recommendations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recommendation_request_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"summary" text NOT NULL,
	"explanation" jsonb NOT NULL,
	"confidence" text NOT NULL,
	"confidence_reasons" text[] NOT NULL,
	"assumptions" jsonb NOT NULL,
	"alternatives" jsonb NOT NULL,
	"invalidation_triggers" jsonb NOT NULL,
	"investable_cash" numeric(20, 2) NOT NULL,
	"unallocated_cash" numeric(20, 2) NOT NULL,
	"feasibility_gap" numeric(20, 2) DEFAULT '0' NOT NULL,
	"data_as_of_oldest" timestamp with time zone NOT NULL,
	"data_as_of_newest" timestamp with time zone NOT NULL,
	"model_version" text NOT NULL,
	"prompt_version" text NOT NULL,
	"policy_version" text NOT NULL,
	"formula_version" text NOT NULL,
	"schema_version" text NOT NULL,
	"snapshot_version" text NOT NULL,
	"validator_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendations_action_check" CHECK ("recommendations"."action" in ('CONSIDER_BUY', 'HOLD', 'WATCH', 'ACCUMULATE_CASH', 'REVIEW', 'INSUFFICIENT_DATA')),
	CONSTRAINT "recommendations_confidence_check" CHECK ("recommendations"."confidence" in ('low', 'medium', 'high')),
	CONSTRAINT "recommendations_cash_check" CHECK ("recommendations"."investable_cash" >= 0 and "recommendations"."unallocated_cash" >= 0 and "recommendations"."feasibility_gap" >= 0 and "recommendations"."unallocated_cash" <= "recommendations"."investable_cash"),
	CONSTRAINT "recommendations_data_range_check" CHECK ("recommendations"."data_as_of_newest" >= "recommendations"."data_as_of_oldest"),
	CONSTRAINT "recommendations_alternatives_check" CHECK (jsonb_typeof("recommendations"."alternatives") = 'array' and jsonb_array_length("recommendations"."alternatives") <= 3)
);
--> statement-breakpoint
ALTER TABLE "recommendations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "risk_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"questionnaire_version" text NOT NULL,
	"capacity_score" smallint NOT NULL,
	"willingness_score" smallint NOT NULL,
	"knowledge_score" smallint NOT NULL,
	"loss_tolerance_score" smallint NOT NULL,
	"horizon_score" smallint NOT NULL,
	"risk_limit_score" smallint NOT NULL,
	"answers" jsonb NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "risk_assessments_version_check" CHECK ("risk_assessments"."version" > 0),
	CONSTRAINT "risk_assessments_scores_check" CHECK ("risk_assessments"."capacity_score" between 0 and 100 and "risk_assessments"."willingness_score" between 0 and 100 and "risk_assessments"."knowledge_score" between 0 and 100 and "risk_assessments"."loss_tolerance_score" between 0 and 100 and "risk_assessments"."horizon_score" between 0 and 100 and "risk_assessments"."risk_limit_score" between 0 and 100),
	CONSTRAINT "risk_assessments_default_limit_check" CHECK ("risk_assessments"."risk_limit_score" <= least("risk_assessments"."capacity_score", "risk_assessments"."willingness_score")),
	CONSTRAINT "risk_assessments_effective_range_check" CHECK ("risk_assessments"."effective_to" is null or "risk_assessments"."effective_to" > "risk_assessments"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "risk_assessments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sync_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_operation_id" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"operation" text NOT NULL,
	"payload" jsonb NOT NULL,
	"payload_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"conflict" jsonb,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "sync_operations_operation_check" CHECK ("sync_operations"."operation" in ('create', 'update', 'delete')),
	CONSTRAINT "sync_operations_status_check" CHECK ("sync_operations"."status" in ('pending', 'processing', 'completed', 'failed', 'conflict', 'dead_letter')),
	CONSTRAINT "sync_operations_attempt_count_check" CHECK ("sync_operations"."attempt_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "sync_operations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"goal_id" uuid,
	"instrument_id" uuid,
	"type" text NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"quantity" numeric(24, 8),
	"unit_price" numeric(20, 2),
	"gross_amount" numeric(20, 2) NOT NULL,
	"fee_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(20, 2) DEFAULT '0' NOT NULL,
	"cash_amount" numeric(20, 2) NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"idempotency_key" text NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"external_reference" text,
	"metadata" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	CONSTRAINT "transactions_type_check" CHECK ("transactions"."type" in ('buy', 'sell', 'subscription', 'redemption', 'dividend', 'coupon', 'fee', 'tax', 'cash_deposit', 'cash_withdrawal')),
	CONSTRAINT "transactions_currency_check" CHECK ("transactions"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "transactions_amounts_check" CHECK ("transactions"."gross_amount" >= 0 and "transactions"."fee_amount" >= 0 and "transactions"."tax_amount" >= 0),
	CONSTRAINT "transactions_quantity_check" CHECK ("transactions"."quantity" is null or "transactions"."quantity" > 0),
	CONSTRAINT "transactions_unit_price_check" CHECK ("transactions"."unit_price" is null or "transactions"."unit_price" >= 0),
	CONSTRAINT "transactions_instrument_check" CHECK (("transactions"."type" in ('cash_deposit', 'cash_withdrawal', 'fee', 'tax')) or "transactions"."instrument_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identity_provider" text NOT NULL,
	"identity_subject" text NOT NULL,
	"locale" text DEFAULT 'id-ID' NOT NULL,
	"currency" text DEFAULT 'IDR' NOT NULL,
	"timezone" text DEFAULT 'Asia/Jakarta' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "users_currency_check" CHECK ("users"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "behavior_signals" ADD CONSTRAINT "behavior_signals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculated_facts" ADD CONSTRAINT "calculated_facts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculated_facts" ADD CONSTRAINT "calculated_facts_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculated_facts" ADD CONSTRAINT "calculated_facts_holding_snapshot_id_holding_snapshots_id_fk" FOREIGN KEY ("holding_snapshot_id") REFERENCES "public"."holding_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculated_facts" ADD CONSTRAINT "calculated_facts_market_snapshot_id_market_snapshots_id_fk" FOREIGN KEY ("market_snapshot_id") REFERENCES "public"."market_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_logs" ADD CONSTRAINT "decision_logs_recommendation_id_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."recommendations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_logs" ADD CONSTRAINT "decision_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_profiles" ADD CONSTRAINT "financial_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD CONSTRAINT "holding_snapshot_positions_holding_snapshot_id_holding_snapshots_id_fk" FOREIGN KEY ("holding_snapshot_id") REFERENCES "public"."holding_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD CONSTRAINT "holding_snapshot_positions_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holding_snapshot_positions" ADD CONSTRAINT "holding_snapshot_positions_market_snapshot_id_market_snapshots_id_fk" FOREIGN KEY ("market_snapshot_id") REFERENCES "public"."market_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD CONSTRAINT "holding_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holding_snapshots" ADD CONSTRAINT "holding_snapshots_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_recommendation_id_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."recommendations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_snapshots" ADD CONSTRAINT "market_snapshots_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ADD CONSTRAINT "recommendation_allocations_recommendation_id_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."recommendations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_allocations" ADD CONSTRAINT "recommendation_allocations_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_candidates" ADD CONSTRAINT "recommendation_candidates_recommendation_request_id_recommendation_requests_id_fk" FOREIGN KEY ("recommendation_request_id") REFERENCES "public"."recommendation_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_candidates" ADD CONSTRAINT "recommendation_candidates_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_candidates" ADD CONSTRAINT "recommendation_candidates_market_snapshot_id_market_snapshots_id_fk" FOREIGN KEY ("market_snapshot_id") REFERENCES "public"."market_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_fact_links" ADD CONSTRAINT "recommendation_fact_links_recommendation_id_recommendations_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."recommendations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_fact_links" ADD CONSTRAINT "recommendation_fact_links_fact_id_calculated_facts_id_fk" FOREIGN KEY ("fact_id") REFERENCES "public"."calculated_facts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_requests" ADD CONSTRAINT "recommendation_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_requests" ADD CONSTRAINT "recommendation_requests_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_requests" ADD CONSTRAINT "recommendation_requests_holding_snapshot_id_holding_snapshots_id_fk" FOREIGN KEY ("holding_snapshot_id") REFERENCES "public"."holding_snapshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_requests" ADD CONSTRAINT "recommendation_requests_financial_profile_id_financial_profiles_id_fk" FOREIGN KEY ("financial_profile_id") REFERENCES "public"."financial_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_requests" ADD CONSTRAINT "recommendation_requests_risk_assessment_id_risk_assessments_id_fk" FOREIGN KEY ("risk_assessment_id") REFERENCES "public"."risk_assessments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_recommendation_request_id_recommendation_requests_id_fk" FOREIGN KEY ("recommendation_request_id") REFERENCES "public"."recommendation_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_user_occurred_idx" ON "audit_events" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_events_entity_idx" ON "audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_events_trace_idx" ON "audit_events" USING btree ("trace_id");--> statement-breakpoint
CREATE INDEX "behavior_signals_user_detected_idx" ON "behavior_signals" USING btree ("user_id","detected_at");--> statement-breakpoint
CREATE INDEX "calculated_facts_user_as_of_idx" ON "calculated_facts" USING btree ("user_id","as_of");--> statement-breakpoint
CREATE INDEX "calculated_facts_instrument_as_of_idx" ON "calculated_facts" USING btree ("instrument_id","as_of");--> statement-breakpoint
CREATE INDEX "calculated_facts_holding_snapshot_idx" ON "calculated_facts" USING btree ("holding_snapshot_id");--> statement-breakpoint
CREATE INDEX "calculated_facts_market_snapshot_idx" ON "calculated_facts" USING btree ("market_snapshot_id");--> statement-breakpoint
CREATE INDEX "decision_logs_user_decided_idx" ON "decision_logs" USING btree ("user_id","decided_at");--> statement-breakpoint
CREATE INDEX "decision_logs_recommendation_idx" ON "decision_logs" USING btree ("recommendation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "financial_profiles_user_version_uidx" ON "financial_profiles" USING btree ("user_id","version");--> statement-breakpoint
CREATE INDEX "financial_profiles_user_effective_idx" ON "financial_profiles" USING btree ("user_id","effective_from");--> statement-breakpoint
CREATE INDEX "goals_user_status_idx" ON "goals" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "holding_snapshot_positions_instrument_idx" ON "holding_snapshot_positions" USING btree ("instrument_id");--> statement-breakpoint
CREATE INDEX "holding_snapshot_positions_market_snapshot_idx" ON "holding_snapshot_positions" USING btree ("market_snapshot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "holding_snapshots_user_goal_as_of_uidx" ON "holding_snapshots" USING btree ("user_id","goal_id","as_of");--> statement-breakpoint
CREATE INDEX "holding_snapshots_user_as_of_idx" ON "holding_snapshots" USING btree ("user_id","as_of");--> statement-breakpoint
CREATE INDEX "holding_snapshots_goal_idx" ON "holding_snapshots" USING btree ("goal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "instruments_external_id_uidx" ON "instruments" USING btree ("external_id");--> statement-breakpoint
CREATE INDEX "instruments_asset_class_status_idx" ON "instruments" USING btree ("asset_class","status");--> statement-breakpoint
CREATE INDEX "instruments_symbol_idx" ON "instruments" USING btree ("symbol");--> statement-breakpoint
CREATE INDEX "journal_entries_user_created_idx" ON "journal_entries" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "journal_entries_recommendation_idx" ON "journal_entries" USING btree ("recommendation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "market_snapshots_instrument_source_as_of_uidx" ON "market_snapshots" USING btree ("instrument_id","source","as_of");--> statement-breakpoint
CREATE INDEX "market_snapshots_source_received_idx" ON "market_snapshots" USING btree ("source","received_at");--> statement-breakpoint
CREATE INDEX "recommendation_allocations_instrument_idx" ON "recommendation_allocations" USING btree ("instrument_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_candidates_request_instrument_uidx" ON "recommendation_candidates" USING btree ("recommendation_request_id","instrument_id");--> statement-breakpoint
CREATE INDEX "recommendation_candidates_instrument_idx" ON "recommendation_candidates" USING btree ("instrument_id");--> statement-breakpoint
CREATE INDEX "recommendation_candidates_market_snapshot_idx" ON "recommendation_candidates" USING btree ("market_snapshot_id");--> statement-breakpoint
CREATE INDEX "recommendation_fact_links_fact_idx" ON "recommendation_fact_links" USING btree ("fact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_requests_user_idempotency_uidx" ON "recommendation_requests" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "recommendation_requests_user_requested_idx" ON "recommendation_requests" USING btree ("user_id","requested_at");--> statement-breakpoint
CREATE INDEX "recommendation_requests_goal_idx" ON "recommendation_requests" USING btree ("goal_id");--> statement-breakpoint
CREATE INDEX "recommendation_requests_holding_snapshot_idx" ON "recommendation_requests" USING btree ("holding_snapshot_id");--> statement-breakpoint
CREATE INDEX "recommendation_requests_financial_profile_idx" ON "recommendation_requests" USING btree ("financial_profile_id");--> statement-breakpoint
CREATE INDEX "recommendation_requests_risk_assessment_idx" ON "recommendation_requests" USING btree ("risk_assessment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recommendations_request_uidx" ON "recommendations" USING btree ("recommendation_request_id");--> statement-breakpoint
CREATE INDEX "recommendations_user_created_idx" ON "recommendations" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_assessments_user_version_uidx" ON "risk_assessments" USING btree ("user_id","version");--> statement-breakpoint
CREATE INDEX "risk_assessments_user_effective_idx" ON "risk_assessments" USING btree ("user_id","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_operations_user_client_operation_uidx" ON "sync_operations" USING btree ("user_id","client_operation_id");--> statement-breakpoint
CREATE INDEX "sync_operations_user_status_created_idx" ON "sync_operations" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_user_idempotency_uidx" ON "transactions" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "transactions_user_occurred_idx" ON "transactions" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE INDEX "transactions_goal_idx" ON "transactions" USING btree ("goal_id");--> statement-breakpoint
CREATE INDEX "transactions_instrument_occurred_idx" ON "transactions" USING btree ("instrument_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_identity_provider_subject_uidx" ON "users" USING btree ("identity_provider","identity_subject");
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.iuno_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	NEW.updated_at = now();
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER goals_set_updated_at
BEFORE UPDATE ON public.goals
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER instruments_set_updated_at
BEFORE UPDATE ON public.instruments
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER transactions_set_updated_at
BEFORE UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER journal_entries_set_updated_at
BEFORE UPDATE ON public.journal_entries
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER sync_operations_set_updated_at
BEFORE UPDATE ON public.sync_operations
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.iuno_reject_immutable_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I is immutable; append a new version instead', TG_TABLE_NAME);
END;
$$;
--> statement-breakpoint
CREATE TRIGGER market_snapshots_are_immutable
BEFORE UPDATE OR DELETE ON public.market_snapshots
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER holding_snapshots_are_immutable
BEFORE UPDATE OR DELETE ON public.holding_snapshots
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER holding_snapshot_positions_are_immutable
BEFORE UPDATE OR DELETE ON public.holding_snapshot_positions
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER calculated_facts_are_immutable
BEFORE UPDATE OR DELETE ON public.calculated_facts
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER recommendation_candidates_are_immutable
BEFORE UPDATE OR DELETE ON public.recommendation_candidates
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER recommendations_are_immutable
BEFORE UPDATE OR DELETE ON public.recommendations
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER recommendation_allocations_are_immutable
BEFORE UPDATE OR DELETE ON public.recommendation_allocations
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER recommendation_fact_links_are_immutable
BEFORE UPDATE OR DELETE ON public.recommendation_fact_links
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER audit_events_are_immutable
BEFORE UPDATE OR DELETE ON public.audit_events
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.iuno_capture_audit_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
	old_payload jsonb;
	new_payload jsonb;
	row_payload jsonb;
	owner_user_id uuid;
	configured_actor_type text;
	configured_actor_id text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		old_payload := to_jsonb(OLD);
	END IF;
	IF TG_OP <> 'DELETE' THEN
		new_payload := to_jsonb(NEW);
	END IF;
	row_payload := coalesce(new_payload, old_payload);

	IF TG_TABLE_NAME = 'users' AND TG_OP <> 'DELETE' THEN
		owner_user_id := nullif(row_payload ->> 'id', '')::uuid;
	ELSIF TG_TABLE_NAME <> 'users' THEN
		owner_user_id := nullif(row_payload ->> 'user_id', '')::uuid;
	END IF;

	configured_actor_type := nullif(current_setting('app.actor_type', true), '');
	IF configured_actor_type NOT IN ('user', 'system', 'worker', 'provider') THEN
		configured_actor_type := 'system';
	END IF;
	configured_actor_id := coalesce(
		nullif(current_setting('app.actor_id', true), ''),
		nullif(current_setting('request.jwt.claim.sub', true), '')
	);

	INSERT INTO public.audit_events (
		user_id,
		actor_type,
		actor_id,
		action,
		entity_type,
		entity_id,
		before_hash,
		after_hash,
		trace_id,
		metadata
	) VALUES (
		owner_user_id,
		configured_actor_type,
		configured_actor_id,
		lower(TG_OP),
		TG_TABLE_NAME,
		coalesce(row_payload ->> 'id', 'unknown'),
		CASE WHEN old_payload IS NULL THEN NULL ELSE encode(extensions.digest(convert_to(old_payload::text, 'UTF8'), 'sha256'), 'hex') END,
		CASE WHEN new_payload IS NULL THEN NULL ELSE encode(extensions.digest(convert_to(new_payload::text, 'UTF8'), 'sha256'), 'hex') END,
		nullif(current_setting('app.trace_id', true), ''),
		'{}'::jsonb
	);

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER users_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER financial_profiles_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.financial_profiles
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER risk_assessments_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.risk_assessments
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER goals_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.goals
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER instruments_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.instruments
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER transactions_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER recommendation_requests_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.recommendation_requests
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER decision_logs_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.decision_logs
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER behavior_signals_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.behavior_signals
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER journal_entries_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.journal_entries
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER sync_operations_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.sync_operations
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE
	public.audit_events,
	public.behavior_signals,
	public.calculated_facts,
	public.decision_logs,
	public.financial_profiles,
	public.goals,
	public.holding_snapshot_positions,
	public.holding_snapshots,
	public.instruments,
	public.journal_entries,
	public.market_snapshots,
	public.recommendation_allocations,
	public.recommendation_candidates,
	public.recommendation_fact_links,
	public.recommendation_requests,
	public.recommendations,
	public.risk_assessments,
	public.sync_operations,
	public.transactions,
	public.users
FROM anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_set_updated_at() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_reject_immutable_change() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_capture_audit_event() FROM PUBLIC, anon, authenticated;
