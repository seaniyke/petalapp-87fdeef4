/**
 * GET /api/public/mobile/wrapper-source?c=&e=&s=
 * The build machine downloads a website-wrapper app's source here. Only a
 * Petal-signed, expiring link works; the link carries no signing secrets.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { buildWrapperSource, verifyWrapperSourceLink } from "@/server/mobile-wrapper.server";

const Query = z.object({
  c: z.string().regex(/^[A-Za-z0-9_-]{1,4000}$/),
  e: z.coerce.number().int(),
  s: z.string().regex(/^[0-9a-f]{64}$/),
});

export const Route = createFileRoute("/api/public/mobile/wrapper-source")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const parsed = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) return new Response("Bad request", { status: 400 });
        const secret = process.env.MOBILE_CODEMAGIC_WEBHOOK_SECRET;
        if (!secret) return new Response("Not configured", { status: 503 });
        const config = await verifyWrapperSourceLink({ c: parsed.data.c, exp: parsed.data.e, sig: parsed.data.s, secret });
        if (!config) return new Response("Forbidden", { status: 403 });
        return Response.json(buildWrapperSource(config), { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
