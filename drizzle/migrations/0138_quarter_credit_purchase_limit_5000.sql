DO $migration$
DECLARE
  definition text;
  old_guard constant text := 'p_amount < 20 or p_amount > 500 then';
BEGIN
  SELECT pg_get_functiondef('public.quarter_open_invoice(uuid,text,numeric)'::regprocedure) INTO definition;
  IF position(old_guard IN definition) = 0 THEN
    RAISE EXCEPTION 'Expected credit invoice amount guard was not found';
  END IF;
  EXECUTE replace(definition, old_guard, 'p_amount < 20 or p_amount > 5000 then');
END;
$migration$;