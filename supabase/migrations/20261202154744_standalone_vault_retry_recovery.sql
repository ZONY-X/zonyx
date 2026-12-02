-- Candidate recovery fix; apply only after production approval.
ALTER TABLE public.paypal_vault_requests ADD COLUMN IF NOT EXISTS client_attempt_id uuid;
CREATE TABLE IF NOT EXISTS public.standalone_vault_setup_attempt_history(id uuid primary key default gen_random_uuid(),standalone_payment_id uuid not null references public.standalone_paypal_links(id),setup_token text not null,setup_request_id uuid,request_id uuid,created_at timestamptz,retired_at timestamptz not null default now(),provider_status text not null,client_attempt_id uuid,unique(standalone_payment_id,setup_token));
ALTER TABLE public.standalone_vault_setup_attempt_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.standalone_vault_setup_attempt_history FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.standalone_vault_setup_attempt_history TO service_role;
CREATE OR REPLACE FUNCTION public.claim_standalone_vault_retry(_id uuid,_previous_token text,_provider_status text,_attempt_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p public.standalone_paypal_links%ROWTYPE;r public.paypal_vault_requests%ROWTYPE;
BEGIN
 SELECT * INTO STRICT p FROM public.standalone_paypal_links WHERE id=_id FOR UPDATE;
 SELECT * INTO STRICT r FROM public.paypal_vault_requests WHERE standalone_payment_id=_id FOR UPDATE;
 IF p.environment NOT IN ('sandbox','live') OR p.state<>'ready' OR p.order_id IS NOT NULL OR p.capture_id IS NOT NULL OR NOT p.enabled OR p.review_only OR _attempt_id IS NULL THEN RAISE EXCEPTION 'Unpaid payment required for setup retry.'; END IF;
 IF r.payment_source_id IS NOT NULL OR r.setup_token IS DISTINCT FROM _previous_token OR r.client_attempt_id=_attempt_id THEN RETURN to_jsonb(r); END IF;
 IF r.setup_token LIKE 'standalone_%' AND r.client_attempt_id IS NULL THEN UPDATE public.paypal_vault_requests SET client_attempt_id=_attempt_id WHERE standalone_payment_id=_id RETURNING * INTO r; RETURN to_jsonb(r); END IF;
 IF _provider_status NOT IN('CREATED','PAYER_ACTION_REQUIRED','APPROVAL_PENDING','EXPIRED','VOIDED','APPROVED_AUTHENTICATION_FAILED') THEN RAISE EXCEPTION 'Canonical resumable or terminal-unpaid setup state required.'; END IF;
 INSERT INTO public.standalone_vault_setup_attempt_history(standalone_payment_id,setup_token,setup_request_id,request_id,created_at,provider_status,client_attempt_id) VALUES(_id,r.setup_token,r.setup_request_id,r.request_id,r.created_at,_provider_status,r.client_attempt_id) ON CONFLICT DO NOTHING;
 UPDATE public.paypal_vault_requests SET setup_token='standalone_'||gen_random_uuid(),setup_request_id=gen_random_uuid(),request_id=gen_random_uuid(),created_at=now(),client_attempt_id=_attempt_id WHERE standalone_payment_id=_id RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;
REVOKE ALL ON FUNCTION public.claim_standalone_vault_retry(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_standalone_vault_retry(uuid,text,text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.attach_standalone_vault_retry(_id uuid,_setup_request_id uuid,_setup_token text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.paypal_vault_requests%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM public.paypal_vault_requests WHERE standalone_payment_id=_id FOR UPDATE;
 IF r.setup_request_id IS DISTINCT FROM _setup_request_id OR r.payment_source_id IS NOT NULL THEN RAISE EXCEPTION 'Setup attempt changed; reload current checkout state.'; END IF;
 IF r.setup_token=_setup_token THEN RETURN to_jsonb(r); END IF;
 IF r.setup_token NOT LIKE 'standalone_%' OR _setup_token IS NULL OR length(_setup_token)<5 THEN RAISE EXCEPTION 'Setup identity mismatch.'; END IF;
 UPDATE public.paypal_vault_requests SET setup_token=_setup_token WHERE standalone_payment_id=_id RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;
REVOKE ALL ON FUNCTION public.attach_standalone_vault_retry(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.attach_standalone_vault_retry(uuid,uuid,text) TO service_role;
