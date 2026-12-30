CREATE TABLE public.quarter_saved_progress (
  user_id uuid NOT NULL,
  place text NOT NULL CHECK (place ~ '^[a-z0-9][a-z0-9:_-]{1,79}$'),
  data jsonb NOT NULL CHECK (pg_column_size(data) <= 16384),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, place)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quarter_saved_progress TO authenticated;
GRANT ALL ON public.quarter_saved_progress TO service_role;
ALTER TABLE public.quarter_saved_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY "People read their own saved progress" ON public.quarter_saved_progress FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "People keep their own saved progress" ON public.quarter_saved_progress FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "People change their own saved progress" ON public.quarter_saved_progress FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "People remove their own saved progress" ON public.quarter_saved_progress FOR DELETE TO authenticated USING (auth.uid() = user_id);