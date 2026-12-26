-- A refund is written down, and taken from each share, before the bank is asked. Sellers give back in
-- proportion to what they got; the business gives back the rest, Quarter's fee included. It is refused unless
-- the business's own balance (money on hold included) covers its part and whatever a seller no longer holds.
CREATE OR REPLACE FUNCTION public.rails_connect_reserve_refund(p_partner uuid, p_payment uuid, p_amount numeric, p_key text, p_reason text,
  p_bank_code text, p_account_number text, p_account_name text) RETURNS public.rails_connect_refunds
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.rails_connect_payments; r public.rails_connect_refunds; biz uuid; e record; back numeric; taken numeric := 0; tx uuid; amt numeric;
  biz_total numeric; owed numeric; need numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_partner::text, 7312));
  SELECT * INTO p FROM public.rails_connect_payments WHERE id = p_payment AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment_not_found'; END IF;
  SELECT * INTO r FROM public.rails_connect_refunds WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN RETURN r; END IF;
  IF p.status NOT IN ('held','released','disputed') THEN RAISE EXCEPTION 'payment_not_refundable'; END IF;
  amt := coalesce(p_amount, p.amount - p.refunded);
  IF amt <= 0 OR p.refunded + amt > p.amount THEN RAISE EXCEPTION 'refund_too_large'; END IF;
  SELECT id INTO biz FROM public.rails_connect_accounts WHERE partner_id = p_partner AND is_business;
  IF NOT FOUND THEN RAISE EXCEPTION 'business_account_missing'; END IF;

  -- What the business must stand behind: the refund, less what each seller still holds of their part.
  SELECT coalesce(sum(amount), 0) INTO biz_total FROM public.rails_connect_entries WHERE account_id = biz;
  SELECT coalesce(sum(greatest(-s.bal, 0)), 0) INTO owed FROM (
    SELECT sum(x.amount) AS bal FROM public.rails_connect_entries x JOIN public.rails_connect_accounts a ON a.id = x.account_id
    WHERE x.partner_id = p_partner AND NOT a.is_business GROUP BY x.account_id) s;
  -- Quarter's own fee on the part sent back needs no cover: Quarter holds it, and the business owes it from its next earnings.
  SELECT amt - trunc(p.fee * amt / p.amount, 2) - coalesce(sum(least(g.back, greatest(g.bal, 0))), 0) INTO need FROM (
    SELECT sh.account_id, sum(trunc(sh.amount * amt / p.amount, 2)) AS back,
      (SELECT coalesce(sum(y.amount), 0) FROM public.rails_connect_entries y WHERE y.account_id = sh.account_id) AS bal
    FROM public.rails_connect_entries sh WHERE sh.payment_id = p.id AND sh.kind = 'share' AND sh.account_id <> biz GROUP BY sh.account_id) g;
  IF biz_total - owed < need THEN RAISE EXCEPTION 'refund_not_covered'; END IF;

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
      coalesce((SELECT CASE WHEN x.available_at IS NULL OR x.available_at > now() THEN x.available_at ELSE now() END FROM public.rails_connect_entries x WHERE x.payment_id = p.id AND x.kind = 'share' AND x.account_id = biz LIMIT 1), now()));
  END IF;
  UPDATE public.rails_connect_payments SET refunded = refunded + amt, status = CASE WHEN refunded + amt >= amount THEN 'refunded' ELSE status END, updated_at = now() WHERE id = p.id;
  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.rails_connect_reserve_refund(uuid, uuid, numeric, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_connect_reserve_refund(uuid, uuid, numeric, text, text, text, text, text) TO service_role;
