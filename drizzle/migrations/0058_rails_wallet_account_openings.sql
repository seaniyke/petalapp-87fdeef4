CREATE TABLE public.rails_bank_openings(customer_id uuid PRIMARY KEY REFERENCES public.rails_customers(id),partner_id uuid NOT NULL REFERENCES public.rails_partners(id),status text NOT NULL DEFAULT 'provisioning' CHECK(status IN ('provisioning','unknown','failed','successful')),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX rails_bank_openings_partner ON public.rails_bank_openings(partner_id);
GRANT ALL ON public.rails_bank_openings TO service_role;
ALTER TABLE public.rails_bank_openings ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.rails_wallet_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),partner_id uuid NOT NULL REFERENCES public.rails_partners(id),transaction_id uuid NOT NULL REFERENCES public.rails_transactions(id),status text NOT NULL,payload jsonb NOT NULL,attempts integer NOT NULL DEFAULT 0,next_attempt_at timestamptz NOT NULL DEFAULT now(),delivered_at timestamptz, UNIQUE(transaction_id,status));
CREATE INDEX rails_wallet_events_partner ON public.rails_wallet_events(partner_id);
CREATE INDEX rails_wallet_events_due ON public.rails_wallet_events(next_attempt_at) WHERE delivered_at IS NULL;
GRANT ALL ON public.rails_wallet_events TO service_role;
ALTER TABLE public.rails_wallet_events ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.rails_wallet_enqueue_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.kind IN ('wallet_transfer','wallet_receipt') AND NEW.status IN ('successful','failed') AND NEW.status IS DISTINCT FROM OLD.status THEN
 INSERT INTO public.rails_wallet_events(partner_id,transaction_id,status,payload) VALUES(NEW.partner_id,NEW.id,NEW.status,jsonb_build_object('type','transaction.'||NEW.status,'data',jsonb_build_object('id',NEW.id,'customer_id',NEW.customer_id,'idempotency_key',NEW.idempotency_key,'kind',NEW.kind,'amount',NEW.amount::text,'currency',NEW.currency,'fee',NEW.fee::text,'status',NEW.status,'created_at',NEW.created_at,'updated_at',NEW.updated_at,'transfer_id',COALESCE(NEW.details->>'transfer_id',NEW.id::text)))) ON CONFLICT(transaction_id,status) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rails_wallet_enqueue AFTER UPDATE ON public.rails_transactions FOR EACH ROW EXECUTE FUNCTION public.rails_wallet_enqueue_event();
REVOKE ALL ON FUNCTION public.rails_wallet_enqueue_event() FROM PUBLIC,anon,authenticated;