import { createFileRoute } from "@tanstack/react-router";

/**
 * What a business's own built app calls from its own address: swap a sign-in code for a view-only pass (`enter`),
 * read its signed-in customer's details (`read`), and ask for a change the customer must approve on Quarter's
 * sealed screen (`propose`). Only the business's own product addresses are answered; nothing here moves money.
 */
const OPS = new Set(["enter", "read", "propose"]);
const MAX_BODY = 8_000;

async function answer(request: Request, siteId: string, op: string): Promise<Response> {
  const origin = request.headers.get("origin");
  const plain = { "Cache-Control": "no-store", Vary: "Origin" };
  if (!OPS.has(op)) return Response.json({ ok: false, error: "not_found" }, { status: 404, headers: plain });
  const [{ supabaseAdmin }, bank, door] = await Promise.all([import("@/integrations/supabase/client.server"), import("@/server/rails/bank.server"), import("@/server/rails/app-door.server")]);
  const sb = supabaseAdmin as any;
  const cors = (o: string) => ({ ...plain, "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "600" });
  // Quarter's own check looks at a finished app on the build server's own machine. Its browser asks first whether it
  // may call at all; that question is answered the same for every business, real or not, so it tells nothing.
  const loopback = door.isLoopback(origin);
  if (loopback && request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
  const site = await bank.siteById(sb, siteId);
  // Only the business's own product addresses are told anything, including that the business exists. A machine's
  // own address is answered only while it carries a review pass of this business, and then only to read.
  const allowed = !site || !origin ? false : loopback ? op !== "enter" && (await door.reviewCall(sb, site, origin, bearer)) : (await door.productOrigins(sb, site)).includes(origin);
  if (!site || !origin || !allowed) return Response.json({ ok: false, error: "not_allowed" }, { status: 403, headers: plain });
  const headers = cors(origin);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

  let body: Record<string, unknown> = {};
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return Response.json({ ok: false, error: "too_large" }, { status: 413, headers });
    const parsed = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("shape");
    body = parsed as Record<string, unknown>;
  } catch { return Response.json({ ok: false, error: "bad_request" }, { status: 400, headers }); }

  const sealed = door.sealedAddress(site, door.quarterOrigin());
  if (!sealed) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers });
  const r = op === "enter" ? await door.exchange(sb, site, origin, body)
    : op === "read" ? await door.readFor(sb, site, origin, bearer, body, request.url, sealed)
    : await door.propose(sb, site, origin, bearer, body, sealed);
  return Response.json(r.body, { status: r.status, headers });
}

export const Route = createFileRoute("/api/public/quarter/app/$site/$op")({ server: { handlers: {
  OPTIONS: ({ request, params }) => answer(request, params.site, params.op),
  POST: ({ request, params }) => answer(request, params.site, params.op),
} } });
