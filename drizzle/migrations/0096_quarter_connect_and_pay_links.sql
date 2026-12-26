ALTER TABLE public.rails_partners
  ADD COLUMN IF NOT EXISTS connect_hold_hours integer,
  ADD COLUMN IF NOT EXISTS connect_manual_release boolean NOT NULL DEFAULT false;
ALTER TABLE public.rails_partners ADD CONSTRAINT rails_partners_connect_hold CHECK (connect_hold_hours IS NULL OR (connect_hold_hours >= 0 AND connect_hold_hours <= 2160));

CREATE TABLE public.rails_connect_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  is_business boolean NOT NULL DEFAULT false,
  customer_id uuid REFERENCES public.rails_customers(id),
  name text NOT NULL,
  email text,
  reference text,
  bank_code text,
  account_number text,
  account_name text,
  auto_payout boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rails_connect_accounts_business ON public.rails_connect_accounts(partner_id) WHERE is_business;
CREATE UNIQUE INDEX rails_connect_accounts_reference ON public.rails_connect_accounts(partner_id, reference) WHERE reference IS NOT NULL;
CREATE INDEX rails_connect_accounts_partner ON public.rails_connect_accounts(partner_id, created_at DESC);

CREATE TABLE public.rails_pay_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  note text,
  amount numeric CHECK (amount IS NULL OR amount > 0),
  min_amount numeric,
  max_amount numeric,
  reference text,
  reusable boolean NOT NULL DEFAULT true,
  max_payments integer CHECK (max_payments IS NULL OR max_payments > 0),
  splits jsonb NOT NULL DEFAULT '[]'::jsonb,
  hold_hours integer CHECK (hold_hours IS NULL OR (hold_hours >= 0 AND hold_hours <= 2160)),
  manual_release boolean,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','closed')),
  expires_at timestamptz,
  redirect_url text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_count integer NOT NULL DEFAULT 0,
  paid_total numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rails_pay_links_reference ON public.rails_pay_links(partner_id, reference) WHERE reference IS NOT NULL;
CREATE INDEX rails_pay_links_partner ON public.rails_pay_links(partner_id, created_at DESC);

CREATE TABLE public.rails_connect_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  link_id uuid REFERENCES public.rails_pay_links(id),
  idempotency_key text NOT NULL,
  reference text,
  amount numeric NOT NULL CHECK (amount > 0),
  fee numeric NOT NULL DEFAULT 0 CHECK (fee >= 0),
  shares jsonb NOT NULL,
  hold_hours integer NOT NULL DEFAULT 24,
  manual_release boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning','awaiting','unknown','failed','held','released','disputed','refunded')),
  provider_account_id text UNIQUE,
  account_number text,
  account_name text,
  expires_at timestamptz,
  session_id text UNIQUE,
  paid_at timestamptz,
  release_at timestamptz,
  released_at timestamptz,
  refunded numeric NOT NULL DEFAULT 0,
  payer jsonb,
  payer_note jsonb NOT NULL DEFAULT '{}'::jsonb,
  dispute jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  transaction_id uuid REFERENCES public.rails_transactions(id),
  checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key),
  CHECK (fee < amount)
);
CREATE INDEX rails_connect_payments_partner ON public.rails_connect_payments(partner_id, created_at DESC);
CREATE INDEX rails_connect_payments_link ON public.rails_connect_payments(link_id);
CREATE INDEX rails_connect_payments_open ON public.rails_connect_payments(status, checked_at) WHERE status IN ('provisioning','awaiting','unknown','held');

