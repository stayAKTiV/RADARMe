-- Guardian Phase 2 operational persistence.
-- Applied only through an owner-approved staging/production migration process.
--
-- Guardian stores its operational memory (tasks, incidents, approvals, event
-- records, audit history, regression baseline, last verified commit and
-- health snapshots) in the RADARMe Supabase Postgres database. Row Level
-- Security is enabled on every table with NO public policies: only the
-- service role (Guardian server runtime) can read or write. Client code never
-- touches these tables.

CREATE TABLE IF NOT EXISTS public.guardian_state (
  id text PRIMARY KEY,
  snapshot jsonb NOT NULL,
  saved_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.guardian_events (
  id text PRIMARY KEY,
  category text NOT NULL,
  kind text NOT NULL,
  source text NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.guardian_webhook_deliveries (
  delivery_id text PRIMARY KEY,
  event_id text,
  status text NOT NULL CHECK (status IN ('accepted', 'duplicate', 'rejected', 'dead_letter')),
  reason text,
  payload jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0)
);

CREATE TABLE IF NOT EXISTS public.guardian_incidents (
  id text PRIMARY KEY,
  title text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('P0', 'P1', 'P2', 'P3', 'P4')),
  state text NOT NULL,
  source text NOT NULL,
  event_id text,
  task_id text,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  timeline jsonb NOT NULL DEFAULT '[]'::jsonb,
  resolution text,
  opened_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS public.guardian_approvals (
  id text PRIMARY KEY,
  task_id text NOT NULL,
  operation text NOT NULL,
  scope text NOT NULL,
  approved_by text NOT NULL,
  approved_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  granted_to text NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.guardian_audit (
  seq bigserial PRIMARY KEY,
  at timestamptz NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  subject text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('accepted', 'rejected', 'executed', 'failed', 'escalated')),
  detail text
);

CREATE INDEX IF NOT EXISTS guardian_events_kind_idx
  ON public.guardian_events (kind, occurred_at DESC);
CREATE INDEX IF NOT EXISTS guardian_incidents_state_idx
  ON public.guardian_incidents (state, updated_at DESC);
CREATE INDEX IF NOT EXISTS guardian_deliveries_status_idx
  ON public.guardian_webhook_deliveries (status, received_at DESC);
CREATE INDEX IF NOT EXISTS guardian_audit_subject_idx
  ON public.guardian_audit (subject, at DESC);

ALTER TABLE public.guardian_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_audit ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.guardian_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guardian_state_updated_at ON public.guardian_state;
CREATE TRIGGER guardian_state_updated_at
  BEFORE UPDATE ON public.guardian_state
  FOR EACH ROW EXECUTE FUNCTION public.guardian_touch_updated_at();
