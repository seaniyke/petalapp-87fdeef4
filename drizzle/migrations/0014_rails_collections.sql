CREATE TABLE public.rails_collections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), partner_id uuid NOT NULL REFERENCES public.rails_partners(id), customer_id uuid NOT NULL REFERENCES public.rails_customers(id), external_reference text NOT NULL, idempotency_key text NOT NULL, request_hash text NOT NULL, amount numeric(20,2) NOT NULL CHECK (amount>0), validity_minutes integer NOT NULL, status text NOT NULL DEFAULT 'provisioning' CHECK(status IN ('provisioning','pending','succeeded','unknown','failed')), provider_account_id text UNIQUE, account_number text, account_name text, expires_at timestamptz, settlement_account text NOT NULL, paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(partner_id,idempotency_key), UNIQUE(partner_id,external_reference)
);
CREATE INDEX rails_collections_customer_idx ON public.rails_collections(customer_id);
CREATE INDEX rails_collections_partner_idx ON public.rails_collections(partner_id,created_at);
CREATE TABLE public.rails_collection_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), collection_id uuid NOT NULL REFERENCES public.rails_collections(id), session_id text NOT NULL UNIQUE, amount numeric(20,2) NOT NULL, status text NOT NULL CHECK(status IN ('succeeded','review')), reason text, transaction_id uuid REFERENCES public.rails_transactions(id), paid_at timestamptz NOT NULL, delivered_at timestamptz, delivery_attempts integer NOT NULL DEFAULT 0, next_delivery_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_collection_receipts_collection_idx ON public.rails_collection_receipts(collection_id);
CREATE INDEX rails_collection_receipts_transaction_idx ON public.rails_collection_receipts(transaction_id);
CREATE INDEX rails_collection_receipts_delivery_idx ON public.rails_collection_receipts(next_delivery_at) WHERE delivered_at IS NULL;
GRANT ALL ON public.rails_collections,public.rails_collection_receipts TO service_role;
ALTER TABLE public.rails_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rails_collection_receipts ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.confirm_rails_collection(p_collection uuid,p_session text,p_amount numeric,p_paid_at timestamptz)
RETURNS public.rails_collection_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.rails_collections; r public.rails_collection_receipts; tx uuid; why text;
BEGIN
 SELECT * INTO c FROM public.rails_collections WHERE id=p_collection FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'collection_not_found'; END IF;
 SELECT * INTO r FROM public.rails_collection_receipts WHERE session_id=p_session;
 IF FOUND THEN
   IF r.collection_id <> p_collection THEN RAISE EXCEPTION 'session_conflict'; END IF;
   RETURN r;
 END IF;
 why := CASE WHEN c.status='succeeded' THEN 'additional_payment' WHEN p_amount<>c.amount THEN 'amount_mismatch' ELSE NULL END;
 IF why IS NULL THEN
 INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,provider_ref,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
 VALUES(c.partner_id,c.customer_id,'virtual_account','safehaven',p_session,'collection:'||c.id,'ngn',p_amount,0,0,0,'successful',jsonb_build_object('collection_id',c.id,'external_reference',c.external_reference,'source','verified_collection')) RETURNING id INTO tx;
 UPDATE public.rails_collections SET status='succeeded',paid_at=p_paid_at WHERE id=c.id;
 END IF;
 INSERT INTO public.rails_collection_receipts(collection_id,session_id,amount,status,reason,transaction_id,paid_at)
 VALUES(c.id,p_session,p_amount,CASE WHEN why IS NULL THEN 'succeeded' ELSE 'review' END,why,tx,p_paid_at) RETURNING * INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.confirm_rails_collection(uuid,text,numeric,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_rails_collection(uuid,text,numeric,timestamptz) TO service_role;