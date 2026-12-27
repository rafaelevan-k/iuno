CREATE TABLE "notification_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"push" jsonb NOT NULL,
	"quiet_start" text,
	"quiet_end" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_settings_version_check" CHECK ("notification_settings"."version" > 0),
	CONSTRAINT "notification_settings_push_check" CHECK (jsonb_typeof("notification_settings"."push") = 'object'),
	CONSTRAINT "notification_settings_quiet_check" CHECK (num_nonnulls("notification_settings"."quiet_start", "notification_settings"."quiet_end") in (0, 2) and coalesce("notification_settings"."quiet_start" <> "notification_settings"."quiet_end" and "notification_settings"."quiet_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "notification_settings"."quiet_end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$', true))
);
--> statement-breakpoint
ALTER TABLE "notification_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sent_at" timestamp with time zone,
	CONSTRAINT "push_subscriptions_endpoint_check" CHECK ("push_subscriptions"."endpoint" like 'https://%')
);
--> statement-breakpoint
ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_settings_user_uidx" ON "notification_settings" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "push_subscriptions_endpoint_uidx" ON "push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE TRIGGER notification_settings_set_updated_at
BEFORE UPDATE ON public.notification_settings
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER notification_settings_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.notification_settings
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER push_subscriptions_capture_audit
AFTER INSERT OR DELETE ON public.push_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.notification_settings, public.push_subscriptions FROM anon, authenticated;
