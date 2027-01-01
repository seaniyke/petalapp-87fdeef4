import { createFileRoute } from "@tanstack/react-router";

/**
 * What a business's own built app calls from its own address. Reading its signed-in customer's details (`read`)
 * is open to the app's own code. Everything else is called only by Quarter's own parts inside the app (sealed
 * files the builder cannot change): signing in with an emailed code and opening an account (`signin.*`,
 * `signup.*`), the PIN (`pin.*`), the customer's level and identity check (`level.*`), and a change the customer
 * approves with their PIN after Quarter has looked up what it names (`prepare`, `approve`). `enter` and `propose`
 * serve products built before, which send the customer to Quarter's sealed screen instead.
 * Only the business's own product addresses are answered, and money never moves without the customer's PIN.
 */
const OPS = new Set(["enter", "read", "propose", "signin.start", "signin.verify", "signup.details", "signup.finish", "signout", "pin.state", "pin.code", "pin.set", "level.state", "level.start", "prepare", "approve"]);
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
  const allowed = !site || !origin ? false : loopback ? op === "read" && (await door.reviewCall(sb, site, origin, bearer)) : (await door.productOrigins(sb, site)).includes(origin);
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
  const url = request.url;
  const r = op === "enter" ? await door.exchange(sb, site, origin, body)
    : op === "read" ? await door.readFor(sb, site, origin, bearer, body, url, sealed)
    : op === "propose" ? await door.propose(sb, site, origin, bearer, body, sealed)
    : op === "signin.start" ? await door.signInStart(sb, site, body, bank.emailOrigin(url))
    : op === "signin.verify" ? await door.signInVerify(sb, site, origin, body)
    : op === "signup.details" ? await door.signupDetails(sb, site, body, url)
    : op === "signup.finish" ? await door.signupFinish(sb, site, origin, body, url)
    : op === "signout" ? await door.signOut(sb, site, origin, bearer)
    : op === "pin.state" ? await door.pinOp(sb, site, origin, bearer, "state", body, bank.emailOrigin(url))
    : op === "pin.code" ? await door.pinOp(sb, site, origin, bearer, "code", body, bank.emailOrigin(url))
    : op === "pin.set" ? await door.pinOp(sb, site, origin, bearer, "set", body, bank.emailOrigin(url))
    : op === "level.state" ? await door.levelOp(sb, site, origin, bearer, "state")
    : op === "level.start" ? await door.levelOp(sb, site, origin, bearer, "start")
    : op === "prepare" ? await door.prepare(sb, site, origin, bearer, body, url, sealed)
    : await door.approve(sb, site, origin, bearer, body, url, sealed);
  return Response.json(r.body, { status: r.status, headers });
}

export const Route = createFileRoute("/api/public/quarter/app/$site/$op")({ server: { handlers: {
  OPTIONS: ({ request, params }) => answer(request, params.site, params.op),
  POST: ({ request, params }) => answer(request, params.site, params.op),
} } });
