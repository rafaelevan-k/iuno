-- The API and the jobs get a role each, with no more rights than they use. Until docs/database-roles.md
-- is followed nobody can sign in as either, and Iuno runs as the owner of the tables, as before.
-- `iuno_worker` came with migration 0032. Roles belong to the whole server, so they may be there already.
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'iuno_api') THEN
		CREATE ROLE iuno_api NOLOGIN;
	END IF;
END;
$$;
--> statement-breakpoint
-- The audit trail makes its hashes with a function in `extensions`.
GRANT USAGE ON SCHEMA public, extensions TO iuno_api, iuno_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.iuno_product(numeric) TO iuno_api, iuno_worker;
--> statement-breakpoint
-- The user that the API works for, as it says at the start of each transaction. Null before anybody is signed in.
CREATE FUNCTION public.iuno_current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.iuno_current_user_id() FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.iuno_current_user_id() TO iuno_api;
--> statement-breakpoint
-- What each role may do with a table: (s)elect, (i)nsert, (u)pdate, (d)elete. Triggers need these rights too.
-- `whose` says which rows the API reaches: `own` ones, `shared` ones, `own or shared` ones, or those that are
-- `part of` a row in another table, whose policy decides then. The jobs work for everybody, so they reach all rows.
DO $$
DECLARE
	rule record;
	is_mine constant text := 'user_id = (SELECT public.iuno_current_user_id())';
	reached text;
BEGIN
	FOR rule IN SELECT * FROM (VALUES
		('financial_profiles', 'siu', 's', 'own', NULL, NULL),
		('risk_assessments', 'siu', 's', 'own', NULL, NULL),
		('consents', 'si', 's', 'own', NULL, NULL),
		('user_settings', 'siu', 's', 'own', NULL, NULL),
		('onboarding_progress', 'siu', 's', 'own', NULL, NULL),
		('goals', 'siu', 's', 'own', NULL, NULL),
		('watchlist_items', 'siud', 's', 'own', NULL, NULL),
		('alerts', 'siu', 'siu', 'own', NULL, NULL),
		('notifications', 'siu', 'si', 'own', NULL, NULL),
		('notification_settings', 'siu', 's', 'own', NULL, NULL),
		('push_subscriptions', 'siud', 'sud', 'own', NULL, NULL),
		('import_batches', 'siu', 'sd', 'own', NULL, NULL),
		('import_rows', 'sid', 's', 'part of', 'import_batches', 'batch_id'),
		('import_mappings', 'siud', 's', 'own', NULL, NULL),
		('transactions', 'siu', 's', 'own', NULL, NULL),
		('idempotency_records', 'siud', 'sd', 'own', NULL, NULL),
		('holding_snapshots', 's', 'si', 'own', NULL, NULL),
		('holding_snapshot_positions', 's', 'si', 'part of', 'holding_snapshots', 'holding_snapshot_id'),
		('calculated_facts', 'si', 'si', 'own or shared', NULL, NULL),
		('recommendation_requests', 'siu', 'su', 'own', NULL, NULL),
		('recommendation_snapshots', 's', 'si', 'part of', 'recommendation_requests', 'recommendation_request_id'),
		('recommendation_job_events', 'si', 'si', 'part of', 'recommendation_requests', 'recommendation_request_id'),
		('recommendation_candidates', 's', 'si', 'part of', 'recommendation_requests', 'recommendation_request_id'),
		('recommendations', 's', 'si', 'own', NULL, NULL),
		('recommendation_allocations', 's', 'si', 'part of', 'recommendations', 'recommendation_id'),
		('recommendation_fact_links', 's', 'si', 'part of', 'recommendations', 'recommendation_id'),
		('assistant_threads', 'siud', 'sd', 'own', NULL, NULL),
		('assistant_messages', 'siu', 'su', 'own', NULL, NULL),
		('assistant_message_events', 'si', 'si', 'part of', 'assistant_messages', 'message_id'),
		('ai_usage_events', 's', 'siud', 'own', NULL, NULL),
		('decision_logs', 'si', 's', 'own', NULL, NULL),
		('behavior_signals', 'su', 'siud', 'own', NULL, NULL),
		('journal_entries', 'siu', 'sd', 'own', NULL, NULL),
		('outcome_reviews', 'siud', 'su', 'own', NULL, NULL),
		('sync_operations', 'siu', 'sud', 'own', NULL, NULL),
		('sync_changes', 'siu', '', 'own', NULL, NULL),
		('data_exports', 'sid', 'sud', 'own', NULL, NULL),
		('data_export_parts', 's', 'sid', 'part of', 'data_exports', 'export_id'),
		('account_deletions', 'sid', 's', 'own', NULL, NULL),
		('product_events', 'si', 'sd', 'own', NULL, NULL),
		('jobs', 'siu', 'siud', 'own or shared', NULL, NULL),
		('job_attempts', '', 'siu', NULL, NULL, NULL),
		('instruments', 'siu', 's', 'shared', NULL, NULL),
		('corporate_actions', 'si', 's', 'shared', NULL, NULL),
		('market_snapshots', 'si', 'si', 'shared', NULL, NULL),
		('indicator_values', 'si', 's', 'shared', NULL, NULL),
		('data_fetches', 's', 'sid', 'shared', NULL, NULL),
		('recommendation_policy_versions', '', 's', NULL, NULL, NULL),
		-- Signing in comes before there is a user, so these are shared for the API. The jobs get theirs below.
		('auth_users', 'siu', '', 'shared', NULL, NULL),
		('auth_sessions', 'siud', '', 'shared', NULL, NULL),
		('auth_accounts', 'siud', '', 'shared', NULL, NULL),
		('auth_verifications', 'siud', '', 'shared', NULL, NULL),
		('auth_passkeys', 'siud', '', 'shared', NULL, NULL),
		('auth_two_factors', 'siud', '', 'shared', NULL, NULL),
		-- Their policies are below.
		('users', 'siu', 's', NULL, NULL, NULL),
		('audit_events', 'si', 'si', NULL, NULL, NULL)
	) AS rules (name, api, worker, whose, whole, key) LOOP
		IF rule.api <> '' THEN
			EXECUTE format('GRANT %s ON public.%I TO iuno_api', array_to_string(ARRAY(SELECT CASE right_ WHEN 's' THEN 'SELECT' WHEN 'i' THEN 'INSERT' WHEN 'u' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END FROM regexp_split_to_table(rule.api, '') AS right_), ', '), rule.name);
		END IF;
		IF rule.worker <> '' THEN
			EXECUTE format('GRANT %s ON public.%I TO iuno_worker', array_to_string(ARRAY(SELECT CASE right_ WHEN 's' THEN 'SELECT' WHEN 'i' THEN 'INSERT' WHEN 'u' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END FROM regexp_split_to_table(rule.worker, '') AS right_), ', '), rule.name);
			EXECUTE format('CREATE POLICY iuno_worker_all ON public.%I TO iuno_worker USING (true)', rule.name);
		END IF;
		reached := CASE rule.whose
			WHEN 'own' THEN is_mine
			WHEN 'own or shared' THEN 'user_id IS NULL OR ' || is_mine
			WHEN 'shared' THEN 'true'
			WHEN 'part of' THEN format('EXISTS (SELECT FROM public.%I AS whole WHERE whole.id = %I.%I)', rule.whole, rule.name, rule.key)
		END;
		IF reached IS NOT NULL THEN
			EXECUTE format('CREATE POLICY iuno_api_reach ON public.%I TO iuno_api USING (%s)', rule.name, reached);
		END IF;
	END LOOP;
