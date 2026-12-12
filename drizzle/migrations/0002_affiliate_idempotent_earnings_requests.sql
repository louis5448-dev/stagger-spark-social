CREATE TABLE public.affiliate_requests(id uuid PRIMARY KEY,user_id uuid NOT NULL,amount numeric(14,2) NOT NULL,upi_id text,result_id uuid,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.affiliate_requests TO authenticated; GRANT ALL ON public.affiliate_requests TO service_role;
ALTER TABLE public.affiliate_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY affiliate_requests_read ON public.affiliate_requests FOR SELECT TO authenticated USING(user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')));
CREATE INDEX affiliate_requests_owner ON public.affiliate_requests(user_id,created_at DESC);
REVOKE EXECUTE ON FUNCTION public.affiliate_move(numeric,text) FROM authenticated;
CREATE FUNCTION public.affiliate_move_request(_request uuid,_amount numeric,_upi text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE _uid uuid:=auth.uid(); _r public.affiliate_requests%ROWTYPE; _result uuid; BEGIN
 IF _uid IS NULL OR _request IS NULL THEN RAISE EXCEPTION 'Sign in and request ID required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(_request::text));
 SELECT * INTO _r FROM public.affiliate_requests WHERE id=_request;
 IF FOUND THEN
 IF _r.user_id<>_uid OR _r.amount IS DISTINCT FROM _amount OR _r.upi_id IS DISTINCT FROM _upi THEN RAISE EXCEPTION 'Request does not match'; END IF;
 RETURN _r.result_id; END IF;
 _result:=public.affiliate_move(_amount,_upi);
 INSERT INTO public.affiliate_requests(id,user_id,amount,upi_id,result_id) VALUES(_request,_uid,_amount,_upi,_result);
 RETURN _result; END $$;
REVOKE ALL ON FUNCTION public.affiliate_move_request(uuid,numeric,text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.affiliate_move_request(uuid,numeric,text) TO authenticated;