CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"status" text DEFAULT 'previewed' NOT NULL,
	"format" jsonb NOT NULL,
	"total_count" integer NOT NULL,
	"valid_count" integer NOT NULL,
	"duplicate_count" integer NOT NULL,
	"error_count" integer NOT NULL,
	"imported_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"committed_at" timestamp with time zone,
	"rolled_back_at" timestamp with time zone,
	CONSTRAINT "import_batches_status_check" CHECK (("import_batches"."status" = 'previewed' and "import_batches"."expires_at" is not null and "import_batches"."committed_at" is null and "import_batches"."imported_count" is null and "import_batches"."rolled_back_at" is null) or ("import_batches"."status" = 'committed' and "import_batches"."expires_at" is null and "import_batches"."committed_at" is not null and "import_batches"."imported_count" is not null and "import_batches"."rolled_back_at" is null) or ("import_batches"."status" = 'rolled_back' and "import_batches"."expires_at" is null and "import_batches"."committed_at" is not null and "import_batches"."imported_count" is not null and "import_batches"."rolled_back_at" is not null)),
	CONSTRAINT "import_batches_counts_check" CHECK ("import_batches"."valid_count" >= 0 and "import_batches"."duplicate_count" >= 0 and "import_batches"."error_count" >= 0 and "import_batches"."total_count" = "import_batches"."valid_count" + "import_batches"."duplicate_count" + "import_batches"."error_count" and ("import_batches"."imported_count" is null or "import_batches"."imported_count" between 1 and "import_batches"."total_count"))
);
--> statement-breakpoint
ALTER TABLE "import_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"format" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_mappings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_rows" (
	"batch_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"status" text NOT NULL,
	"issues" jsonb NOT NULL,
	"duplicate_of" jsonb,
	"transaction" jsonb,
	CONSTRAINT "import_rows_batch_id_row_number_pk" PRIMARY KEY("batch_id","row_number"),
	CONSTRAINT "import_rows_row_number_check" CHECK ("import_rows"."row_number" > 0),
	CONSTRAINT "import_rows_status_check" CHECK ("import_rows"."status" in ('valid', 'duplicate', 'error') and ("import_rows"."status" = 'error' or "import_rows"."transaction" is not null))
);
--> statement-breakpoint
ALTER TABLE "import_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "import_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_mappings" ADD CONSTRAINT "import_mappings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batches_user_created_idx" ON "import_batches" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "import_batches_expires_idx" ON "import_batches" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "import_mappings_user_source_uidx" ON "import_mappings" USING btree ("user_id","source");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_import_batch_idx" ON "transactions" USING btree ("import_batch_id");--> statement-breakpoint
CREATE TRIGGER import_batches_set_updated_at
BEFORE UPDATE ON public.import_batches
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER import_mappings_set_updated_at
BEFORE UPDATE ON public.import_mappings
FOR EACH ROW EXECUTE FUNCTION public.iuno_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER import_batches_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.import_batches
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
CREATE TRIGGER import_mappings_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.import_mappings
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.import_batches, public.import_rows, public.import_mappings FROM anon, authenticated;
