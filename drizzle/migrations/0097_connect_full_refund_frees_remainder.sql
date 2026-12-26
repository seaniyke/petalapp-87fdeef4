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
    -- Sent back in full with no refund still on its way: nothing is left to hold, so what remains is settled now.
    IF p.status = 'refunded' AND NOT EXISTS (SELECT 1 FROM public.rails_connect_refunds x WHERE x.payment_id = p.id AND x.status = 'pending') THEN
      UPDATE public.rails_connect_entries SET available_at = now() WHERE payment_id = p.id AND (available_at IS NULL OR available_at > now());
    END IF;
  END IF;
  PERFORM public.rails_connect_queue(r.partner_id, r.transaction_id, 'connect.refund.' || p_status, jsonb_build_object('type', 'connect.refund.' || p_status, 'data', jsonb_build_object(
    'id', r.id, 'payment_id', r.payment_id, 'link_id', p.link_id, 'reference', p.reference, 'idempotency_key', r.idempotency_key,
    'amount', to_char(r.amount, 'FM999999999990.00'), 'currency', 'ngn', 'status', p_status, 'payment_status', p.status)));
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.rails_connect_close_refund(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_connect_close_refund(uuid, text, text) TO service_role;