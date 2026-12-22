import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
export const Route = createFileRoute("/api/public/quarter/products/$id/access")({ server: { handlers: {
  GET: async ({ params }) => {
    const parsed = z.string().uuid().safeParse(params.id);
    const headers = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };
    if (!parsed.success) return Response.json({ allowed: false }, { status: 400, headers });
    const [{ supabaseAdmin }, { productAccess }] = await Promise.all([import("@/integrations/supabase/client.server"), import("@/server/rails/trial.server")]);
    const access = await productAccess(supabaseAdmin, parsed.data);
    return Response.json(access ?? { allowed: false }, { status: access ? 200 : 404, headers });
  },
} } });
