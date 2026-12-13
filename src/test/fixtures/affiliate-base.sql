-- Isolated PostgreSQL fixture only; never applied to Lovable Cloud.
CREATE EXTENSION pgcrypto;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now());
CREATE TYPE public.app_role AS ENUM('admin','user');
CREATE TABLE public.user_roles(user_id uuid,role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid,_role public.app_role) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
CREATE TABLE public.user_wallets(user_id uuid PRIMARY KEY,balance numeric(14,2) DEFAULT 0,is_suspended boolean DEFAULT false,updated_at timestamptz DEFAULT now());
CREATE TABLE public.wallet_transactions(id uuid DEFAULT gen_random_uuid(),user_id uuid,amount numeric,balance_after numeric,kind text,note text,task_id uuid,actor_id uuid);
CREATE TABLE public.activity_log(user_id uuid,kind text,message text);
-- Matches the verified live wallet_apply implementation.
CREATE FUNCTION public.wallet_apply(_user_id uuid,_amount numeric,_kind text,_note text,_task_id uuid DEFAULT NULL,_actor_id uuid DEFAULT NULL) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _delta numeric(14,2):=round(_amount,2); _balance numeric(14,2);
BEGIN
 IF _user_id IS NULL THEN RAISE EXCEPTION 'user required'; END IF;
 IF _delta IS NULL OR _delta=0 THEN RAISE EXCEPTION 'amount must not be zero'; END IF;
 INSERT INTO public.user_wallets(user_id) VALUES(_user_id) ON CONFLICT(user_id) DO NOTHING;
 SELECT balance INTO _balance FROM public.user_wallets WHERE user_id=_user_id FOR UPDATE;
 _balance:=_balance+_delta;
 IF _balance<0 THEN RAISE EXCEPTION 'insufficient balance'; END IF;
 UPDATE public.user_wallets SET balance=_balance,updated_at=now() WHERE user_id=_user_id;
 INSERT INTO public.wallet_transactions(user_id,amount,balance_after,kind,note,task_id,actor_id) VALUES(_user_id,_delta,_balance,_kind,_note,_task_id,_actor_id);
 RETURN _balance;
END $$;
REVOKE ALL ON FUNCTION public.wallet_apply(uuid,numeric,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_apply(uuid,numeric,text,text,uuid,uuid) TO service_role;
