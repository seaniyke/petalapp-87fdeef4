import { createStart, createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import {
  isReservedHost,
  proxyToPages,
  renderUnpublishedPage,
  resolveHost,
} from "@/server/host-routing.server";
import { installTsRuntimeGlobals } from "@/server/verification/ts-runtime-shim";

/**
 * Global request middleware that sets cross-origin isolation headers on every
 * response. WebContainers (used by /builder for in-browser previews) requires
 * a cross-origin-isolated context to enable SharedArrayBuffer:
 *   - Cross-Origin-Opener-Policy: same-origin
 *   - Cross-Origin-Embedder-Policy: credentialless
 *
 * Why `credentialless` instead of `require-corp`:
 * Our deployed-preview iframe (Cloudflare Pages, e.g. petal-<id>.pages.dev) is
 * cross-origin. Under `require-corp`, browsers refuse to render a cross-origin
 * iframe unless it serves a matching CORP header — which Pages doesn't by
 * default, so the iframe renders blank. `credentialless` keeps the page
 * cross-origin-isolated (WebContainers continue to work) but allows
 * cross-origin subresources/iframes to load without credentials, no extra
 * CORP header required from the embedded site.
 *
 * Browser support: Chromium 110+, Firefox 119+, Safari 17.5+. Older browsers
 * lose cross-origin isolation gracefully and fall back to the static preview.
 */
const crossOriginIsolation = createMiddleware().server(async ({ next }) => {
  // Must run before any handler loads the TypeScript checker chunk — see
  // ts-runtime-shim.ts. Idempotent.
  installTsRuntimeGlobals();
  // Quarter's pages show Custard AI's screens (the assistant, a business's co-founder) inside themselves, which a
  // sealed page refuses to draw; only the engine's own pages are sealed.
  let sealed = true;
  try {
    const url = new URL(getRequest().url);
    const [{ needsIsolation }, { isQuarterHost }] = await Promise.all([import("@/lib/page-isolation"), import("@/server/rails/console")]);
    sealed = needsIsolation(url.pathname, isQuarterHost(url.host));
  } catch { /* an unreadable address keeps the sealed default */ }
  if (!sealed) return next();
  setResponseHeader("Cross-Origin-Opener-Policy", "same-origin");
  setResponseHeader("Cross-Origin-Embedder-Policy", "credentialless");
  // Allow same-origin iframes/images served by this app to be embedded.
  setResponseHeader("Cross-Origin-Resource-Policy", "same-origin");
  return next();
});

/**
 * Custom-domain reverse proxy. Runs before everything else so requests to
 * customer hostnames (e.g. acme.com) are forwarded to the right project's
 * Cloudflare Pages deployment instead of falling through to Kimble's own app.
 *
 * Reserved hosts (Kimble's own marketing site, *.lovable.app, localhost) skip
 * the proxy and continue down the normal middleware chain.
 */
const customDomainProxy = createMiddleware().server(async ({ next }) => {
  const request = getRequest();
  const url = new URL(request.url);

  // Lovable email/cron/webhook routes (and the public unsubscribe API)
  // must always run on the Kimble app — never proxy them to a customer's
  // deployed site.
  if (
    url.pathname.startsWith("/lovable/") ||
    url.pathname === "/email/unsubscribe"
  ) {
    return next();
  }

  const host = url.host;
  if (isReservedHost(host)) return next();

  const target = await resolveHost(host);
  if (!target) {
    // A business's own website address (Quarter): its built website is served there, its app address is not.
    try {
      const { neverSiteHost } = await import("@/server/rails/bank");
      if (neverSiteHost(host)) return next();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { ownAddress } = await import("@/server/rails/bank.server");
      const own = await ownAddress(supabaseAdmin, host);
      if (own?.kind === "web") return proxyToPages(request, own.url);
    } catch { return waitPage(request); }
    return next(); // unknown domain → fall through to Kimble app
  }

  if (target.kind === "unpublished") return renderUnpublishedPage("unpublished");
  if (target.kind === "private") return renderUnpublishedPage("private");
  return proxyToPages(request, target.pagesUrl);
});

/**
 * Attach the signed-in user's Supabase access token to every server function
 * call. Without this, server functions guarded by `requireSupabaseAuth`
 * return 401 because the browser never sends an Authorization header by
 * default.
 *
 * `.client()` runs in BOTH the browser and during SSR (when a server
 * function is invoked from a loader). Guard browser-only APIs with
 * `typeof window` so SSR doesn't crash trying to read `localStorage`.
 */
const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    if (typeof window === "undefined") return next();
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        return next({ headers: { Authorization: `Bearer ${token}` } });
      }
    } catch {
      // No session / supabase unavailable — let the call proceed unauthenticated.
    }
    return next();
  },
);

