ALTER TABLE public.rails_partners ADD COLUMN IF NOT EXISTS custard_mode text;
CREATE TABLE public.rails_product_briefs (
 partner_id uuid PRIMARY KEY REFERENCES public.rails_partners(id) ON DELETE CASCADE,
 brief_id text NOT NULL UNIQUE,
 version integer NOT NULL CHECK (version > 0),
 approved_at timestamptz NOT NULL,
 schema text NOT NULL,
 brief jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.rails_product_briefs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rails_product_briefs TO service_role;
ALTER TABLE public.rails_product_briefs ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.quarter_store_product_brief(p_partner uuid, p_workspace uuid, p_brief_id text, p_version integer, p_approved_at timestamptz, p_schema text, p_brief jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 PERFORM 1 FROM public.rails_partners WHERE id = p_partner AND custard_workspace_id = p_workspace AND start_path = 'build' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.rails_product_briefs(partner_id, brief_id, version, approved_at, schema, brief)
 VALUES(p_partner,p_brief_id,p_version,p_approved_at,p_schema,p_brief)
 ON CONFLICT(partner_id) DO UPDATE SET brief_id = excluded.brief_id, version = excluded.version, approved_at = excluded.approved_at, schema = excluded.schema, brief = excluded.brief
 WHERE rails_product_briefs.version < excluded.version AND rails_product_briefs.brief_id <> excluded.brief_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.quarter_store_product_brief(uuid,uuid,text,integer,timestamptz,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_store_product_brief(uuid,uuid,text,integer,timestamptz,text,jsonb) TO service_role;