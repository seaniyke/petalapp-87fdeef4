ALTER TABLE public.rails_partner_keys
  ADD COLUMN scope text NOT NULL DEFAULT 'full' CHECK (scope IN ('read', 'full')),
  ADD COLUMN allowed_ips text[] NOT NULL DEFAULT '{}',
  ADD COLUMN rate_per_minute integer CHECK (rate_per_minute IS NULL OR rate_per_minute BETWEEN 1 AND 6000),
  ADD COLUMN daily_limit_ngn numeric(18,2) CHECK (daily_limit_ngn IS NULL OR daily_limit_ngn > 0);
-- Existing keys keep what they could do; a key made from now on reads only unless its maker says otherwise.
ALTER TABLE public.rails_partner_keys ALTER COLUMN scope SET DEFAULT 'read';
COMMENT ON COLUMN public.rails_partner_keys.scope IS 'read: GET requests only, never card details. full: everything the business may do.';
COMMENT ON COLUMN public.rails_partner_keys.allowed_ips IS 'Addresses that may use this key (IPv4, IPv4 range or IPv6). Empty: any address.';
COMMENT ON COLUMN public.rails_partner_keys.rate_per_minute IS 'Most requests this key may make in one minute. Null: no limit.';
COMMENT ON COLUMN public.rails_partner_keys.daily_limit_ngn IS 'Most naira this key may send in one Lagos day. Null: no limit.';

ALTER TABLE public.rails_partners ADD COLUMN developer_access boolean;
COMMENT ON COLUMN public.rails_partners.developer_access IS 'Whether this business may make keys. Null: on only for a business adding Quarter to its own product.';
UPDATE public.rails_partners p SET developer_access = true
  WHERE EXISTS (SELECT 1 FROM public.rails_partner_keys k WHERE k.partner_id = p.id AND k.revoked_at IS NULL);

CREATE TABLE public.rails_key_minutes (
  key_id uuid NOT NULL REFERENCES public.rails_partner_keys(id) ON DELETE CASCADE,
  minute timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key_id, minute)
);
ALTER TABLE public.rails_key_minutes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_key_minutes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rails_key_minutes TO service_role;

CREATE TABLE public.rails_key_spends (
  key_id uuid NOT NULL REFERENCES public.rails_partner_keys(id) ON DELETE CASCADE,
  ref text NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key_id, ref)
);
CREATE INDEX rails_key_spends_day ON public.rails_key_spends (key_id, created_at);
ALTER TABLE public.rails_key_spends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_key_spends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rails_key_spends TO service_role;

-- Counts one request for a key in the current minute and says whether it is still within its limit.
CREATE OR REPLACE FUNCTION public.rails_key_hit(p_key uuid, p_limit integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer; m timestamptz := date_trunc('minute', now());
BEGIN
  INSERT INTO public.rails_key_minutes(key_id, minute, hits) VALUES (p_key, m, 1)
  ON CONFLICT (key_id, minute) DO UPDATE SET hits = public.rails_key_minutes.hits + 1
  RETURNING hits INTO n;
  IF n = 1 THEN DELETE FROM public.rails_key_minutes WHERE key_id = p_key AND minute < m - interval '10 minutes'; END IF;
  RETURN n <= p_limit;
END $$;

-- Sets an amount aside against a key's daily limit, once per request reference, under the key's own lock.
CREATE OR REPLACE FUNCTION public.rails_key_reserve_spend(p_key uuid, p_ref text, p_amount numeric, p_cap numeric, p_since timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE used numeric;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 OR p_cap IS NULL OR p_ref IS NULL OR length(p_ref) = 0 THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_key::text, 7533));
  IF EXISTS (SELECT 1 FROM public.rails_key_spends WHERE key_id = p_key AND ref = p_ref) THEN RETURN jsonb_build_object('result', 'replayed'); END IF;
  SELECT COALESCE(SUM(amount), 0) INTO used FROM public.rails_key_spends WHERE key_id = p_key AND created_at >= p_since;
  IF used + p_amount > p_cap THEN RETURN jsonb_build_object('result', 'over', 'used', used); END IF;
  INSERT INTO public.rails_key_spends(key_id, ref, amount) VALUES (p_key, p_ref, round(p_amount, 2));
  RETURN jsonb_build_object('result', 'reserved', 'used', used + p_amount);
END $$;

REVOKE ALL ON FUNCTION public.rails_key_hit(uuid, integer), public.rails_key_reserve_spend(uuid, text, numeric, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_key_hit(uuid, integer), public.rails_key_reserve_spend(uuid, text, numeric, numeric, timestamptz) TO service_role;