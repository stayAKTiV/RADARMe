-- Phase Three A.1.2 security controls.
-- Applied only through an owner-approved staging/production migration process.

CREATE TABLE IF NOT EXISTS public.security_rate_limits (
  key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  hit_count integer NOT NULL CHECK (hit_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_verification_tokens_user_idx
  ON public.email_verification_tokens (user_id, expires_at DESC);

ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_verification_tokens ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer,
  p_now timestamptz DEFAULT now()
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  row public.security_rate_limits;
  next_count integer;
  reset_at timestamptz;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR p_limit < 1 OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'invalid rate-limit arguments';
  END IF;
  INSERT INTO public.security_rate_limits(key, window_started_at, hit_count, updated_at)
    VALUES (p_key, p_now, 0, p_now)
    ON CONFLICT (key) DO NOTHING;
  SELECT * INTO row FROM public.security_rate_limits WHERE key = p_key FOR UPDATE;
  IF p_now >= row.window_started_at + make_interval(secs => p_window_seconds) THEN
    row.window_started_at := p_now;
    row.hit_count := 0;
  END IF;
  next_count := row.hit_count + 1;
  reset_at := row.window_started_at + make_interval(secs => p_window_seconds);
  UPDATE public.security_rate_limits
    SET window_started_at = row.window_started_at, hit_count = next_count, updated_at = p_now
    WHERE key = p_key;
  RETURN jsonb_build_object(
    'allowed', next_count <= p_limit,
    'remaining', GREATEST(0, p_limit - next_count),
    'retryAfterSeconds', GREATEST(1, CEIL(EXTRACT(EPOCH FROM (reset_at - p_now))))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer, timestamptz) FROM PUBLIC;

-- Supabase-managed roles do not exist on a plain PostgreSQL instance, so each
-- role-specific grant follows migration 0003 and is applied only when present.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer, timestamptz) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer, timestamptz) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer, timestamptz) TO service_role';
  END IF;
END
$$;
