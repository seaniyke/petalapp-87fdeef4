ALTER POLICY "People read their own saved progress" ON public.quarter_saved_progress USING ((select auth.uid()) = user_id);
ALTER POLICY "People keep their own saved progress" ON public.quarter_saved_progress WITH CHECK ((select auth.uid()) = user_id);
ALTER POLICY "People change their own saved progress" ON public.quarter_saved_progress USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
ALTER POLICY "People remove their own saved progress" ON public.quarter_saved_progress USING ((select auth.uid()) = user_id);