/**
 * Hosted Quarter pages (/embed/<session link>) show a customer's money details, so only the websites the partner
 * listed may show them inside their own page. Any other site trying to frame one is refused by the browser.
 */
const hostedPageFraming = createMiddleware().server(async ({ next }) => {
  const { pathname } = new URL(getRequest().url);
  if (!pathname.startsWith("/embed/")) return next();
  let policy = "frame-ancestors 'none'";
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { framePolicyFor } = await import("@/server/rails/hosted.server");
    policy = await framePolicyFor(decodeURIComponent(pathname.split("/")[2] ?? ""), supabaseAdmin);
  } catch { /* keep the closed default */ }
  setResponseHeader("Content-Security-Policy", policy);
  // A partner's page that frames this one is another website, so the page must be allowed to load there.
  setResponseHeader("Cross-Origin-Resource-Policy", "cross-origin");
  return next();
});

/**
 * The address that only serves hosted customer pages (`QUARTER_EMBED_ORIGIN`, when it differs from
 * `QUARTER_DASHBOARD_ORIGIN`) never
 * serves the partner dashboard or the operator pages: those are reached on Quarter's own address only.
 */
const hostedOnlyHost = createMiddleware().server(async ({ next }) => {
  const embed = process.env["QUARTER_EMBED_ORIGIN"], dashboard = process.env["QUARTER_DASHBOARD_ORIGIN"];
  if (!embed || !dashboard) return next();
  try {
    const url = new URL(getRequest().url);
    const { hostedOnlyHosts, consoleBlockedOn } = await import("@/server/rails/console");
    if (consoleBlockedOn(url.host, url.pathname, hostedOnlyHosts(embed, dashboard))) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
  } catch { /* an unreadable address is left to the normal routes */ }
  return next();
});

/**
 * A business's own banking address (for example banking.theirdomain.com, pointed at this app) serves that
 * business's bank and nothing else: the first page goes to the bank, and the dashboard, the builder and every
 * operator page do not exist there.
 */
/**
 * Shown when an address cannot be looked up for a moment. A person sees a calm page that
 * opens by itself; anything that is not a page keeps the plain answer.
 */
function waitPage(request: Request): Response {
  const base = { "Retry-After": "30", "Cache-Control": "no-store" };
  if (request.method !== "GET" || !(request.headers.get("accept") ?? "").includes("text/html")) {
    return new Response("Temporarily unavailable", { status: 503, headers: { ...base, "Content-Type": "text/plain" } });
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5"><meta name="robots" content="noindex"><title>One moment</title><style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;padding:0 20px;background:#fbfaf8;color:#17171a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;text-align:center}h1{margin:0;font-size:20px;font-weight:600;letter-spacing:-.01em}p{margin:8px 0 24px;font-size:14px;color:#6b6b72}a{display:inline-block;padding:12px 20px;border-radius:6px;background:#17171a;color:#fff;font-size:14px;font-weight:600;text-decoration:none}@media (prefers-color-scheme:dark){body{background:#0b0b0d;color:#f4f4f5}p{color:#a1a1aa}a{background:#f4f4f5;color:#0b0b0d}}</style></head><body><main><h1>One moment</h1><p>This is taking a little longer than usual. It opens by itself.</p><a href="">Open now</a></main></body></html>`;
  return new Response(html, { status: 503, headers: { ...base, "Content-Type": "text/html; charset=utf-8" } });
}

const businessBankHost = createMiddleware().server(async ({ next }) => {
  const url = new URL(getRequest().url);
  // Quarter's edge router answers a business's own domain name and names the address it was asked for.
  const passedOn = getRequest().headers.get("x-forwarded-host");
  if (!passedOn && isReservedHost(url.host)) return next();
  try {
    const { siteHostRoute, neverSiteHost, servedHost } = await import("@/server/rails/bank");
    const host = servedHost(url.host, passedOn);
    if (neverSiteHost(host) || isReservedHost(host)) return next();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { isSiteHost } = await import("@/server/rails/bank.server");
    const is = await isSiteHost(supabaseAdmin, host);
    if (is === false) return next();
    const where = siteHostRoute(url.pathname);
    // An address we could not look up is treated as a business's: it gets its bank pages or nothing.
    if (is === null && where !== "pass") return waitPage(getRequest());
    if (where === "bank") return new Response(null, { status: 302, headers: { Location: "/bank" } });
    if (where === "blocked") return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
  } catch {
    return waitPage(getRequest());
  }
  return next();
});

export const startInstance = createStart(() => ({
  requestMiddleware: [customDomainProxy, businessBankHost, hostedOnlyHost, crossOriginIsolation, hostedPageFraming],
  functionMiddleware: [attachSupabaseAuth],
}));
