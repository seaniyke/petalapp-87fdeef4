CREATE TABLE public.quarter_ask_usage (
  bucket text NOT NULL,
  day date NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, day)
);
CREATE INDEX quarter_ask_usage_day_idx ON public.quarter_ask_usage (day);
GRANT ALL ON public.quarter_ask_usage TO service_role;
ALTER TABLE public.quarter_ask_usage ENABLE ROW LEVEL SECURITY;

-- Counts one question against a bucket for today and says whether it is still within the allowance.
CREATE FUNCTION public.quarter_ask_bump(p_bucket text, p_max integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'utc')::date;
  n integer;
BEGIN
  IF p_bucket = 'all' THEN
    DELETE FROM public.quarter_ask_usage WHERE day < today - 1;
  END IF;
  INSERT INTO public.quarter_ask_usage (bucket, day, count) VALUES (p_bucket, today, 1)
  ON CONFLICT (bucket, day) DO UPDATE SET count = public.quarter_ask_usage.count + 1
  RETURNING count INTO n;
  RETURN n <= p_max;
END;
$$;
REVOKE ALL ON FUNCTION public.quarter_ask_bump(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_ask_bump(text, integer) TO service_role;