END;
$$;
--> statement-breakpoint
-- Which user belongs to an account has to be found out before anybody is signed in, and the first sign-in adds one.
CREATE POLICY iuno_api_reach ON public.users TO iuno_api
USING ((SELECT public.iuno_current_user_id()) IS NULL OR id = (SELECT public.iuno_current_user_id()));
--> statement-breakpoint
-- Changes to what everybody shares are written down without a user.
CREATE POLICY iuno_api_reach ON public.audit_events TO iuno_api
USING (user_id = (SELECT public.iuno_current_user_id()))
WITH CHECK (user_id IS NULL OR (SELECT public.iuno_current_user_id()) IS NULL OR user_id = (SELECT public.iuno_current_user_id()));
--> statement-breakpoint
-- An export tells how somebody signs in, but not with what: the jobs cannot read a password, key, or token.
GRANT SELECT (id, name, email, email_verified, image, two_factor_enabled, created_at, updated_at) ON public.auth_users TO iuno_worker;
--> statement-breakpoint
GRANT SELECT (id, user_id, expires_at, ip_address, user_agent, created_at, updated_at), DELETE ON public.auth_sessions TO iuno_worker;
--> statement-breakpoint
GRANT SELECT (id, user_id, account_id, provider_id, access_token_expires_at, refresh_token_expires_at, scope, created_at, updated_at) ON public.auth_accounts TO iuno_worker;
--> statement-breakpoint
GRANT SELECT (id, user_id, name, counter, device_type, backed_up, transports, aaguid, created_at) ON public.auth_passkeys TO iuno_worker;
--> statement-breakpoint
GRANT SELECT (id, expires_at), DELETE ON public.auth_verifications TO iuno_worker;
--> statement-breakpoint
CREATE POLICY iuno_worker_all ON public.auth_users TO iuno_worker USING (true);
--> statement-breakpoint
CREATE POLICY iuno_worker_all ON public.auth_sessions TO iuno_worker USING (true);
--> statement-breakpoint
CREATE POLICY iuno_worker_all ON public.auth_accounts TO iuno_worker USING (true);
--> statement-breakpoint
CREATE POLICY iuno_worker_all ON public.auth_passkeys TO iuno_worker USING (true);
--> statement-breakpoint
CREATE POLICY iuno_worker_all ON public.auth_verifications TO iuno_worker USING (true);
--> statement-breakpoint
-- The only things that the API can find out or do about others. Each does one thing.
CREATE FUNCTION public.iuno_is_id_taken(entity text, wanted uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT EXISTS (SELECT FROM public.sync_changes WHERE entity_type = entity AND entity_id = wanted) $$;
--> statement-breakpoint
CREATE FUNCTION public.iuno_is_instrument_used_by_others(instrument uuid, asking_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
	SELECT EXISTS (SELECT FROM public.transactions WHERE instrument_id = instrument AND user_id <> asking_user)
		OR EXISTS (SELECT FROM public.watchlist_items WHERE instrument_id = instrument AND user_id <> asking_user)
		OR EXISTS (SELECT FROM public.journal_entries WHERE instrument_id = instrument AND user_id <> asking_user)
$$;
--> statement-breakpoint
-- Only the browser itself knows its address, so whoever has it is the one who uses that browser now.
CREATE FUNCTION public.iuno_release_push_endpoint(address text, new_user uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$ DELETE FROM public.push_subscriptions WHERE endpoint = address AND user_id <> new_user $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.iuno_is_id_taken(text, uuid), public.iuno_is_instrument_used_by_others(uuid, uuid), public.iuno_release_push_endpoint(text, uuid)
FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.iuno_is_id_taken(text, uuid), public.iuno_is_instrument_used_by_others(uuid, uuid), public.iuno_release_push_endpoint(text, uuid)
TO iuno_api;
--> statement-breakpoint
-- Lets the tests act as the API, and an administrator try out what it can reach.
GRANT iuno_api TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
