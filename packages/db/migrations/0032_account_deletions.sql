CREATE TABLE "account_deletions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "account_deletions_done_check" CHECK (("account_deletions"."user_id" is null) = ("account_deletions"."deleted_at" is not null)),
	CONSTRAINT "account_deletions_grace_check" CHECK ("account_deletions"."scheduled_for" >= "account_deletions"."requested_at" + interval '168 hours')
);
--> statement-breakpoint
ALTER TABLE "account_deletions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account_deletions" ADD CONSTRAINT "account_deletions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_deletions_user_uidx" ON "account_deletions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "account_deletions_scheduled_idx" ON "account_deletions" USING btree ("scheduled_for") WHERE "account_deletions"."deleted_at" is null;--> statement-breakpoint
CREATE TRIGGER account_deletions_capture_audit
AFTER INSERT OR UPDATE OR DELETE ON public.account_deletions
FOR EACH ROW EXECUTE FUNCTION public.iuno_capture_audit_event();
--> statement-breakpoint
REVOKE ALL ON TABLE public.account_deletions FROM anon, authenticated;
--> statement-breakpoint
-- `iuno_purger` owns the function that removes an account, and nobody can become it. That makes it
-- something a trigger can rely on: a setting could be made by anyone. `iuno_worker` may call the function.
-- Roles belong to the whole server, so they may be there already.
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'iuno_purger') THEN
		CREATE ROLE iuno_purger NOLOGIN;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'iuno_worker') THEN
		CREATE ROLE iuno_worker NOLOGIN;
	END IF;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.iuno_reject_immutable_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	-- True only inside `iuno_purge_account`. What a cascade reaches still ends up below.
	IF current_user = 'iuno_purger' THEN
		RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
	END IF;
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I is immutable; append a new version instead', TG_TABLE_NAME);
END;
$$;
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
	-- What is removed with an account leaves no trace of its own.
	IF current_user = 'iuno_purger' THEN
		RETURN coalesce(NEW, OLD);
	END IF;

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

	-- The user is gone already, so this row goes along with them. Only `iuno_purge_account`
	-- gets that far: anyone else is stopped by the audit trail of the user.
	IF TG_OP = 'DELETE' AND owner_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = owner_user_id) THEN
		RETURN OLD;
	END IF;

	configured_actor_type := nullif(current_setting('app.actor_type', true), '');
	IF configured_actor_type IS NULL OR configured_actor_type NOT IN ('user', 'system', 'worker', 'provider') THEN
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
-- Removes everything about the user who asked for it, once their time to change their mind is over.
-- First what no cascade can remove, because it is immutable or something else refers to it. A new
-- table like that has to be added here; any other one goes with the user. A test has a row in every table.
CREATE FUNCTION public.iuno_purge_account(deletion_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
	purged_user uuid;
	purged_account uuid;
	account_email text;
BEGIN
	SELECT user_id INTO purged_user
	FROM public.account_deletions
	WHERE id = deletion_id AND user_id IS NOT NULL AND scheduled_for <= now()
	FOR UPDATE;
	IF NOT FOUND THEN
		RETURN false;
	END IF;

	-- Nothing new can refer to the user from here on.
	SELECT auth_user_id INTO purged_account FROM public.users WHERE id = purged_user FOR UPDATE;
	SELECT email INTO account_email FROM public.auth_users WHERE id = purged_account;

	DELETE FROM public.journal_entries WHERE user_id = purged_user;
	DELETE FROM public.transactions WHERE user_id = purged_user;
	DELETE FROM public.recommendation_fact_links WHERE recommendation_id IN (SELECT id FROM public.recommendations WHERE user_id = purged_user);
	DELETE FROM public.recommendation_allocations WHERE recommendation_id IN (SELECT id FROM public.recommendations WHERE user_id = purged_user);
	DELETE FROM public.decision_logs WHERE user_id = purged_user;
	DELETE FROM public.recommendations WHERE user_id = purged_user;
	DELETE FROM public.recommendation_candidates WHERE recommendation_request_id IN (SELECT id FROM public.recommendation_requests WHERE user_id = purged_user);
	DELETE FROM public.recommendation_snapshots WHERE recommendation_request_id IN (SELECT id FROM public.recommendation_requests WHERE user_id = purged_user);
	DELETE FROM public.recommendation_requests WHERE user_id = purged_user;
	DELETE FROM public.calculated_facts WHERE user_id = purged_user;
	DELETE FROM public.holding_snapshot_positions WHERE holding_snapshot_id IN (SELECT id FROM public.holding_snapshots WHERE user_id = purged_user);
	DELETE FROM public.holding_snapshots WHERE user_id = purged_user;
	DELETE FROM public.consents WHERE user_id = purged_user;

	-- The proof stays, without saying whose account it was.
	UPDATE public.account_deletions SET user_id = NULL, deleted_at = now() WHERE id = deletion_id;
	DELETE FROM public.audit_events WHERE user_id = purged_user;
	-- That the catalog was changed is part of its history; who did it no longer is.
	UPDATE public.audit_events SET actor_id = NULL WHERE actor_id = purged_user::text;
	DELETE FROM public.users WHERE id = purged_user;

	-- Codes and unfinished sign-ins name their account only somewhere in a text.
	DELETE FROM public.auth_verifications
	WHERE expires_at <= now()
		OR position(purged_account::text IN value) > 0
		OR position(account_email IN value) > 0
		OR position(account_email IN identifier) > 0;
	DELETE FROM public.auth_users WHERE id = purged_account;
	RETURN true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.iuno_purge_account(uuid) FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.iuno_purge_account(uuid) TO iuno_worker;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO iuno_worker, iuno_purger;
--> statement-breakpoint
-- No more than the function needs. The policies are for this role alone.
DO $$
DECLARE
	name text;
BEGIN
	FOREACH name IN ARRAY ARRAY[
		'journal_entries', 'transactions', 'recommendation_fact_links', 'recommendation_allocations', 'decision_logs',
		'recommendations', 'recommendation_candidates', 'recommendation_snapshots', 'recommendation_requests',
		'calculated_facts', 'holding_snapshot_positions', 'holding_snapshots', 'consents',
		'audit_events', 'users', 'auth_verifications', 'auth_users'
	] LOOP
		EXECUTE format('GRANT SELECT, DELETE ON public.%I TO iuno_purger', name);
		EXECUTE format('CREATE POLICY iuno_purge ON public.%I TO iuno_purger USING (true)', name);
	END LOOP;
END;
$$;
--> statement-breakpoint
GRANT SELECT, UPDATE (user_id, deleted_at) ON public.account_deletions TO iuno_purger;
--> statement-breakpoint
CREATE POLICY iuno_purge ON public.account_deletions TO iuno_purger USING (true);
--> statement-breakpoint
GRANT UPDATE (actor_id) ON public.audit_events TO iuno_purger;
--> statement-breakpoint
-- Locking a row needs this too.
GRANT UPDATE (updated_at) ON public.users TO iuno_purger;
--> statement-breakpoint
-- A function can only be given to a role that one can become, and that may create one in its schema.
GRANT iuno_purger TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
GRANT CREATE ON SCHEMA public TO iuno_purger;
--> statement-breakpoint
ALTER FUNCTION public.iuno_purge_account(uuid) OWNER TO iuno_purger;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM iuno_purger;
--> statement-breakpoint
REVOKE iuno_purger FROM CURRENT_USER;
--> statement-breakpoint
-- The API and the jobs still share a connection. With this it takes a deliberate step to act as the worker.
GRANT iuno_worker TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
