ALTER TABLE "financial_profiles" ADD COLUMN "emergency_fund_target_is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "financial_profiles_user_open_uidx" ON "financial_profiles" USING btree ("user_id") WHERE "financial_profiles"."effective_to" is null;--> statement-breakpoint
CREATE FUNCTION public.iuno_protect_financial_profile()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	-- The next version may close this one, once. Nothing else may change.
	IF OLD.effective_to IS NULL
		AND NEW.effective_to IS NOT NULL
		AND to_jsonb(NEW) - 'effective_to' = to_jsonb(OLD) - 'effective_to'
	THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I is immutable; append a new version instead', TG_TABLE_NAME);
END;
$$;
--> statement-breakpoint
CREATE TRIGGER financial_profiles_are_immutable
BEFORE UPDATE ON public.financial_profiles
FOR EACH ROW EXECUTE FUNCTION public.iuno_protect_financial_profile();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.iuno_protect_financial_profile() FROM PUBLIC, anon, authenticated;
