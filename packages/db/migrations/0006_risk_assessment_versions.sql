ALTER TABLE "risk_assessments" ADD COLUMN "max_instrument_risk_level" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "risk_assessments_user_open_uidx" ON "risk_assessments" USING btree ("user_id") WHERE "risk_assessments"."effective_to" is null;--> statement-breakpoint
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_max_level_check" CHECK ("risk_assessments"."max_instrument_risk_level" between 1 and 7);--> statement-breakpoint
-- The rule is the same for every versioned table, so the function gets a general name.
ALTER FUNCTION public.iuno_protect_financial_profile() RENAME TO iuno_allow_only_closing;
--> statement-breakpoint
CREATE TRIGGER risk_assessments_are_immutable
BEFORE UPDATE ON public.risk_assessments
FOR EACH ROW EXECUTE FUNCTION public.iuno_allow_only_closing();
