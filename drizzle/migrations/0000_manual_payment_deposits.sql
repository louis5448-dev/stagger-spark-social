CREATE TABLE public.payment_deposits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount > 0 AND amount <= 1000000), utr text NOT NULL UNIQUE CHECK(utr ~ '^[0-9]{12}$'), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')), reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.payment_deposits TO authenticated;
GRANT ALL ON public.payment_deposits TO service_role;
ALTER TABLE public.payment_deposits ENABLE ROW LEVEL SECURITY;
CREATE POLICY deposits_read ON public.payment_deposits FOR SELECT TO authenticated USING(user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE INDEX deposits_user_time ON public.payment_deposits(user_id,created_at DESC);
CREATE INDEX deposits_status_time ON public.payment_deposits(status,created_at DESC);
CREATE FUNCTION public.submit_payment_deposit(_user_id uuid,_amount numeric,_utr text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _id uuid;
BEGIN
 IF EXISTS(SELECT 1 FROM public.user_wallets WHERE user_id=_user_id AND is_suspended) THEN RAISE EXCEPTION 'Account suspended'; END IF;
 IF _amount IS NULL OR _amount<>round(_amount,2) THEN RAISE EXCEPTION 'Invalid amount'; END IF;
 INSERT INTO public.payment_deposits(user_id,amount,utr) VALUES(_user_id,_amount,_utr) RETURNING id INTO _id;
 RETURN _id;
END; $$;
REVOKE ALL ON FUNCTION public.submit_payment_deposit(uuid,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payment_deposit(uuid,numeric,text) TO service_role;
CREATE FUNCTION public.review_payment_deposit(_id uuid,_actor_id uuid,_approve boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _row public.payment_deposits%ROWTYPE; _status text;
BEGIN
 IF NOT public.has_role(_actor_id,'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT * INTO _row FROM public.payment_deposits WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment request not found'; END IF;
 IF _row.status<>'pending' THEN RETURN _row.status; END IF;
 _status:=CASE WHEN _approve THEN 'approved' ELSE 'rejected' END;
 IF _approve THEN PERFORM public.wallet_apply(_row.user_id,_row.amount,'deposit','UPI deposit '||_row.utr,NULL,_actor_id); END IF;
 UPDATE public.payment_deposits SET status=_status,reviewed_by=_actor_id,reviewed_at=now() WHERE id=_id;
 RETURN _status;
END; $$;
REVOKE ALL ON FUNCTION public.review_payment_deposit(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_payment_deposit(uuid,uuid,boolean) TO service_role;