CREATE TABLE public.rails_connect_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.rails_connect_payments(id),
  session_id text NOT NULL UNIQUE,
  amount numeric NOT NULL,
  reason text NOT NULL,
  paid_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rails_connect_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  account_id uuid NOT NULL REFERENCES public.rails_connect_accounts(id),
  batch_id uuid,
  idempotency_key text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  fee numeric NOT NULL DEFAULT 0 CHECK (fee >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
  send text NOT NULL DEFAULT 'queued' CHECK (send IN ('queued','claimed','answered')),
  bank_code text NOT NULL,
  account_number text NOT NULL,
  account_name text,
  note text,
  transaction_id uuid REFERENCES public.rails_transactions(id),
  checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
CREATE INDEX rails_connect_payouts_partner ON public.rails_connect_payouts(partner_id, created_at DESC);
CREATE INDEX rails_connect_payouts_open ON public.rails_connect_payouts(checked_at) WHERE status = 'pending';

CREATE TABLE public.rails_connect_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  payment_id uuid NOT NULL REFERENCES public.rails_connect_payments(id),
  idempotency_key text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  reason text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
  send text NOT NULL DEFAULT 'queued' CHECK (send IN ('queued','claimed','answered')),
  bank_code text NOT NULL,
  account_number text NOT NULL,
  account_name text,
  transaction_id uuid REFERENCES public.rails_transactions(id),
  checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
CREATE INDEX rails_connect_refunds_payment ON public.rails_connect_refunds(payment_id);
CREATE INDEX rails_connect_refunds_open ON public.rails_connect_refunds(checked_at) WHERE status = 'pending';

-- Every share, payout, refund and reversal, signed. `available_at` null means held until released.
CREATE TABLE public.rails_connect_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  account_id uuid NOT NULL REFERENCES public.rails_connect_accounts(id),
  payment_id uuid REFERENCES public.rails_connect_payments(id),
  payout_id uuid REFERENCES public.rails_connect_payouts(id),
  refund_id uuid REFERENCES public.rails_connect_refunds(id),
  kind text NOT NULL CHECK (kind IN ('share','refund','refund_reversal','payout','payout_reversal')),
  amount numeric NOT NULL,
  available_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_connect_entries_account ON public.rails_connect_entries(account_id);
CREATE INDEX rails_connect_entries_payment ON public.rails_connect_entries(payment_id);
CREATE UNIQUE INDEX rails_connect_entries_share ON public.rails_connect_entries(payment_id, account_id) WHERE kind = 'share';

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['rails_connect_accounts','rails_pay_links','rails_connect_payments','rails_connect_reviews','rails_connect_payouts','rails_connect_refunds','rails_connect_entries'] LOOP
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- What a business is told about a payment, built in one place.
CREATE OR REPLACE FUNCTION public.rails_connect_payment_event(p public.rails_connect_payments, p_type text) RETURNS jsonb
 LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT jsonb_build_object('type', p_type, 'data', jsonb_build_object(
    'id', p.id, 'link_id', p.link_id, 'reference', p.reference, 'amount', to_char(p.amount, 'FM999999999990.00'), 'fee', to_char(p.fee, 'FM999999999990.00'),
    'net', to_char(p.amount - p.fee, 'FM999999999990.00'), 'refunded', to_char(p.refunded, 'FM999999999990.00'), 'currency', 'ngn', 'status', p.status,
    'paid_at', p.paid_at, 'release_at', p.release_at, 'released_at', p.released_at, 'shares', p.shares, 'metadata', p.metadata))
$$;

CREATE OR REPLACE FUNCTION public.rails_connect_queue(p_partner uuid, p_tx uuid, p_key text, p_payload jsonb) RETURNS void
 LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.rails_wallet_events(partner_id, transaction_id, status, payload) VALUES (p_partner, p_tx, p_key, p_payload)
  ON CONFLICT (transaction_id, status) DO NOTHING
$$;

-- Held and available money per account.
CREATE OR REPLACE FUNCTION public.rails_connect_balances(p_partner uuid)
 RETURNS TABLE(account_id uuid, held numeric, available numeric, paid_out numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.account_id,
         coalesce(sum(e.amount) FILTER (WHERE e.available_at IS NULL OR e.available_at > now()), 0),
         coalesce(sum(e.amount) FILTER (WHERE e.available_at IS NOT NULL AND e.available_at <= now()), 0),
         coalesce(-sum(e.amount) FILTER (WHERE e.kind IN ('payout','payout_reversal')), 0)
  FROM public.rails_connect_entries e WHERE e.partner_id = p_partner GROUP BY e.account_id
$$;

-- A payment the bank's own record proves: booked once, split, and held.
CREATE OR REPLACE FUNCTION public.rails_connect_confirm(p_payment uuid, p_session text, p_amount numeric, p_paid_at timestamptz, p_payer jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.rails_connect_payments; other uuid; why text; tx uuid; s jsonb; total numeric := 0; free_at timestamptz;
BEGIN
  SELECT * INTO p FROM public.rails_connect_payments WHERE id = p_payment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment_not_found'; END IF;
  IF p.session_id = p_session THEN RETURN jsonb_build_object('outcome', 'already', 'payment', to_jsonb(p)); END IF;
  SELECT id INTO other FROM public.rails_connect_payments WHERE session_id = p_session;
  IF FOUND THEN RAISE EXCEPTION 'session_conflict'; END IF;
  IF EXISTS (SELECT 1 FROM public.rails_connect_reviews WHERE session_id = p_session) THEN RETURN jsonb_build_object('outcome', 'review', 'payment', to_jsonb(p)); END IF;
  why := CASE WHEN p.session_id IS NOT NULL THEN 'additional_payment' WHEN p_amount <> p.amount THEN 'amount_mismatch' ELSE NULL END;
  IF why IS NOT NULL THEN
    INSERT INTO public.rails_connect_reviews(payment_id, session_id, amount, reason, paid_at) VALUES (p.id, p_session, p_amount, why, p_paid_at);
    RETURN jsonb_build_object('outcome', 'review', 'payment', to_jsonb(p));
  END IF;
  FOR s IN SELECT * FROM jsonb_array_elements(p.shares) LOOP total := total + (s->>'amount')::numeric; END LOOP;
  IF total <> p.amount - p.fee THEN RAISE EXCEPTION 'shares_do_not_add_up'; END IF;
  free_at := CASE WHEN p.manual_release THEN NULL ELSE p_paid_at + make_interval(hours => p.hold_hours) END;
  INSERT INTO public.rails_transactions(partner_id, customer_id, kind, provider, provider_ref, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
  VALUES (p.partner_id, NULL, 'connect_payment', 'safehaven', p_session, 'connect-payment:' || p.id, 'ngn', p.amount, p.fee, 0, p.fee, 'successful',
    jsonb_build_object('payment_id', p.id, 'link_id', p.link_id, 'reference', p.reference, 'source', 'verified_collection', 'fee_collection', 'collected'))
  RETURNING id INTO tx;
  FOR s IN SELECT * FROM jsonb_array_elements(p.shares) LOOP
    IF (s->>'amount')::numeric > 0 THEN
      INSERT INTO public.rails_connect_entries(partner_id, account_id, payment_id, kind, amount, available_at)
      VALUES (p.partner_id, (s->>'account_id')::uuid, p.id, 'share', (s->>'amount')::numeric, free_at);
    END IF;
  END LOOP;
  UPDATE public.rails_connect_payments SET status = CASE WHEN free_at IS NOT NULL AND free_at <= now() THEN 'released' ELSE 'held' END,
    session_id = p_session, paid_at = p_paid_at, release_at = free_at, released_at = CASE WHEN free_at IS NOT NULL AND free_at <= now() THEN now() ELSE NULL END,
    payer = p_payer, transaction_id = tx, updated_at = now() WHERE id = p.id RETURNING * INTO p;
  IF p.link_id IS NOT NULL THEN
    UPDATE public.rails_pay_links SET paid_count = paid_count + 1, paid_total = paid_total + p.amount, updated_at = now() WHERE id = p.link_id;
  END IF;
  PERFORM public.rails_connect_queue(p.partner_id, tx, 'connect.payment.paid', public.rails_connect_payment_event(p, 'connect.payment.paid'));
  RETURN jsonb_build_object('outcome', 'paid', 'payment', to_jsonb(p));
END $$;

-- Releases one payment by hand, or every payment whose hold has run out (p_payment null).
CREATE OR REPLACE FUNCTION public.rails_connect_release(p_partner uuid, p_payment uuid) RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.rails_connect_payments; n integer := 0;
BEGIN
  FOR p IN SELECT * FROM public.rails_connect_payments
           WHERE status = 'held' AND ((p_payment IS NOT NULL AND id = p_payment AND partner_id = p_partner)
              OR (p_payment IS NULL AND NOT manual_release AND release_at <= now()))
           ORDER BY created_at LIMIT 200 FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.rails_connect_entries SET available_at = now() WHERE payment_id = p.id AND kind IN ('share','refund','refund_reversal') AND (available_at IS NULL OR available_at > now());
    UPDATE public.rails_connect_payments SET status = 'released', released_at = now(), release_at = coalesce(release_at, now()), updated_at = now() WHERE id = p.id RETURNING * INTO p;
    PERFORM public.rails_connect_queue(p.partner_id, p.transaction_id, 'connect.payment.released', public.rails_connect_payment_event(p, 'connect.payment.released'));
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- Opens or closes a dispute: while open, the payment's shares are held whatever was released.
CREATE OR REPLACE FUNCTION public.rails_connect_dispute(p_partner uuid, p_payment uuid, p_open boolean, p_note text) RETURNS public.rails_connect_payments
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.rails_connect_payments;
BEGIN
  SELECT * INTO p FROM public.rails_connect_payments WHERE id = p_payment AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment_not_found'; END IF;
  IF p_open THEN
    IF p.status NOT IN ('held','released') THEN RAISE EXCEPTION 'payment_not_disputable'; END IF;
    UPDATE public.rails_connect_entries SET available_at = NULL WHERE payment_id = p.id AND kind IN ('share','refund','refund_reversal');
    UPDATE public.rails_connect_payments SET status = 'disputed', dispute = jsonb_build_object('opened_at', now(), 'note', left(coalesce(p_note, ''), 500)), updated_at = now() WHERE id = p.id RETURNING * INTO p;
    PERFORM public.rails_connect_queue(p.partner_id, p.transaction_id, 'connect.payment.disputed', public.rails_connect_payment_event(p, 'connect.payment.disputed'));
  ELSE
    IF p.status <> 'disputed' THEN RAISE EXCEPTION 'payment_not_disputed'; END IF;
    UPDATE public.rails_connect_entries SET available_at = now() WHERE payment_id = p.id AND kind IN ('share','refund','refund_reversal');
    UPDATE public.rails_connect_payments SET status = 'released', released_at = now(), dispute = coalesce(dispute, '{}'::jsonb) || jsonb_build_object('closed_at', now(), 'outcome', left(coalesce(p_note, ''), 500)), updated_at = now() WHERE id = p.id RETURNING * INTO p;
    PERFORM public.rails_connect_queue(p.partner_id, p.transaction_id, 'connect.payment.dispute_closed', public.rails_connect_payment_event(p, 'connect.payment.dispute_closed'));
  END IF;
  RETURN p;
END $$;

-- A payout is written down, and the money set aside, before the bank is asked. p_amount null pays out everything available.
CREATE OR REPLACE FUNCTION public.rails_connect_reserve_payout(p_partner uuid, p_account uuid, p_amount numeric, p_fee numeric, p_key text, p_batch uuid,
  p_bank_code text, p_account_number text, p_account_name text, p_note text) RETURNS public.rails_connect_payouts
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.rails_connect_payouts; have numeric; amt numeric; tx uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_account::text, 7311));
  SELECT * INTO o FROM public.rails_connect_payouts WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN RETURN o; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rails_connect_accounts WHERE id = p_account AND partner_id = p_partner AND status = 'active') THEN RAISE EXCEPTION 'account_not_found'; END IF;
  SELECT coalesce(sum(amount), 0) INTO have FROM public.rails_connect_entries WHERE account_id = p_account AND available_at IS NOT NULL AND available_at <= now();
  amt := coalesce(p_amount, have - p_fee);
  IF amt IS NULL OR amt <= 0 OR amt + p_fee > have THEN RAISE EXCEPTION 'insufficient_balance'; END IF;
  INSERT INTO public.rails_transactions(partner_id, customer_id, kind, provider, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
  VALUES (p_partner, NULL, 'connect_payout', 'safehaven', 'connect-payout:' || p_key, 'ngn', amt, p_fee, 0, p_fee, 'pending', jsonb_build_object('account_id', p_account, 'fee_collection', 'collected'))
  RETURNING id INTO tx;
  INSERT INTO public.rails_connect_payouts(partner_id, account_id, batch_id, idempotency_key, amount, fee, bank_code, account_number, account_name, note, transaction_id)
  VALUES (p_partner, p_account, p_batch, p_key, amt, p_fee, p_bank_code, p_account_number, p_account_name, left(p_note, 200), tx) RETURNING * INTO o;
  INSERT INTO public.rails_connect_entries(partner_id, account_id, payout_id, kind, amount, available_at) VALUES (p_partner, p_account, o.id, 'payout', -(amt + p_fee), now());
  RETURN o;
END $$;

-- The bank's answer on a payout, written once. A refused payout gives the money back to the balance.
CREATE OR REPLACE FUNCTION public.rails_connect_close_payout(p_payout uuid, p_status text, p_ref text) RETURNS public.rails_connect_payouts
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.rails_connect_payouts;
BEGIN
  IF p_status NOT IN ('successful','failed') THEN RAISE EXCEPTION 'bad_status'; END IF;
  UPDATE public.rails_connect_payouts SET status = p_status, send = 'answered', updated_at = now() WHERE id = p_payout AND status = 'pending' RETURNING * INTO o;
  IF NOT FOUND THEN SELECT * INTO o FROM public.rails_connect_payouts WHERE id = p_payout; RETURN o; END IF;
  IF p_status = 'failed' THEN
    INSERT INTO public.rails_connect_entries(partner_id, account_id, payout_id, kind, amount, available_at) VALUES (o.partner_id, o.account_id, o.id, 'payout_reversal', o.amount + o.fee, now());
    UPDATE public.rails_transactions SET status = 'failed', fee = 0, platform_share = 0, provider_ref = coalesce(p_ref, provider_ref), updated_at = now() WHERE id = o.transaction_id;
  ELSE
    UPDATE public.rails_transactions SET status = 'successful', provider_ref = coalesce(p_ref, provider_ref), updated_at = now() WHERE id = o.transaction_id;
  END IF;
  PERFORM public.rails_connect_queue(o.partner_id, o.transaction_id, 'connect.payout.' || p_status, jsonb_build_object('type', 'connect.payout.' || p_status, 'data', jsonb_build_object(
    'id', o.id, 'account_id', o.account_id, 'batch_id', o.batch_id, 'idempotency_key', o.idempotency_key, 'amount', to_char(o.amount, 'FM999999999990.00'),
    'fee', to_char(o.fee, 'FM999999999990.00'), 'currency', 'ngn', 'status', p_status)));
  RETURN o;
END $$;

-- A refund is written down, and taken from each share, before the bank is asked. Sellers give back in
-- proportion to what they got; the business gives back the rest, Quarter's fee included.
CREATE OR REPLACE FUNCTION public.rails_connect_reserve_refund(p_partner uuid, p_payment uuid, p_amount numeric, p_key text, p_reason text,
  p_bank_code text, p_account_number text, p_account_name text) RETURNS public.rails_connect_refunds
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.rails_connect_payments; r public.rails_connect_refunds; biz uuid; e record; back numeric; taken numeric := 0; tx uuid; amt numeric;
BEGIN
  SELECT * INTO p FROM public.rails_connect_payments WHERE id = p_payment AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment_not_found'; END IF;
  SELECT * INTO r FROM public.rails_connect_refunds WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN RETURN r; END IF;
  IF p.status NOT IN ('held','released','disputed') THEN RAISE EXCEPTION 'payment_not_refundable'; END IF;
  amt := coalesce(p_amount, p.amount - p.refunded);
  IF amt <= 0 OR p.refunded + amt > p.amount THEN RAISE EXCEPTION 'refund_too_large'; END IF;
  SELECT id INTO biz FROM public.rails_connect_accounts WHERE partner_id = p_partner AND is_business;
  IF NOT FOUND THEN RAISE EXCEPTION 'business_account_missing'; END IF;
  INSERT INTO public.rails_transactions(partner_id, customer_id, kind, provider, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
  VALUES (p_partner, NULL, 'connect_refund', 'safehaven', 'connect-refund:' || p_key, 'ngn', amt, 0, 0, 0, 'pending', jsonb_build_object('payment_id', p.id))
  RETURNING id INTO tx;
  INSERT INTO public.rails_connect_refunds(partner_id, payment_id, idempotency_key, amount, reason, bank_code, account_number, account_name, transaction_id)
  VALUES (p_partner, p.id, p_key, amt, left(p_reason, 300), p_bank_code, p_account_number, p_account_name, tx) RETURNING * INTO r;
  FOR e IN SELECT account_id, amount, available_at FROM public.rails_connect_entries WHERE payment_id = p.id AND kind = 'share' AND account_id <> biz LOOP
    back := trunc(e.amount * amt / p.amount, 2);
    IF back > 0 THEN
      INSERT INTO public.rails_connect_entries(partner_id, account_id, payment_id, refund_id, kind, amount, available_at)
      VALUES (p_partner, e.account_id, p.id, r.id, 'refund', -back, CASE WHEN e.available_at IS NULL OR e.available_at > now() THEN e.available_at ELSE now() END);
      taken := taken + back;
    END IF;
  END LOOP;
  IF amt - taken > 0 THEN
    INSERT INTO public.rails_connect_entries(partner_id, account_id, payment_id, refund_id, kind, amount, available_at)
    VALUES (p_partner, biz, p.id, r.id, 'refund', -(amt - taken),
      coalesce((SELECT CASE WHEN x.available_at IS NULL OR x.available_at > now() THEN x.available_at ELSE now() END FROM public.rails_connect_entries x WHERE x.payment_id = p.id AND x.kind = 'share' AND x.account_id = biz), now()));
  END IF;
  UPDATE public.rails_connect_payments SET refunded = refunded + amt, status = CASE WHEN refunded + amt >= amount THEN 'refunded' ELSE status END, updated_at = now() WHERE id = p.id;
  RETURN r;
END $$;

-- The bank's answer on a refund, written once. A refused refund puts every share back as it was.
CREATE OR REPLACE FUNCTION public.rails_connect_close_refund(p_refund uuid, p_status text, p_ref text) RETURNS public.rails_connect_refunds
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.rails_connect_refunds; p public.rails_connect_payments;
BEGIN
  IF p_status NOT IN ('successful','failed') THEN RAISE EXCEPTION 'bad_status'; END IF;
  SELECT * INTO r FROM public.rails_connect_refunds WHERE id = p_refund;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund_not_found'; END IF;
  SELECT * INTO p FROM public.rails_connect_payments WHERE id = r.payment_id FOR UPDATE;
  UPDATE public.rails_connect_refunds SET status = p_status, send = 'answered', updated_at = now() WHERE id = p_refund AND status = 'pending' RETURNING * INTO r;
  IF NOT FOUND THEN SELECT * INTO r FROM public.rails_connect_refunds WHERE id = p_refund; RETURN r; END IF;
  IF p_status = 'failed' THEN
    INSERT INTO public.rails_connect_entries(partner_id, account_id, payment_id, refund_id, kind, amount, available_at)
    SELECT e.partner_id, e.account_id, e.payment_id, e.refund_id, 'refund_reversal', -e.amount, e.available_at FROM public.rails_connect_entries e WHERE e.refund_id = r.id AND e.kind = 'refund';
    UPDATE public.rails_connect_payments SET refunded = refunded - r.amount,
      status = CASE WHEN status <> 'refunded' THEN status WHEN dispute IS NOT NULL AND NOT (dispute ? 'closed_at') THEN 'disputed' WHEN released_at IS NOT NULL THEN 'released' ELSE 'held' END,
      updated_at = now() WHERE id = p.id RETURNING * INTO p;
    UPDATE public.rails_transactions SET status = 'failed', provider_ref = coalesce(p_ref, provider_ref), updated_at = now() WHERE id = r.transaction_id;
  ELSE
    UPDATE public.rails_transactions SET status = 'successful', provider_ref = coalesce(p_ref, provider_ref), updated_at = now() WHERE id = r.transaction_id;
    SELECT * INTO p FROM public.rails_connect_payments WHERE id = r.payment_id;
  END IF;
  PERFORM public.rails_connect_queue(r.partner_id, r.transaction_id, 'connect.refund.' || p_status, jsonb_build_object('type', 'connect.refund.' || p_status, 'data', jsonb_build_object(
    'id', r.id, 'payment_id', r.payment_id, 'link_id', p.link_id, 'reference', p.reference, 'idempotency_key', r.idempotency_key,
    'amount', to_char(r.amount, 'FM999999999990.00'), 'currency', 'ngn', 'status', p_status, 'payment_status', p.status)));
  RETURN r;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'rails_connect_payment_event(public.rails_connect_payments, text)', 'rails_connect_queue(uuid, uuid, text, jsonb)', 'rails_connect_balances(uuid)',
    'rails_connect_confirm(uuid, text, numeric, timestamptz, jsonb)', 'rails_connect_release(uuid, uuid)', 'rails_connect_dispute(uuid, uuid, boolean, text)',
    'rails_connect_reserve_payout(uuid, uuid, numeric, numeric, text, uuid, text, text, text, text)', 'rails_connect_close_payout(uuid, text, text)',
    'rails_connect_reserve_refund(uuid, uuid, numeric, text, text, text, text, text)', 'rails_connect_close_refund(uuid, text, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;