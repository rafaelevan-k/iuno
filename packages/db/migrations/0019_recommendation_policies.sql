CREATE TABLE "recommendation_policy_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" text NOT NULL,
	"weights" jsonb NOT NULL,
	"normalization" jsonb NOT NULL,
	"stale_thresholds" jsonb NOT NULL,
	"exposure_limits" jsonb NOT NULL,
	"eligibility" jsonb NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_policy_versions_version_check" CHECK (btrim("recommendation_policy_versions"."version") <> ''),
	CONSTRAINT "recommendation_policy_versions_weights_check" CHECK (coalesce(("recommendation_policy_versions"."weights" ->> 'goalFit')::numeric + ("recommendation_policy_versions"."weights" ->> 'riskFit')::numeric + ("recommendation_policy_versions"."weights" ->> 'liquidityFit')::numeric + ("recommendation_policy_versions"."weights" ->> 'diversificationBenefit')::numeric + ("recommendation_policy_versions"."weights" ->> 'quality')::numeric + ("recommendation_policy_versions"."weights" ->> 'costEfficiency')::numeric = 100, false))
);
--> statement-breakpoint
ALTER TABLE "recommendation_policy_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_policy_versions_version_uidx" ON "recommendation_policy_versions" USING btree ("version");--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_policy_versions_active_uidx" ON "recommendation_policy_versions" USING btree ("is_active") WHERE "recommendation_policy_versions"."is_active";--> statement-breakpoint
ALTER TABLE "recommendation_candidates" ADD CONSTRAINT "recommendation_candidates_policy_version_fk" FOREIGN KEY ("policy_version") REFERENCES "public"."recommendation_policy_versions"("version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_policy_version_fk" FOREIGN KEY ("policy_version") REFERENCES "public"."recommendation_policy_versions"("version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION public.iuno_protect_recommendation_policy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	-- Which version is active may change; what a version says may not.
	IF TG_OP = 'UPDATE' AND to_jsonb(NEW) - 'is_active' = to_jsonb(OLD) - 'is_active' THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I is immutable; add a new version instead', TG_TABLE_NAME);
END;
$$;
--> statement-breakpoint
CREATE TRIGGER recommendation_policy_versions_are_immutable
BEFORE UPDATE OR DELETE ON public.recommendation_policy_versions
FOR EACH ROW EXECUTE FUNCTION public.iuno_protect_recommendation_policy();
--> statement-breakpoint
CREATE TRIGGER recommendation_policy_versions_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.recommendation_policy_versions
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_protect_recommendation_policy() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE ALL ON TABLE public.recommendation_policy_versions FROM anon, authenticated;
--> statement-breakpoint
-- The first version. packages/domain/src/scoring/policy-v1.ts says the same, and a test compares the two.
INSERT INTO public.recommendation_policy_versions (version, weights, normalization, stale_thresholds, exposure_limits, eligibility, is_active)
VALUES (
'policy-v1',
'{
  "goalFit": 25,
  "riskFit": 20,
  "liquidityFit": 15,
  "diversificationBenefit": 15,
  "quality": 15,
  "costEfficiency": 10
}'::jsonb,
'{
  "measures": {
    "money_market_fund": {
      "goalFit": [
        { "measure": "class_need", "weight": 70, "worst": "0", "best": "100" },
        { "measure": "horizon_headroom", "weight": 30, "worst": "0", "best": "200" }
      ],
      "riskFit": [
        { "measure": "risk_margin", "weight": 60, "worst": "-2", "best": "2" },
        { "measure": "max_drawdown_1y", "weight": 40, "worst": "-1", "best": "0" }
      ],
      "liquidityFit": [
        { "measure": "days_to_cash", "weight": 100, "worst": "10", "best": "1" }
      ],
      "diversificationBenefit": [
        { "measure": "instrument_share", "weight": 100, "worst": "100", "best": "0" }
      ],
      "quality": [
        { "measure": "volatility_1y", "weight": 40, "worst": "1", "best": "0" },
        { "measure": "return_1y", "weight": 30, "worst": "2", "best": "7" },
        { "measure": "positive_months_3y", "weight": 30, "worst": "80", "best": "100" }
      ],
      "costEfficiency": [
        { "measure": "annual_cost", "weight": 70, "worst": "2", "best": "0.25" },
        { "measure": "round_trip_cost", "weight": 30, "worst": "1", "best": "0" }
      ]
    },
    "bond_fund": {
      "goalFit": [
        { "measure": "class_need", "weight": 70, "worst": "0", "best": "100" },
        { "measure": "horizon_headroom", "weight": 30, "worst": "0", "best": "200" }
      ],
      "riskFit": [
        { "measure": "risk_margin", "weight": 50, "worst": "-2", "best": "2" },
        { "measure": "volatility_3y", "weight": 50, "worst": "10", "best": "2" }
      ],
      "liquidityFit": [
        { "measure": "days_to_cash", "weight": 100, "worst": "14", "best": "1" }
      ],
      "diversificationBenefit": [
        { "measure": "instrument_share", "weight": 70, "worst": "40", "best": "0" },
        { "measure": "issuer_share", "weight": 30, "worst": "60", "best": "0" }
      ],
      "quality": [
        { "measure": "max_drawdown_3y", "weight": 40, "worst": "-15", "best": "-2" },
        { "measure": "excess_return_3y", "weight": 30, "worst": "-3", "best": "2" },
        { "measure": "positive_months_3y", "weight": 30, "worst": "40", "best": "80" }
      ],
      "costEfficiency": [
        { "measure": "annual_cost", "weight": 70, "worst": "3", "best": "0.5" },
        { "measure": "round_trip_cost", "weight": 30, "worst": "3", "best": "0" }
      ]
    },
    "equity_fund": {
      "goalFit": [
        { "measure": "class_need", "weight": 70, "worst": "0", "best": "100" },
        { "measure": "horizon_headroom", "weight": 30, "worst": "0", "best": "200" }
      ],
      "riskFit": [
        { "measure": "risk_margin", "weight": 50, "worst": "-2", "best": "2" },
        { "measure": "volatility_3y", "weight": 50, "worst": "30", "best": "10" }
      ],
      "liquidityFit": [
        { "measure": "days_to_cash", "weight": 100, "worst": "14", "best": "1" }
      ],
      "diversificationBenefit": [
        { "measure": "instrument_share", "weight": 70, "worst": "40", "best": "0" },
        { "measure": "issuer_share", "weight": 30, "worst": "60", "best": "0" }
      ],
      "quality": [
        { "measure": "max_drawdown_3y", "weight": 40, "worst": "-50", "best": "-10" },
        { "measure": "excess_return_3y", "weight": 30, "worst": "-8", "best": "5" },
        { "measure": "positive_months_3y", "weight": 30, "worst": "40", "best": "70" }
      ],
      "costEfficiency": [
        { "measure": "annual_cost", "weight": 70, "worst": "5", "best": "0.5" },
        { "measure": "round_trip_cost", "weight": 30, "worst": "4", "best": "0" }
      ]
    },
    "equity": {
      "goalFit": [
        { "measure": "class_need", "weight": 70, "worst": "0", "best": "100" },
        { "measure": "horizon_headroom", "weight": 30, "worst": "0", "best": "200" }
      ],
      "riskFit": [
        { "measure": "risk_margin", "weight": 40, "worst": "-2", "best": "2" },
        { "measure": "volatility_3y", "weight": 30, "worst": "60", "best": "15" },
        { "measure": "max_drawdown_3y", "weight": 30, "worst": "-70", "best": "-15" }
      ],
      "liquidityFit": [
        { "measure": "days_to_cash", "weight": 50, "worst": "7", "best": "1" },
        { "measure": "daily_traded_value", "weight": 50, "worst": "1000000000", "best": "20000000000" }
      ],
      "diversificationBenefit": [
        { "measure": "issuer_share", "weight": 60, "worst": "10", "best": "0" },
        { "measure": "category_share", "weight": 40, "worst": "30", "best": "0" }
      ],
      "quality": [
        { "measure": "return_on_equity", "weight": 40, "worst": "0", "best": "20" },
        { "measure": "debt_to_equity", "weight": 30, "worst": "2", "best": "0" },
        { "measure": "excess_return_3y", "weight": 15, "worst": "-15", "best": "10" },
        { "measure": "positive_months_3y", "weight": 15, "worst": "40", "best": "65" }
      ],
      "costEfficiency": [
        { "measure": "round_trip_cost", "weight": 100, "worst": "1", "best": "0.1" }
      ]
    },
    "retail_government_bond": {
      "goalFit": [
        { "measure": "class_need", "weight": 60, "worst": "0", "best": "100" },
        { "measure": "maturity_gap", "weight": 40, "worst": "60", "best": "0" }
      ],
      "riskFit": [
        { "measure": "risk_margin", "weight": 50, "worst": "-2", "best": "2" },
        { "measure": "rate_rise_effect", "weight": 50, "worst": "-10", "best": "0" }
      ],
      "liquidityFit": [
        { "measure": "days_to_cash", "weight": 100, "worst": "1095", "best": "7" }
      ],
      "diversificationBenefit": [
        { "measure": "instrument_share", "weight": 100, "worst": "40", "best": "0" }
      ],
      "quality": [
        { "measure": "yield_to_maturity", "weight": 100, "worst": "3", "best": "9" }
      ],
      "costEfficiency": [
        { "measure": "round_trip_cost", "weight": 100, "worst": "1", "best": "0" }
      ]
    }
  },
  "confidence": {
    "medium": 60,
    "high": 85
  },
  "periodicAccessDays": 90
}'::jsonb,
'{
  "money_market_fund": 5,
  "bond_fund": 5,
  "equity_fund": 5,
  "equity": 5,
  "government_bond": 14,
  "corporate_bond": 30
}'::jsonb,
'{
  "maxAssetClassExposure": {
    "money_market_fund": "100",
    "government_bond": "80",
    "bond_fund": "80",
    "equity_fund": "60",
    "equity": "30",
    "corporate_bond": "20"
  },
  "maxIssuerExposure": "10"
}'::jsonb,
'{
  "enabledKinds": [
    "money_market_fund",
    "bond_fund",
    "equity_fund",
    "equity",
    "retail_government_bond"
  ],
  "emergencyFundFloorMonths": 1,
  "singleCompanyKnowledge": 50
}'::jsonb,
true
);
