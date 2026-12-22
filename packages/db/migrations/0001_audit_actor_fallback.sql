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
REVOKE EXECUTE ON FUNCTION public.iuno_capture_audit_event() FROM PUBLIC, anon, authenticated;
