CREATE TABLE public.rails_partner_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 5 AND 200),
  user_id uuid,
  role text NOT NULL CHECK (role IN ('support', 'operations')),
  name text CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 60),
  invited_by uuid NOT NULL,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, email)
);
CREATE INDEX rails_partner_members_user_idx ON public.rails_partner_members (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX rails_partner_members_waiting_idx ON public.rails_partner_members (email) WHERE user_id IS NULL;
ALTER TABLE public.rails_partner_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_partner_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rails_partner_members TO service_role;

CREATE TABLE public.rails_support_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  waiting boolean NOT NULL DEFAULT true,
  customer_unread boolean NOT NULL DEFAULT false,
  handed_over boolean NOT NULL DEFAULT false,
  preview text NOT NULL DEFAULT '' CHECK (char_length(preview) <= 160),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rails_support_threads_one_open_idx ON public.rails_support_threads (customer_id) WHERE status = 'open';
CREATE INDEX rails_support_threads_inbox_idx ON public.rails_support_threads (partner_id, status, last_message_at DESC, id DESC);
CREATE INDEX rails_support_threads_customer_idx ON public.rails_support_threads (customer_id, last_message_at DESC);
ALTER TABLE public.rails_support_threads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_support_threads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.rails_support_threads TO service_role;

CREATE TABLE public.rails_support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.rails_support_threads(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('customer', 'staff', 'assistant')),
  staff_user_id uuid,
  staff_name text CHECK (staff_name IS NULL OR char_length(staff_name) <= 80),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  client_key text CHECK (client_key IS NULL OR char_length(client_key) BETWEEN 8 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_support_messages_thread_idx ON public.rails_support_messages (thread_id, created_at, id);
CREATE INDEX rails_support_messages_partner_idx ON public.rails_support_messages (partner_id);
CREATE INDEX rails_support_messages_recent_idx ON public.rails_support_messages (customer_id, created_at DESC);
CREATE UNIQUE INDEX rails_support_messages_key_idx ON public.rails_support_messages (customer_id, client_key) WHERE client_key IS NOT NULL;
ALTER TABLE public.rails_support_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_support_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.rails_support_messages TO service_role;

-- Adds one message to a customer's conversation, opening it when there is none. One customer at a time, so two
-- messages sent at once land in the same conversation; a repeated key returns the message already saved.
CREATE OR REPLACE FUNCTION public.rails_support_post(
  p_partner uuid, p_customer uuid, p_sender text, p_body text,
  p_key text DEFAULT NULL, p_staff uuid DEFAULT NULL, p_staff_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t public.rails_support_threads%ROWTYPE;
  m public.rails_support_messages%ROWTYPE;
  said text := btrim(coalesce(p_body, ''));
  opened boolean := false;
  was_waiting boolean := false;
  recent integer;
BEGIN
  IF p_partner IS NULL OR p_customer IS NULL OR p_sender NOT IN ('customer', 'staff', 'assistant')
     OR char_length(said) < 1 OR char_length(said) > 2000 OR (p_sender = 'staff' AND p_staff IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid');
  END IF;
  PERFORM 1 FROM public.rails_customers WHERE id = p_customer AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF p_key IS NOT NULL THEN
    SELECT * INTO m FROM public.rails_support_messages WHERE customer_id = p_customer AND client_key = p_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', true, 'repeat', true, 'thread_id', m.thread_id, 'message_id', m.id, 'created_at', m.created_at, 'opened', false, 'newly_waiting', false);
    END IF;
  END IF;
  IF p_sender <> 'staff' THEN
    SELECT count(*) INTO recent FROM public.rails_support_messages
      WHERE customer_id = p_customer AND sender <> 'staff' AND created_at > now() - interval '1 hour';
    IF recent >= 40 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'too_many');
    END IF;
  END IF;
  SELECT * INTO t FROM public.rails_support_threads WHERE customer_id = p_customer AND status = 'open';
  IF NOT FOUND THEN
    INSERT INTO public.rails_support_threads (partner_id, customer_id, waiting) VALUES (p_partner, p_customer, false) RETURNING * INTO t;
    opened := true;
  END IF;
  was_waiting := t.waiting;
  INSERT INTO public.rails_support_messages (thread_id, partner_id, customer_id, sender, staff_user_id, staff_name, body, client_key)
  VALUES (t.id, p_partner, p_customer, p_sender, CASE WHEN p_sender = 'staff' THEN p_staff END,
          CASE WHEN p_sender = 'staff' THEN NULLIF(left(btrim(coalesce(p_staff_name, '')), 80), '') END, said, p_key)
  RETURNING * INTO m;
  UPDATE public.rails_support_threads
     SET last_message_at = m.created_at, preview = left(said, 160), waiting = (p_sender <> 'staff'),
         customer_unread = (p_sender = 'staff'), handed_over = handed_over OR p_sender = 'assistant'
   WHERE id = t.id;
  RETURN jsonb_build_object('ok', true, 'repeat', false, 'thread_id', t.id, 'message_id', m.id, 'created_at', m.created_at,
                            'opened', opened, 'newly_waiting', p_sender <> 'staff' AND NOT was_waiting);
END;
$$;
REVOKE ALL ON FUNCTION public.rails_support_post(uuid, uuid, text, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_support_post(uuid, uuid, text, text, text, uuid, text) TO service_role;