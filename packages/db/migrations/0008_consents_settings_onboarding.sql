CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"type" text NOT NULL,
	"provider" text,
	"granted" boolean NOT NULL,
	"document_version" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consents_version_check" CHECK ("consents"."version" > 0),
	CONSTRAINT "consents_type_check" CHECK ("consents"."type" in ('privacy_notice', 'disclaimer', 'ai_processing', 'ai_journal_processing')),
	CONSTRAINT "consents_provider_check" CHECK (("consents"."type" in ('ai_processing', 'ai_journal_processing')) = ("consents"."provider" is not null))
);
--> statement-breakpoint
ALTER TABLE "consents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "onboarding_progress" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"current_step" text NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_progress_version_check" CHECK ("onboarding_progress"."version" > 0),
	CONSTRAINT "onboarding_progress_step_check" CHECK ("onboarding_progress"."current_step" in ('consent', 'baseline', 'risk_profile', 'goals', 'portfolio', 'confirmation'))
);
--> statement-breakpoint
ALTER TABLE "onboarding_progress" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"max_asset_class_exposure" jsonb NOT NULL,
	"max_issuer_exposure" numeric(5, 2) NOT NULL,
	"excluded_instrument_ids" jsonb NOT NULL,
	"excluded_issuers" jsonb NOT NULL,
	"cash_buffer" numeric(20, 2) NOT NULL,
	"monthly_ai_budget" numeric(20, 2) NOT NULL,
	"retention_days" jsonb NOT NULL,
	"behavior_signals" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_version_check" CHECK ("user_settings"."version" > 0),
	CONSTRAINT "user_settings_issuer_exposure_check" CHECK ("user_settings"."max_issuer_exposure" between 0 and 100),
	CONSTRAINT "user_settings_amounts_check" CHECK ("user_settings"."cash_buffer" >= 0 and "user_settings"."monthly_ai_budget" >= 0)
);
--> statement-breakpoint
ALTER TABLE "user_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_progress" ADD CONSTRAINT "onboarding_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consents_user_version_uidx" ON "consents" USING btree ("user_id","version");--> statement-breakpoint
CREATE INDEX "consents_user_latest_idx" ON "consents" USING btree ("user_id","type","provider","version" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "onboarding_progress_user_uidx" ON "onboarding_progress" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_settings_user_uidx" ON "user_settings" USING btree ("user_id");--> statement-breakpoint
CREATE TRIGGER consents_are_immutable
BEFORE UPDATE ON public.consents
FOR EACH ROW EXECUTE FUNCTION public.iuno_reject_immutable_change();
--> statement-breakpoint
CREATE TRIGGER user_settings_set_updated_at
BEFORE UPDATE ON public.user_settings
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER onboarding_progress_set_updated_at
BEFORE UPDATE ON public.onboarding_progress
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER consents_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.consents
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER user_settings_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.user_settings
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER onboarding_progress_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.onboarding_progress
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.consents, public.user_settings, public.onboarding_progress FROM anon, authenticated;
