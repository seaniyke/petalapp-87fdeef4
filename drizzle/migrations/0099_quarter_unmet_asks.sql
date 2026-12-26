CREATE TABLE public.quarter_unmet_asks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  surface text NOT NULL CHECK (surface IN ('landing','dashboard')),
  topic text NOT NULL CHECK (char_length(topic) BETWEEN 2 AND 60),
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Lagos')::date,
  asks integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (surface, topic, day)
);
CREATE INDEX quarter_unmet_asks_day_idx ON public.quarter_unmet_asks (day DESC);
GRANT ALL ON public.quarter_unmet_asks TO service_role;
ALTER TABLE public.quarter_unmet_asks ENABLE ROW LEVEL SECURITY;

-- One more ask for something Quarter does not offer. At most 200 different things are kept per day.
CREATE OR REPLACE FUNCTION public.quarter_note_unmet(p_surface text, p_topic text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t text := lower(left(regexp_replace(coalesce(p_topic, ''), '[^A-Za-z ]+', ' ', 'g'), 60)); d date := (now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
  t := btrim(regexp_replace(t, '\s+', ' ', 'g'));
  IF p_surface NOT IN ('landing','dashboard') OR char_length(t) < 2 THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.quarter_unmet_asks WHERE surface = p_surface AND topic = t AND day = d)
     AND (SELECT count(*) FROM public.quarter_unmet_asks WHERE day = d) >= 200 THEN RETURN; END IF;
  INSERT INTO public.quarter_unmet_asks(surface, topic, day) VALUES (p_surface, t, d)
  ON CONFLICT (surface, topic, day) DO UPDATE SET asks = public.quarter_unmet_asks.asks + 1, updated_at = now();
END $$;
REVOKE ALL ON FUNCTION public.quarter_note_unmet(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_note_unmet(text, text) TO service_role;