CREATE TABLE public.affiliate_accounts(user_id uuid PRIMARY KEY, code text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(12),'hex'), available numeric(14,2) NOT NULL DEFAULT 0 CHECK(available>=0), created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.affiliate_accounts TO authenticated; GRANT ALL ON public.affiliate_accounts TO service_role;
ALTER TABLE public.affiliate_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY affiliate_accounts_read ON public.affiliate_accounts FOR SELECT TO authenticated USING(user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE TABLE public.affiliate_referrals(user_id uuid PRIMARY KEY, referrer_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id), approved_count integer NOT NULL DEFAULT 0, deposit_total numeric(14,2) NOT NULL DEFAULT 0, commission_total numeric(14,2) NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), CHECK(user_id<>referrer_id));
GRANT SELECT ON public.affiliate_referrals TO authenticated; GRANT ALL ON public.affiliate_referrals TO service_role;
ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;
CREATE POLICY affiliate_referrals_read ON public.affiliate_referrals FOR SELECT TO authenticated USING(referrer_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE INDEX affiliate_referrals_owner ON public.affiliate_referrals(referrer_id,created_at DESC);
CREATE TABLE public.affiliate_commissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), referrer_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id), user_id uuid NOT NULL, deposit_id uuid NOT NULL UNIQUE REFERENCES public.payment_deposits(id), deposit_amount numeric(14,2) NOT NULL, deposit_number integer NOT NULL CHECK(deposit_number BETWEEN 1 AND 5), amount numeric(14,2) NOT NULL CHECK(amount>=0), created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.affiliate_commissions TO authenticated; GRANT ALL ON public.affiliate_commissions TO service_role;
ALTER TABLE public.affiliate_commissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY affiliate_commissions_read ON public.affiliate_commissions FOR SELECT TO authenticated USING(referrer_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE INDEX affiliate_commissions_owner ON public.affiliate_commissions(referrer_id,created_at DESC);
CREATE TABLE public.affiliate_withdrawals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id), amount numeric(14,2) NOT NULL CHECK(amount>=200), upi_id text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','paid','rejected')), payout_reference text, reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.affiliate_withdrawals TO authenticated; GRANT ALL ON public.affiliate_withdrawals TO service_role;
ALTER TABLE public.affiliate_withdrawals ENABLE ROW LEVEL SECURITY;
CREATE POLICY affiliate_withdrawals_read ON public.affiliate_withdrawals FOR SELECT TO authenticated USING(user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE INDEX affiliate_withdrawals_owner ON public.affiliate_withdrawals(user_id,created_at DESC);
CREATE INDEX affiliate_withdrawals_created ON public.affiliate_withdrawals(created_at DESC);
CREATE TABLE public.affiliate_transfers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.affiliate_accounts(user_id), amount numeric(14,2) NOT NULL CHECK(amount>0), created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.affiliate_transfers TO authenticated; GRANT ALL ON public.affiliate_transfers TO service_role;
ALTER TABLE public.affiliate_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY affiliate_transfers_read ON public.affiliate_transfers FOR SELECT TO authenticated USING(user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE INDEX affiliate_transfers_owner ON public.affiliate_transfers(user_id,created_at DESC);
INSERT INTO public.affiliate_accounts(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;
CREATE FUNCTION public.affiliate_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 INSERT INTO public.affiliate_accounts(user_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 INSERT INTO public.affiliate_referrals(user_id,referrer_id) SELECT NEW.id,user_id FROM public.affiliate_accounts WHERE code=NEW.raw_user_meta_data->>'referral_code' AND user_id<>NEW.id ON CONFLICT DO NOTHING;
 RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.affiliate_new_user() FROM public,anon,authenticated;
CREATE TRIGGER on_auth_affiliate_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.affiliate_new_user();
CREATE FUNCTION public.affiliate_claim(_code text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE _uid uuid:=auth.uid(); _created timestamptz; BEGIN
 IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT created_at INTO _created FROM auth.users WHERE id=_uid;
 IF _created IS NULL OR _created<now()-interval '10 minutes' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(_uid::text));
 IF EXISTS(SELECT 1 FROM public.payment_deposits WHERE user_id=_uid) THEN RETURN false; END IF;
 INSERT INTO public.affiliate_referrals(user_id,referrer_id) SELECT _uid,user_id FROM public.affiliate_accounts WHERE code=_code AND user_id<>_uid ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM public.affiliate_referrals r JOIN public.affiliate_accounts a ON a.user_id=r.referrer_id WHERE r.user_id=_uid AND a.code=_code); END $$;
REVOKE ALL ON FUNCTION public.affiliate_claim(text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.affiliate_claim(text) TO authenticated;
CREATE FUNCTION public.affiliate_deposit_reward() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE _r public.affiliate_referrals%ROWTYPE; _reward numeric(14,2); BEGIN
 IF NEW.status<>'approved' OR OLD.status='approved' THEN RETURN NEW; END IF;
 SELECT * INTO _r FROM public.affiliate_referrals WHERE user_id=NEW.user_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 _reward:=CASE WHEN _r.approved_count<5 THEN round(NEW.amount*0.05,2) ELSE 0 END;
 UPDATE public.affiliate_referrals SET approved_count=approved_count+1,deposit_total=deposit_total+NEW.amount,commission_total=commission_total+_reward WHERE user_id=NEW.user_id;
 IF _r.approved_count<5 THEN
 INSERT INTO public.affiliate_commissions(referrer_id,user_id,deposit_id,deposit_amount,deposit_number,amount) VALUES(_r.referrer_id,NEW.user_id,NEW.id,NEW.amount,_r.approved_count+1,_reward);
 UPDATE public.affiliate_accounts SET available=available+_reward WHERE user_id=_r.referrer_id;
 END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.affiliate_deposit_reward() FROM public,anon,authenticated;
CREATE TRIGGER affiliate_reward_on_approval AFTER UPDATE OF status ON public.payment_deposits FOR EACH ROW EXECUTE FUNCTION public.affiliate_deposit_reward();
CREATE FUNCTION public.affiliate_move(_amount numeric,_upi text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE _uid uuid:=auth.uid(); _balance numeric; _id uuid; BEGIN
 IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2) THEN RAISE EXCEPTION 'Invalid amount'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_wallets WHERE user_id=_uid AND is_suspended) THEN RAISE EXCEPTION 'Account suspended'; END IF;
 IF _upi IS NOT NULL AND (_amount<200 OR length(_upi)>100 OR _upi!~'^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$') THEN RAISE EXCEPTION 'Minimum withdrawal is INR 200; enter a valid UPI ID'; END IF;
 SELECT available INTO _balance FROM public.affiliate_accounts WHERE user_id=_uid FOR UPDATE;
 IF NOT FOUND OR _balance<_amount THEN RAISE EXCEPTION 'Insufficient affiliate earnings'; END IF;
 UPDATE public.affiliate_accounts SET available=available-_amount WHERE user_id=_uid;
 IF _upi IS NULL THEN
 INSERT INTO public.affiliate_transfers(user_id,amount) VALUES(_uid,_amount) RETURNING id INTO _id;
 PERFORM public.wallet_apply(_uid,_amount,'affiliate','Affiliate earnings transferred to wallet',NULL,NULL);
 ELSE INSERT INTO public.affiliate_withdrawals(user_id,amount,upi_id) VALUES(_uid,_amount,_upi) RETURNING id INTO _id;
 END IF; RETURN _id; END $$;
REVOKE ALL ON FUNCTION public.affiliate_move(numeric,text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.affiliate_move(numeric,text) TO authenticated;
CREATE FUNCTION public.affiliate_review(_id uuid,_paid boolean,_reference text DEFAULT NULL) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE _uid uuid:=auth.uid(); _w public.affiliate_withdrawals%ROWTYPE; BEGIN
 IF _uid IS NULL OR NOT public.has_role(_uid,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT * INTO _w FROM public.affiliate_withdrawals WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
 IF _w.status<>'pending' THEN RETURN _w.status; END IF;
 IF _paid AND (NULLIF(btrim(_reference),'') IS NULL OR length(_reference)>150) THEN RAISE EXCEPTION 'Payout reference required'; END IF;
 IF NOT _paid THEN UPDATE public.affiliate_accounts SET available=available+_w.amount WHERE user_id=_w.user_id; END IF;
 UPDATE public.affiliate_withdrawals SET status=CASE WHEN _paid THEN 'paid' ELSE 'rejected' END,payout_reference=CASE WHEN _paid THEN btrim(_reference) ELSE NULL END,reviewed_by=_uid,reviewed_at=now() WHERE id=_id;
 INSERT INTO public.activity_log(user_id,kind,message) VALUES(_uid,'affiliate',CASE WHEN _paid THEN 'Withdrawal marked paid: ' ELSE 'Withdrawal rejected: ' END||_id::text);
 RETURN CASE WHEN _paid THEN 'paid' ELSE 'rejected' END; END $$;
REVOKE ALL ON FUNCTION public.affiliate_review(uuid,boolean,text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.affiliate_review(uuid,boolean,text) TO authenticated;
CREATE FUNCTION public.affiliate_dashboard(_page integer DEFAULT 0,_admin boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE _uid uuid:=auth.uid(); _account public.affiliate_accounts%ROWTYPE; _result jsonb; BEGIN
 IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _admin AND NOT public.has_role(_uid,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT * INTO _account FROM public.affiliate_accounts WHERE user_id=_uid;
 SELECT jsonb_build_object('code',_account.code,'available',_account.available,
 'joined',(SELECT count(*) FROM public.affiliate_referrals WHERE _admin OR referrer_id=_uid),
 'earned',(SELECT COALESCE(sum(amount),0) FROM public.affiliate_commissions WHERE _admin OR referrer_id=_uid),
 'pending',(SELECT COALESCE(sum(amount),0) FROM public.affiliate_withdrawals WHERE status='pending' AND (_admin OR user_id=_uid)),
 'transferred',(SELECT COALESCE(sum(amount),0) FROM public.affiliate_transfers WHERE _admin OR user_id=_uid),
 'paid',(SELECT COALESCE(sum(amount),0) FROM public.affiliate_withdrawals WHERE status='paid' AND (_admin OR user_id=_uid)),
 'accounts',CASE WHEN _admin THEN (SELECT count(*) FROM public.affiliate_accounts) ELSE 1 END,
 'referrals',COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT r.user_id,r.referrer_id,a.code,r.approved_count,r.deposit_total,r.commission_total,r.created_at,CASE WHEN _admin THEN u.email ELSE left(split_part(u.email,'@',1),2)||'***@'||split_part(u.email,'@',2) END AS email FROM public.affiliate_referrals r JOIN public.affiliate_accounts a ON a.user_id=r.referrer_id LEFT JOIN auth.users u ON u.id=r.user_id WHERE _admin OR r.referrer_id=_uid ORDER BY r.created_at DESC,r.user_id LIMIT 20 OFFSET GREATEST(_page,0)*20) s),'[]'::jsonb),
 'withdrawal_count',(SELECT count(*) FROM public.affiliate_withdrawals WHERE _admin OR user_id=_uid),
 'withdrawals',COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT id,user_id,amount,upi_id,status,payout_reference,created_at FROM public.affiliate_withdrawals WHERE _admin OR user_id=_uid ORDER BY created_at DESC,id LIMIT 20 OFFSET GREATEST(_page,0)*20) s),'[]'::jsonb)) INTO _result;
 RETURN _result; END $$;
REVOKE ALL ON FUNCTION public.affiliate_dashboard(integer,boolean) FROM public,anon; GRANT EXECUTE ON FUNCTION public.affiliate_dashboard(integer,boolean) TO authenticated;