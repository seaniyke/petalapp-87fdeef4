ALTER TABLE public.rails_customers ADD COLUMN IF NOT EXISTS held_at timestamptz;
ALTER TABLE public.rails_customers ADD COLUMN IF NOT EXISTS held_note text;
ALTER TABLE public.rails_customers ADD CONSTRAINT rails_customers_held_note_len CHECK (held_note IS NULL OR char_length(held_note) <= 200);
CREATE INDEX IF NOT EXISTS rails_customers_held_idx ON public.rails_customers (held_at) WHERE held_at IS NOT NULL;

CREATE TABLE public.quarter_owner_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('business_status', 'business_share', 'customer_hold', 'customer_release', 'price')),
  partner_id uuid,
  customer_id uuid,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quarter_owner_actions_recent_idx ON public.quarter_owner_actions (created_at DESC, id DESC);
ALTER TABLE public.quarter_owner_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quarter_owner_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.quarter_owner_actions TO service_role;

-- Puts a customer on hold or releases them, signs them out everywhere and records who did it, in one step.
CREATE OR REPLACE FUNCTION public.quarter_hold_customer(p_actor uuid, p_customer uuid, p_hold boolean, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.rails_customers%ROWTYPE;
  note text := NULLIF(left(btrim(coalesce(p_note, '')), 200), '');
BEGIN
  IF p_actor IS NULL OR p_customer IS NULL OR p_hold IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid');
  END IF;
  SELECT * INTO c FROM public.rails_customers WHERE id = p_customer FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF c.pooled THEN
    RETURN jsonb_build_object('ok', false, 'code', 'company_customer');
  END IF;
  IF p_hold = (c.held_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', true, 'held', p_hold, 'changed', false);
  END IF;
  IF p_hold THEN
    UPDATE public.rails_customers SET held_at = now(), held_note = note WHERE id = c.id;
    UPDATE public.rails_sessions SET expires_at = now() WHERE customer_id = c.id AND expires_at > now();
  ELSE
    UPDATE public.rails_customers SET held_at = NULL, held_note = NULL WHERE id = c.id;
  END IF;
  INSERT INTO public.quarter_owner_actions (actor_user_id, action, partner_id, customer_id, detail)
  VALUES (p_actor, CASE WHEN p_hold THEN 'customer_hold' ELSE 'customer_release' END, c.partner_id, c.id,
          CASE WHEN note IS NULL OR NOT p_hold THEN '{}'::jsonb ELSE jsonb_build_object('note', note) END);
  RETURN jsonb_build_object('ok', true, 'held', p_hold, 'changed', true);
END;
$$;
REVOKE ALL ON FUNCTION public.quarter_hold_customer(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_hold_customer(uuid, uuid, boolean, text) TO service_role;