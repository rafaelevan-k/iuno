CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"type" text NOT NULL,
	"subject" text NOT NULL,
	"active_since" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"last_notified_at" timestamp with time zone NOT NULL,
	CONSTRAINT "alerts_type_check" CHECK ("alerts"."type" in ('price_target', 'stale_price', 'review_due')),
	CONSTRAINT "alerts_resolved_check" CHECK ("alerts"."resolved_at" >= "alerts"."active_since")
);
--> statement-breakpoint
ALTER TABLE "alerts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"instrument_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notifications_type_check" CHECK ("notifications"."type" in ('price_target', 'stale_price', 'review_due'))
);
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "watchlist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"target_direction" text,
	"target_price" numeric(28, 8),
	"target_set_at" timestamp with time zone,
	"target_yield" numeric(7, 4),
	"review_on" date,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watchlist_items_version_check" CHECK ("watchlist_items"."version" > 0),
	CONSTRAINT "watchlist_items_direction_check" CHECK ("watchlist_items"."target_direction" in ('below', 'above')),
	CONSTRAINT "watchlist_items_target_check" CHECK (num_nonnulls("watchlist_items"."target_direction", "watchlist_items"."target_price", "watchlist_items"."target_set_at") in (0, 3) and coalesce("watchlist_items"."target_price" > 0, true)),
	CONSTRAINT "watchlist_items_yield_check" CHECK ("watchlist_items"."target_yield" > 0 and "watchlist_items"."target_yield" <= 100)
);
--> statement-breakpoint
ALTER TABLE "watchlist_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_user_instrument_type_uidx" ON "alerts" USING btree ("user_id","instrument_id","type");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_user_unread_idx" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "watchlist_items_user_instrument_uidx" ON "watchlist_items" USING btree ("user_id","instrument_id");--> statement-breakpoint
CREATE INDEX "watchlist_items_instrument_idx" ON "watchlist_items" USING btree ("instrument_id");--> statement-breakpoint
CREATE TRIGGER watchlist_items_set_updated_at
BEFORE UPDATE ON public.watchlist_items
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER watchlist_items_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.watchlist_items
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.watchlist_items, public.alerts, public.notifications FROM anon, authenticated;
