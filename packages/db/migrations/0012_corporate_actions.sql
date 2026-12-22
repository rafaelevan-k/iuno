CREATE TABLE "corporate_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instrument_id" uuid NOT NULL,
	"type" text NOT NULL,
	"effective_date" date NOT NULL,
	"units_before" numeric(28, 8),
	"units_after" numeric(28, 8),
	"fraction_rule" text,
	"principal_per_unit" numeric(28, 8),
	"source" text NOT NULL,
	"cancels_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corporate_actions_type_check" CHECK ("corporate_actions"."type" in ('stock_split', 'reverse_split', 'bonus_shares', 'unit_distribution', 'bond_maturity')),
	CONSTRAINT "corporate_actions_fraction_rule_check" CHECK ("corporate_actions"."fraction_rule" in ('keep', 'down', 'up', 'nearest')),
	CONSTRAINT "corporate_actions_values_check" CHECK (coalesce(case when "corporate_actions"."type" = 'bond_maturity'
        then "corporate_actions"."principal_per_unit" > 0 and num_nonnulls("corporate_actions"."units_before", "corporate_actions"."units_after", "corporate_actions"."fraction_rule") = 0
        else "corporate_actions"."units_before" > 0 and "corporate_actions"."units_after" > 0 and "corporate_actions"."fraction_rule" is not null and "corporate_actions"."principal_per_unit" is null
      end, false))
);
--> statement-breakpoint
ALTER TABLE "corporate_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "corporate_actions" ADD CONSTRAINT "corporate_actions_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corporate_actions" ADD CONSTRAINT "corporate_actions_cancels_id_corporate_actions_id_fk" FOREIGN KEY ("cancels_id") REFERENCES "public"."corporate_actions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "corporate_actions_cancels_uidx" ON "corporate_actions" USING btree ("cancels_id");--> statement-breakpoint
CREATE INDEX "corporate_actions_instrument_date_idx" ON "corporate_actions" USING btree ("instrument_id","effective_date");--> statement-breakpoint
CREATE TRIGGER corporate_actions_are_immutable
BEFORE UPDATE OR DELETE ON public.corporate_actions
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER corporate_actions_capture_audit
AFTER INSERT ON public.corporate_actions
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.corporate_actions FROM anon, authenticated;
--> statement-breakpoint
-- Several splits multiply. PostgreSQL has no product of its own, and one made of
-- logarithms would not be exact.
CREATE AGGREGATE public.iuno_product(numeric) (SFUNC = numeric_mul, STYPE = numeric, INITCOND = '1');
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_product(numeric) FROM PUBLIC, anon, authenticated;
