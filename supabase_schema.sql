-- Staggerly Complete Fresh Supabase Schema & RPC Setup
-- Run this once in your new Supabase project's SQL Editor (https://supabase.com/dashboard -> SQL Editor).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Roles & First-Signup Admin Trigger
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- 2. Wallets & Append-Only Wallet Transactions
CREATE TABLE IF NOT EXISTS public.user_wallets (
  user_id uuid PRIMARY KEY,
  balance numeric(14,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  is_pro boolean NOT NULL DEFAULT false,
  is_suspended boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL,
  balance_after numeric(14,2) NOT NULL,
  kind text NOT NULL,
  note text,
  task_id uuid,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_transactions_user_time
  ON public.wallet_transactions (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_wallet_tx_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'wallet_transactions is append-only';
END;
$$;

DROP TRIGGER IF EXISTS wallet_transactions_append_only ON public.wallet_transactions;
CREATE TRIGGER wallet_transactions_append_only
  BEFORE UPDATE OR DELETE ON public.wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_wallet_tx_mutation();

CREATE OR REPLACE FUNCTION public.wallet_apply(
  _user_id uuid,
  _amount numeric,
  _kind text,
  _note text,
  _task_id uuid DEFAULT NULL,
  _actor_id uuid DEFAULT NULL
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _delta numeric(14,2) := round(_amount, 2);
  _balance numeric(14,2);
BEGIN
  IF _user_id IS NULL THEN RAISE EXCEPTION 'user required'; END IF;
  IF _delta IS NULL OR _delta = 0 THEN RAISE EXCEPTION 'amount must not be zero'; END IF;

  INSERT INTO public.user_wallets (user_id) VALUES (_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT balance INTO _balance
  FROM public.user_wallets
  WHERE user_id = _user_id
  FOR UPDATE;

  _balance := _balance + _delta;
  IF _balance < 0 THEN RAISE EXCEPTION 'insufficient balance'; END IF;

  UPDATE public.user_wallets
  SET balance = _balance, updated_at = now()
  WHERE user_id = _user_id;

  INSERT INTO public.wallet_transactions (user_id, amount, balance_after, kind, note, task_id, actor_id)
  VALUES (_user_id, _delta, _balance, _kind, _note, _task_id, _actor_id);

  RETURN _balance;
END;
$$;

REVOKE ALL ON FUNCTION public.wallet_apply(uuid, numeric, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_apply(uuid, numeric, text, text, uuid, uuid) TO service_role;

-- 3. User Settings & Integrations
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY,
  auto_sync_hours integer NOT NULL DEFAULT 12,
  default_markup numeric(8,2) NOT NULL DEFAULT 30,
  gap_variance numeric(6,4) NOT NULL DEFAULT 0.25,
  max_retries integer NOT NULL DEFAULT 2,
  qty_variance numeric(6,4) NOT NULL DEFAULT 0.2,
  quiet_end integer NOT NULL DEFAULT 7,
  quiet_start integer NOT NULL DEFAULT 1,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata'
);

CREATE TABLE IF NOT EXISTS public.user_integrations (
  user_id uuid PRIMARY KEY,
  token_ciphertext text NOT NULL,
  token_last4 text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Panels, Services, Retail Catalog, Currency Rates & Pools
CREATE TABLE IF NOT EXISTS public.panels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  api_url text NOT NULL,
  api_format text NOT NULL DEFAULT 'standard',
  api_adapter jsonb,
  api_key_ciphertext text NOT NULL,
  key_last4 text NOT NULL DEFAULT '',
  balance numeric(14,4),
  currency text,
  service_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'ok',
  last_error text,
  last_synced_at timestamptz,
  pro_owned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.panel_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  panel_id uuid NOT NULL REFERENCES public.panels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  service_id text NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT '',
  type text,
  platform text,
  customer_name text,
  rate numeric(14,4) NOT NULL DEFAULT 0,
  sell_rate numeric(14,4),
  min_qty integer NOT NULL DEFAULT 1,
  max_qty integer NOT NULL DEFAULT 1000000,
  refill boolean NOT NULL DEFAULT false,
  cancel boolean NOT NULL DEFAULT false,
  visible boolean NOT NULL DEFAULT false,
  pro_owned boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (panel_id, service_id)
);

CREATE INDEX IF NOT EXISTS panel_services_panel_idx ON public.panel_services (panel_id);
CREATE INDEX IF NOT EXISTS panel_services_visible_idx ON public.panel_services (visible, pro_owned, platform);

CREATE TABLE IF NOT EXISTS public.customer_services (
  id uuid PRIMARY KEY REFERENCES public.panel_services(id) ON DELETE CASCADE,
  platform text NOT NULL,
  name text NOT NULL,
  sell_rate numeric(14,4) NOT NULL,
  min_qty integer NOT NULL,
  max_qty integer NOT NULL,
  refill boolean NOT NULL DEFAULT false,
  cancel boolean NOT NULL DEFAULT false,
  custom_comments boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.service_pool_members (
  retail_service_id uuid NOT NULL REFERENCES public.panel_services(id) ON DELETE CASCADE,
  wholesale_service_id uuid NOT NULL REFERENCES public.panel_services(id) ON DELETE CASCADE,
  position integer NOT NULL,
  PRIMARY KEY (retail_service_id, position),
  UNIQUE (retail_service_id, wholesale_service_id)
);

CREATE TABLE IF NOT EXISTS public.currency_rates (
  currency text PRIMARY KEY,
  inr_rate numeric(14,6) NOT NULL,
  source_date text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.service_engagement(_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN lower(coalesce(_name, '')) LIKE '%comment%' THEN 'comments'
    WHEN lower(coalesce(_name, '')) ~ '(follower|subscriber|member)' THEN 'followers'
    WHEN lower(coalesce(_name, '')) LIKE '%like%' THEN 'likes'
    WHEN lower(coalesce(_name, '')) LIKE '%share%' THEN 'shares'
    WHEN lower(coalesce(_name, '')) LIKE '%save%' THEN 'saves'
    WHEN lower(coalesce(_name, '')) LIKE '%repost%' OR lower(coalesce(_name, '')) LIKE '%retweet%' THEN 'reposts'
    ELSE 'views'
  END;
$$;

CREATE OR REPLACE FUNCTION public.sync_customer_service()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.visible = true
     AND NEW.pro_owned = false
     AND NEW.platform IS NOT NULL
     AND NEW.sell_rate IS NOT NULL
     AND NEW.sell_rate > 0 THEN
    INSERT INTO public.customer_services (id, platform, name, sell_rate, min_qty, max_qty, refill, cancel, custom_comments)
    VALUES (
      NEW.id,
      NEW.platform,
      COALESCE(NULLIF(btrim(NEW.customer_name), ''), NEW.name),
      NEW.sell_rate,
      NEW.min_qty,
      NEW.max_qty,
      NEW.refill,
      NEW.cancel,
      (lower(coalesce(NEW.type, '')) LIKE '%custom comments%')
    )
    ON CONFLICT (id) DO UPDATE SET
      platform = EXCLUDED.platform,
      name = EXCLUDED.name,
      sell_rate = EXCLUDED.sell_rate,
      min_qty = EXCLUDED.min_qty,
      max_qty = EXCLUDED.max_qty,
      refill = EXCLUDED.refill,
      cancel = EXCLUDED.cancel,
      custom_comments = EXCLUDED.custom_comments;
  ELSE
    DELETE FROM public.customer_services WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS panel_services_sync_customer ON public.panel_services;
CREATE TRIGGER panel_services_sync_customer
  AFTER INSERT OR UPDATE OF visible, pro_owned, platform, customer_name, name, sell_rate, min_qty, max_qty, refill, cancel, type
  ON public.panel_services
  FOR EACH ROW EXECUTE FUNCTION public.sync_customer_service();

-- 5. Tasks, Metrics, Runs, Telemetry, Activity Log
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  link text NOT NULL,
  curve text NOT NULL,
  layers jsonb NOT NULL DEFAULT '[]'::jsonb,
  duration_minutes integer NOT NULL,
  start_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  source text NOT NULL DEFAULT 'customer',
  price numeric(14,2),
  naturalness numeric(6,2),
  pause_reason text,
  plan_note text,
  plan_revision text NOT NULL DEFAULT gen_random_uuid()::text,
  plan_source text,
  ai_review jsonb,
  ai_review_revision text,
  ai_reviewed_at timestamptz,
  approved_at timestamptz,
  completed_at timestamptz,
  initial_views integer,
  initial_likes integer,
  initial_count_at timestamptz,
  telemetry_source text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tasks_user_created ON public.tasks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.task_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  metric text NOT NULL,
  panel_id uuid NOT NULL,
  retail_service_id uuid,
  service_id text NOT NULL,
  service_name text,
  sell_rate numeric(14,4),
  total integer NOT NULL,
  runs_requested integer NOT NULL,
  min_qty integer NOT NULL,
  max_qty integer NOT NULL,
  lag_minutes integer NOT NULL DEFAULT 0,
  gap_variance numeric(6,4) NOT NULL DEFAULT 0.25,
  qty_variance numeric(6,4) NOT NULL DEFAULT 0.2,
  backup_service_ids text[] NOT NULL DEFAULT '{}'::text[]
);

CREATE INDEX IF NOT EXISTS task_metrics_task_idx ON public.task_metrics (task_id);

CREATE TABLE IF NOT EXISTS public.runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES public.task_metrics(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  seq integer NOT NULL,
  quantity integer NOT NULL,
  comments text,
  planned_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  dispatch_panel_id uuid,
  dispatch_service_id text,
  panel_order_id text,
  order_status text,
  order_remains integer,
  status_checked_at timestamptz,
  refunded_at timestamptz,
  error text
);

CREATE INDEX IF NOT EXISTS runs_due_idx ON public.runs (status, planned_at);
CREATE INDEX IF NOT EXISTS runs_task_idx ON public.runs (task_id, planned_at);

CREATE TABLE IF NOT EXISTS public.task_telemetry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  views integer,
  likes integer,
  observed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, observed_at)
);

CREATE TABLE IF NOT EXISTS public.activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  task_id uuid,
  run_id uuid,
  level text NOT NULL DEFAULT 'info',
  kind text NOT NULL,
  message text NOT NULL,
  detail jsonb,
  notify boolean NOT NULL DEFAULT false,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS activity_log_user_time ON public.activity_log (user_id, created_at DESC);

-- 6. Copilot, Pro Bundles & Reel Preflights
CREATE TABLE IF NOT EXISTS public.copilot_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL DEFAULT 'New chat',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.copilot_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.copilot_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  role text NOT NULL,
  parts jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS copilot_messages_thread_time ON public.copilot_messages (thread_id, created_at);

CREATE TABLE IF NOT EXISTS public.pro_bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  platform text NOT NULL DEFAULT 'instagram',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reel_preflights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  link text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  actor_run_id text,
  dataset_id text,
  snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, link)
);

-- 7. Signup Role + Wallet + Settings Trigger
CREATE OR REPLACE FUNCTION public.on_auth_user_created_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role public.app_role;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('staggerly_first_admin_role'));
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin') THEN
    _role := 'admin';
  ELSE
    _role := 'user';
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, _role)
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_wallets (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.on_auth_user_created_role() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS on_auth_user_created_role ON auth.users;
CREATE TRIGGER on_auth_user_created_role
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.on_auth_user_created_role();

-- 8. Admin, Scheduler, Refund & Preflight RPCs
CREATE OR REPLACE FUNCTION public.admin_set_access(_actor_id uuid, _enabled boolean, _target_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _had boolean;
  _admins integer;
BEGIN
  IF _actor_id IS NULL OR NOT public.has_role(_actor_id, 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF NOT _enabled AND _actor_id = _target_id THEN
    RAISE EXCEPTION 'Cannot remove your own admin access';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('staggerly_admin_set_access'));
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _target_id AND role = 'admin') INTO _had;

  IF _enabled THEN
    IF _had THEN RETURN false; END IF;
    INSERT INTO public.user_roles (user_id, role) VALUES (_target_id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
    INSERT INTO public.activity_log (user_id, kind, message)
    VALUES (_actor_id, 'admin', 'Granted admin access to ' || _target_id::text);
    RETURN true;
  ELSE
    IF NOT _had THEN RETURN false; END IF;
    SELECT count(*) INTO _admins FROM public.user_roles WHERE role = 'admin';
    IF _admins <= 1 THEN RAISE EXCEPTION 'Cannot remove the last administrator'; END IF;
    DELETE FROM public.user_roles WHERE user_id = _target_id AND role = 'admin';
    INSERT INTO public.activity_log (user_id, kind, message)
    VALUES (_actor_id, 'admin', 'Revoked admin access from ' || _target_id::text);
    RETURN true;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_access(uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_access(uuid, boolean, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_apply_service_markup(_markup numeric, _panel_id uuid, _user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _currency text;
  _inr_rate numeric := 1;
  _updated integer := 0;
BEGIN
  SELECT currency INTO _currency FROM public.panels WHERE id = _panel_id AND user_id = _user_id AND pro_owned = false;
  IF NOT FOUND THEN RETURN 0; END IF;

  IF upper(coalesce(_currency, 'INR')) <> 'INR' THEN
    SELECT inr_rate INTO _inr_rate FROM public.currency_rates WHERE upper(currency) = upper(_currency);
    IF NOT FOUND OR _inr_rate IS NULL OR _inr_rate <= 0 THEN
      RAISE EXCEPTION 'Missing currency rate for %', _currency;
    END IF;
  END IF;

  UPDATE public.panel_services
  SET sell_rate = round((rate * _inr_rate * (1 + (_markup / 100.0)))::numeric, 2),
      updated_at = now()
  WHERE panel_id = _panel_id AND pro_owned = false AND rate > 0;

  GET DIAGNOSTICS _updated = ROW_COUNT;
  RETURN _updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_apply_service_markup(numeric, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_apply_service_markup(numeric, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_set_service_pool(_actor_id uuid, _members uuid[], _retail_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _base public.panel_services%ROWTYPE;
  _member public.panel_services%ROWTYPE;
  _pos integer := 0;
  _mid uuid;
BEGIN
  IF _actor_id IS NULL OR NOT public.has_role(_actor_id, 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF _members IS NULL OR array_length(_members, 1) IS NULL OR array_length(_members, 1) > 3 THEN
    RAISE EXCEPTION 'Pool must contain 1 to 3 services';
  END IF;

  SELECT * INTO _base FROM public.panel_services WHERE id = _retail_id FOR UPDATE;
  IF NOT FOUND OR _base.pro_owned THEN
    RAISE EXCEPTION 'Retail service not found';
  END IF;

  DELETE FROM public.service_pool_members WHERE retail_service_id = _retail_id;

  FOREACH _mid IN ARRAY _members LOOP
    _pos := _pos + 1;
    SELECT * INTO _member FROM public.panel_services WHERE id = _mid;
    IF NOT FOUND OR _member.pro_owned THEN
      RAISE EXCEPTION 'Pool member service not found';
    END IF;
    IF _member.platform IS DISTINCT FROM _base.platform
       OR _member.type IS DISTINCT FROM _base.type
       OR public.service_engagement(_member.name) <> public.service_engagement(_base.name)
       OR _member.min_qty > _base.min_qty
       OR _member.max_qty < _base.max_qty THEN
      RAISE EXCEPTION 'Pool member incompatible with retail service';
    END IF;

    INSERT INTO public.service_pool_members (retail_service_id, wholesale_service_id, position)
    VALUES (_retail_id, _mid, _pos);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_service_pool(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_service_pool(uuid, uuid[], uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_due_runs(lookahead_seconds integer, max_rows integer)
RETURNS SETOF public.runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT r.id
    FROM public.runs r
    JOIN public.tasks t ON t.id = r.task_id
    WHERE r.status = 'pending'
      AND t.status = 'running'
      AND r.planned_at <= now() + make_interval(secs => GREATEST(lookahead_seconds, 0))
    ORDER BY r.planned_at ASC, r.seq ASC
    LIMIT GREATEST(max_rows, 1)
    FOR UPDATE OF r SKIP LOCKED
  )
  UPDATE public.runs r
  SET status = 'sending',
      claimed_at = now(),
      attempts = r.attempts + 1
  FROM due
  WHERE r.id = due.id
  RETURNING r.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_runs(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_runs(integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.refund_run_remains(_remains integer, _run_id uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _r public.runs%ROWTYPE;
  _m public.task_metrics%ROWTYPE;
  _t public.tasks%ROWTYPE;
  _qty integer;
  _refund numeric(14,2) := 0;
BEGIN
  SELECT * INTO _r FROM public.runs WHERE id = _run_id FOR UPDATE;
  IF NOT FOUND OR _r.refunded_at IS NOT NULL THEN RETURN 0; END IF;

  SELECT * INTO _t FROM public.tasks WHERE id = _r.task_id;
  SELECT * INTO _m FROM public.task_metrics WHERE id = _r.metric_id;

  IF _t.source = 'customer' AND _m.sell_rate IS NOT NULL AND _m.sell_rate > 0 AND _r.quantity > 0 THEN
    _qty := LEAST(GREATEST(COALESCE(_remains, 0), 0), _r.quantity);
    _refund := round(((_qty::numeric / 1000.0) * _m.sell_rate)::numeric, 2);
    IF _refund > 0 THEN
      PERFORM public.wallet_apply(
        _r.user_id,
        _refund,
        'refund',
        'Undelivered run #' || _r.seq || ' refund (' || _t.name || ')',
        _r.task_id,
        NULL
      );
    END IF;
  END IF;

  UPDATE public.runs SET refunded_at = now() WHERE id = _run_id;
  RETURN _refund;
END;
$$;

REVOKE ALL ON FUNCTION public.refund_run_remains(integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_run_remains(integer, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.refund_task_unsent(_task_id uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _r public.runs%ROWTYPE;
  _total numeric(14,2) := 0;
  _one numeric(14,2);
BEGIN
  FOR _r IN
    SELECT * FROM public.runs
    WHERE task_id = _task_id
      AND refunded_at IS NULL
      AND status IN ('pending', 'failed', 'skipped')
    FOR UPDATE
  LOOP
    _one := public.refund_run_remains(_r.quantity, _r.id);
    _total := _total + _one;
  END LOOP;
  RETURN _total;
END;
$$;

REVOKE ALL ON FUNCTION public.refund_task_unsent(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_task_unsent(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_reel_preflight(_link text, _user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _row public.reel_preflights%ROWTYPE;
BEGIN
  SELECT * INTO _row FROM public.reel_preflights WHERE user_id = _user_id AND link = _link FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.reel_preflights (user_id, link, status)
    VALUES (_user_id, _link, 'pending')
    RETURNING * INTO _row;
    RETURN _row.id;
  END IF;
  IF _row.status = 'pending' AND _row.created_at > now() - interval '10 minutes' THEN
    RETURN NULL;
  END IF;
  UPDATE public.reel_preflights
  SET status = 'pending', actor_run_id = NULL, dataset_id = NULL, created_at = now(), updated_at = now()
  WHERE id = _row.id;
  RETURN _row.id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_reel_preflight(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_reel_preflight(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_reel_refresh(_link text, _user_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _row public.reel_preflights%ROWTYPE;
BEGIN
  SELECT * INTO _row FROM public.reel_preflights WHERE user_id = _user_id AND link = _link FOR UPDATE;
  IF NOT FOUND THEN
    RETURN public.claim_reel_preflight(_link, _user_id);
  END IF;
  IF _row.updated_at > now() - interval '60 seconds' AND _row.status = 'pending' THEN
    RETURN NULL;
  END IF;
  UPDATE public.reel_preflights
  SET status = 'pending', actor_run_id = NULL, dataset_id = NULL, created_at = now(), updated_at = now()
  WHERE id = _row.id;
  RETURN _row.id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_reel_refresh(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_reel_refresh(text, uuid) TO service_role;

-- 9. Grants & Row Level Security (RLS)
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_roles_read ON public.user_roles;
CREATE POLICY user_roles_read ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT ON public.user_wallets TO authenticated;
GRANT ALL ON public.user_wallets TO service_role;
ALTER TABLE public.user_wallets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_wallets_read ON public.user_wallets;
CREATE POLICY user_wallets_read ON public.user_wallets FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT ON public.wallet_transactions TO authenticated;
GRANT ALL ON public.wallet_transactions TO service_role;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wallet_tx_read ON public.wallet_transactions;
CREATE POLICY wallet_tx_read ON public.wallet_transactions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT, INSERT, UPDATE ON public.user_settings TO authenticated;
GRANT ALL ON public.user_settings TO service_role;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_settings_own ON public.user_settings;
CREATE POLICY user_settings_own ON public.user_settings FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.user_integrations FROM anon, authenticated;
GRANT SELECT (user_id, token_last4, verified_at) ON public.user_integrations TO authenticated;
GRANT ALL ON public.user_integrations TO service_role;
ALTER TABLE public.user_integrations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_integrations_own ON public.user_integrations;
CREATE POLICY user_integrations_own ON public.user_integrations FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.panels FROM anon, authenticated;
GRANT SELECT (id, user_id, name, api_url, api_format, api_adapter, key_last4, balance, currency, service_count, status, last_error, last_synced_at, pro_owned, created_at)
  ON public.panels TO authenticated;
GRANT ALL ON public.panels TO service_role;
ALTER TABLE public.panels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS panels_read ON public.panels;
CREATE POLICY panels_read ON public.panels FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT ON public.panel_services TO authenticated;
GRANT ALL ON public.panel_services TO service_role;
ALTER TABLE public.panel_services ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS panel_services_read ON public.panel_services;
CREATE POLICY panel_services_read ON public.panel_services FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT ON public.customer_services TO anon, authenticated;
GRANT ALL ON public.customer_services TO service_role;
ALTER TABLE public.customer_services ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_services_read ON public.customer_services;
CREATE POLICY customer_services_read ON public.customer_services FOR SELECT TO anon, authenticated
  USING (true);

GRANT SELECT ON public.service_pool_members TO authenticated;
GRANT ALL ON public.service_pool_members TO service_role;
ALTER TABLE public.service_pool_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pool_members_admin ON public.service_pool_members;
CREATE POLICY pool_members_admin ON public.service_pool_members FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT ON public.currency_rates TO authenticated;
GRANT ALL ON public.currency_rates TO service_role;
ALTER TABLE public.currency_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS currency_rates_read ON public.currency_rates;
CREATE POLICY currency_rates_read ON public.currency_rates FOR SELECT TO authenticated
  USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tasks_own ON public.tasks;
CREATE POLICY tasks_own ON public.tasks FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_metrics TO authenticated;
GRANT ALL ON public.task_metrics TO service_role;
ALTER TABLE public.task_metrics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS task_metrics_own ON public.task_metrics;
CREATE POLICY task_metrics_own ON public.task_metrics FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.runs TO authenticated;
GRANT ALL ON public.runs TO service_role;
ALTER TABLE public.runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runs_own ON public.runs;
CREATE POLICY runs_own ON public.runs FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT ON public.task_telemetry TO authenticated;
GRANT ALL ON public.task_telemetry TO service_role;
ALTER TABLE public.task_telemetry ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS task_telemetry_own ON public.task_telemetry;
CREATE POLICY task_telemetry_own ON public.task_telemetry FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT, UPDATE ON public.activity_log TO authenticated;
GRANT ALL ON public.activity_log TO service_role;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS activity_log_own ON public.activity_log;
CREATE POLICY activity_log_own ON public.activity_log FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
DROP POLICY IF EXISTS activity_log_mark_read ON public.activity_log;
CREATE POLICY activity_log_mark_read ON public.activity_log FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.copilot_threads TO authenticated;
GRANT ALL ON public.copilot_threads TO service_role;
ALTER TABLE public.copilot_threads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS copilot_threads_own ON public.copilot_threads;
CREATE POLICY copilot_threads_own ON public.copilot_threads FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.copilot_messages TO authenticated;
GRANT ALL ON public.copilot_messages TO service_role;
ALTER TABLE public.copilot_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS copilot_messages_own ON public.copilot_messages;
CREATE POLICY copilot_messages_own ON public.copilot_messages FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pro_bundles TO authenticated;
GRANT ALL ON public.pro_bundles TO service_role;
ALTER TABLE public.pro_bundles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pro_bundles_own ON public.pro_bundles;
CREATE POLICY pro_bundles_own ON public.pro_bundles FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

GRANT SELECT ON public.reel_preflights TO authenticated;
GRANT ALL ON public.reel_preflights TO service_role;
ALTER TABLE public.reel_preflights ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reel_preflights_own ON public.reel_preflights;
CREATE POLICY reel_preflights_own ON public.reel_preflights FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 10. Manual Payment Deposits (from drizzle/migrations/0000)
CREATE TABLE IF NOT EXISTS public.payment_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
  utr text NOT NULL UNIQUE CHECK (utr ~ '^[0-9]{12}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.payment_deposits TO authenticated;
GRANT ALL ON public.payment_deposits TO service_role;
ALTER TABLE public.payment_deposits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deposits_read ON public.payment_deposits;
CREATE POLICY deposits_read ON public.payment_deposits FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX IF NOT EXISTS deposits_user_time ON public.payment_deposits (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS deposits_status_time ON public.payment_deposits (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.submit_payment_deposit(_user_id uuid, _amount numeric, _utr text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _id uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.user_wallets WHERE user_id = _user_id AND is_suspended) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;
  IF _amount IS NULL OR _amount <> round(_amount, 2) THEN
    RAISE EXCEPTION 'Invalid amount';
  END IF;
  INSERT INTO public.payment_deposits (user_id, amount, utr)
  VALUES (_user_id, _amount, _utr)
  RETURNING id INTO _id;
  RETURN _id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_payment_deposit(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payment_deposit(uuid, numeric, text) TO service_role;

CREATE OR REPLACE FUNCTION public.review_payment_deposit(_id uuid, _actor_id uuid, _approve boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _row public.payment_deposits%ROWTYPE;
  _status text;
BEGIN
  IF NOT public.has_role(_actor_id, 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT * INTO _row FROM public.payment_deposits WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment request not found'; END IF;
  IF _row.status <> 'pending' THEN RETURN _row.status; END IF;
  _status := CASE WHEN _approve THEN 'approved' ELSE 'rejected' END;
  IF _approve THEN
    PERFORM public.wallet_apply(_row.user_id, _row.amount, 'deposit', 'UPI deposit ' || _row.utr, NULL, _actor_id);
  END IF;
  UPDATE public.payment_deposits SET status = _status, reviewed_by = _actor_id, reviewed_at = now() WHERE id = _id;
  RETURN _status;
END;
$$;

REVOKE ALL ON FUNCTION public.review_payment_deposit(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_payment_deposit(uuid, uuid, boolean) TO service_role;

-- 11. Affiliates, Referrals & Idempotent Requests (from drizzle/migrations/0001 + 0002)
CREATE TABLE IF NOT EXISTS public.affiliate_accounts (
  user_id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(12), 'hex'),
  available numeric(14,2) NOT NULL DEFAULT 0 CHECK (available >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.affiliate_accounts TO authenticated;
GRANT ALL ON public.affiliate_accounts TO service_role;
ALTER TABLE public.affiliate_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS affiliate_accounts_read ON public.affiliate_accounts;
CREATE POLICY affiliate_accounts_read ON public.affiliate_accounts FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE TABLE IF NOT EXISTS public.affiliate_referrals (
  user_id uuid PRIMARY KEY,
  referrer_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id),
  approved_count integer NOT NULL DEFAULT 0,
  deposit_total numeric(14,2) NOT NULL DEFAULT 0,
  commission_total numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id <> referrer_id)
);
GRANT SELECT ON public.affiliate_referrals TO authenticated;
GRANT ALL ON public.affiliate_referrals TO service_role;
ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS affiliate_referrals_read ON public.affiliate_referrals;
CREATE POLICY affiliate_referrals_read ON public.affiliate_referrals FOR SELECT TO authenticated
  USING (referrer_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX IF NOT EXISTS affiliate_referrals_owner ON public.affiliate_referrals (referrer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.affiliate_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id),
  user_id uuid NOT NULL,
  deposit_id uuid NOT NULL UNIQUE REFERENCES public.payment_deposits(id),
  deposit_amount numeric(14,2) NOT NULL,
  deposit_number integer NOT NULL CHECK (deposit_number BETWEEN 1 AND 5),
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.affiliate_commissions TO authenticated;
GRANT ALL ON public.affiliate_commissions TO service_role;
ALTER TABLE public.affiliate_commissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS affiliate_commissions_read ON public.affiliate_commissions;
CREATE POLICY affiliate_commissions_read ON public.affiliate_commissions FOR SELECT TO authenticated
  USING (referrer_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX IF NOT EXISTS affiliate_commissions_owner ON public.affiliate_commissions (referrer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.affiliate_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id),
  amount numeric(14,2) NOT NULL CHECK (amount >= 200),
  upi_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
  payout_reference text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.affiliate_withdrawals TO authenticated;
GRANT ALL ON public.affiliate_withdrawals TO service_role;
ALTER TABLE public.affiliate_withdrawals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS affiliate_withdrawals_read ON public.affiliate_withdrawals;
CREATE POLICY affiliate_withdrawals_read ON public.affiliate_withdrawals FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX IF NOT EXISTS affiliate_withdrawals_owner ON public.affiliate_withdrawals (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS affiliate_withdrawals_created ON public.affiliate_withdrawals (created_at DESC);

CREATE TABLE IF NOT EXISTS public.affiliate_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.affiliate_transfers TO authenticated;
GRANT ALL ON public.affiliate_transfers TO service_role;
ALTER TABLE public.affiliate_transfers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS affiliate_transfers_read ON public.affiliate_transfers;
CREATE POLICY affiliate_transfers_read ON public.affiliate_transfers FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX IF NOT EXISTS affiliate_transfers_owner ON public.affiliate_transfers (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.affiliate_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL,
  upi_id text,
  result_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.affiliate_requests TO authenticated;
GRANT ALL ON public.affiliate_requests TO service_role;
ALTER TABLE public.affiliate_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS affiliate_requests_read ON public.affiliate_requests;
CREATE POLICY affiliate_requests_read ON public.affiliate_requests FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX IF NOT EXISTS affiliate_requests_owner ON public.affiliate_requests (user_id, created_at DESC);

INSERT INTO public.affiliate_accounts (user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.affiliate_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.affiliate_accounts (user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  INSERT INTO public.affiliate_referrals (user_id, referrer_id)
  SELECT NEW.id, user_id FROM public.affiliate_accounts
  WHERE code = NEW.raw_user_meta_data->>'referral_code' AND user_id <> NEW.id
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_new_user() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS on_auth_affiliate_signup ON auth.users;
CREATE TRIGGER on_auth_affiliate_signup
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.affiliate_new_user();

CREATE OR REPLACE FUNCTION public.affiliate_claim(_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _created timestamptz;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT created_at INTO _created FROM auth.users WHERE id = _uid;
  IF _created IS NULL OR _created < now() - interval '10 minutes' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(_uid::text));
  IF EXISTS (SELECT 1 FROM public.payment_deposits WHERE user_id = _uid) THEN RETURN false; END IF;
  INSERT INTO public.affiliate_referrals (user_id, referrer_id)
  SELECT _uid, user_id FROM public.affiliate_accounts
  WHERE code = _code AND user_id <> _uid
  ON CONFLICT DO NOTHING;
  RETURN EXISTS (
    SELECT 1 FROM public.affiliate_referrals r
    JOIN public.affiliate_accounts a ON a.user_id = r.referrer_id
    WHERE r.user_id = _uid AND a.code = _code
  );
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_claim(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.affiliate_claim(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.affiliate_deposit_reward()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _r public.affiliate_referrals%ROWTYPE;
  _reward numeric(14,2);
BEGIN
  IF NEW.status <> 'approved' OR OLD.status = 'approved' THEN RETURN NEW; END IF;
  SELECT * INTO _r FROM public.affiliate_referrals WHERE user_id = NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  _reward := CASE WHEN _r.approved_count < 5 THEN round(NEW.amount * 0.05, 2) ELSE 0 END;
  UPDATE public.affiliate_referrals
  SET approved_count = approved_count + 1,
      deposit_total = deposit_total + NEW.amount,
      commission_total = commission_total + _reward
  WHERE user_id = NEW.user_id;
  IF _r.approved_count < 5 THEN
    INSERT INTO public.affiliate_commissions (referrer_id, user_id, deposit_id, deposit_amount, deposit_number, amount)
    VALUES (_r.referrer_id, NEW.user_id, NEW.id, NEW.amount, _r.approved_count + 1, _reward);
    UPDATE public.affiliate_accounts SET available = available + _reward WHERE user_id = _r.referrer_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_deposit_reward() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS affiliate_reward_on_approval ON public.payment_deposits;
CREATE TRIGGER affiliate_reward_on_approval
  AFTER UPDATE OF status ON public.payment_deposits
  FOR EACH ROW EXECUTE FUNCTION public.affiliate_deposit_reward();

CREATE OR REPLACE FUNCTION public.affiliate_move(_amount numeric, _upi text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _balance numeric;
  _id uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _amount IS NULL OR _amount <= 0 OR _amount <> round(_amount, 2) THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  IF EXISTS (SELECT 1 FROM public.user_wallets WHERE user_id = _uid AND is_suspended) THEN RAISE EXCEPTION 'Account suspended'; END IF;
  IF _upi IS NOT NULL AND (_amount < 200 OR length(_upi) > 100 OR _upi !~ '^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$') THEN
    RAISE EXCEPTION 'Minimum withdrawal is INR 200; enter a valid UPI ID';
  END IF;
  SELECT available INTO _balance FROM public.affiliate_accounts WHERE user_id = _uid FOR UPDATE;
  IF NOT FOUND OR _balance < _amount THEN RAISE EXCEPTION 'Insufficient affiliate earnings'; END IF;
  UPDATE public.affiliate_accounts SET available = available - _amount WHERE user_id = _uid;
  IF _upi IS NULL THEN
    INSERT INTO public.affiliate_transfers (user_id, amount) VALUES (_uid, _amount) RETURNING id INTO _id;
    PERFORM public.wallet_apply(_uid, _amount, 'affiliate', 'Affiliate earnings transferred to wallet', NULL, NULL);
  ELSE
    INSERT INTO public.affiliate_withdrawals (user_id, amount, upi_id) VALUES (_uid, _amount, _upi) RETURNING id INTO _id;
  END IF;
  RETURN _id;
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_move(numeric, text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.affiliate_move_request(_request uuid, _amount numeric, _upi text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _r public.affiliate_requests%ROWTYPE;
  _result uuid;
BEGIN
  IF _uid IS NULL OR _request IS NULL THEN RAISE EXCEPTION 'Sign in and request ID required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(_request::text));
  SELECT * INTO _r FROM public.affiliate_requests WHERE id = _request;
  IF FOUND THEN
    IF _r.user_id <> _uid OR _r.amount IS DISTINCT FROM _amount OR _r.upi_id IS DISTINCT FROM _upi THEN
      RAISE EXCEPTION 'Request does not match';
    END IF;
    RETURN _r.result_id;
  END IF;
  _result := public.affiliate_move(_amount, _upi);
  INSERT INTO public.affiliate_requests (id, user_id, amount, upi_id, result_id)
  VALUES (_request, _uid, _amount, _upi, _result);
  RETURN _result;
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_move_request(uuid, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.affiliate_move_request(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.affiliate_review(_id uuid, _paid boolean, _reference text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _w public.affiliate_withdrawals%ROWTYPE;
BEGIN
  IF _uid IS NULL OR NOT public.has_role(_uid, 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT * INTO _w FROM public.affiliate_withdrawals WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  IF _w.status <> 'pending' THEN RETURN _w.status; END IF;
  IF _paid AND (NULLIF(btrim(_reference), '') IS NULL OR length(_reference) > 150) THEN
    RAISE EXCEPTION 'Payout reference required';
  END IF;
  IF NOT _paid THEN
    UPDATE public.affiliate_accounts SET available = available + _w.amount WHERE user_id = _w.user_id;
  END IF;
  UPDATE public.affiliate_withdrawals
  SET status = CASE WHEN _paid THEN 'paid' ELSE 'rejected' END,
      payout_reference = CASE WHEN _paid THEN btrim(_reference) ELSE NULL END,
      reviewed_by = _uid,
      reviewed_at = now()
  WHERE id = _id;
  INSERT INTO public.activity_log (user_id, kind, message)
  VALUES (_uid, 'affiliate', CASE WHEN _paid THEN 'Withdrawal marked paid: ' ELSE 'Withdrawal rejected: ' END || _id::text);
  RETURN CASE WHEN _paid THEN 'paid' ELSE 'rejected' END;
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_review(uuid, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.affiliate_review(uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.affiliate_dashboard(_page integer DEFAULT 0, _admin boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _account public.affiliate_accounts%ROWTYPE;
  _result jsonb;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _admin AND NOT public.has_role(_uid, 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT * INTO _account FROM public.affiliate_accounts WHERE user_id = _uid;
  SELECT jsonb_build_object(
    'code', _account.code,
    'available', _account.available,
    'joined', (SELECT count(*) FROM public.affiliate_referrals WHERE _admin OR referrer_id = _uid),
    'earned', (SELECT COALESCE(sum(amount), 0) FROM public.affiliate_commissions WHERE _admin OR referrer_id = _uid),
    'pending', (SELECT COALESCE(sum(amount), 0) FROM public.affiliate_withdrawals WHERE status = 'pending' AND (_admin OR user_id = _uid)),
    'transferred', (SELECT COALESCE(sum(amount), 0) FROM public.affiliate_transfers WHERE _admin OR user_id = _uid),
    'paid', (SELECT COALESCE(sum(amount), 0) FROM public.affiliate_withdrawals WHERE status = 'paid' AND (_admin OR user_id = _uid)),
    'accounts', CASE WHEN _admin THEN (SELECT count(*) FROM public.affiliate_accounts) ELSE 1 END,
    'referrals', COALESCE((
      SELECT jsonb_agg(to_jsonb(s)) FROM (
        SELECT r.user_id, r.referrer_id, a.code, r.approved_count, r.deposit_total, r.commission_total, r.created_at,
               CASE WHEN _admin THEN u.email ELSE left(split_part(u.email, '@', 1), 2) || '***@' || split_part(u.email, '@', 2) END AS email
        FROM public.affiliate_referrals r
        JOIN public.affiliate_accounts a ON a.user_id = r.referrer_id
        LEFT JOIN auth.users u ON u.id = r.user_id
        WHERE _admin OR r.referrer_id = _uid
        ORDER BY r.created_at DESC, r.user_id
        LIMIT 20 OFFSET GREATEST(_page, 0) * 20
      ) s
    ), '[]'::jsonb),
    'withdrawal_count', (SELECT count(*) FROM public.affiliate_withdrawals WHERE _admin OR user_id = _uid),
    'withdrawals', COALESCE((
      SELECT jsonb_agg(to_jsonb(s)) FROM (
        SELECT id, user_id, amount, upi_id, status, payout_reference, created_at
        FROM public.affiliate_withdrawals
        WHERE _admin OR user_id = _uid
        ORDER BY created_at DESC, id
        LIMIT 20 OFFSET GREATEST(_page, 0) * 20
      ) s
    ), '[]'::jsonb)
  ) INTO _result;
  RETURN _result;
END;
$$;
REVOKE ALL ON FUNCTION public.affiliate_dashboard(integer, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.affiliate_dashboard(integer, boolean) TO authenticated;
