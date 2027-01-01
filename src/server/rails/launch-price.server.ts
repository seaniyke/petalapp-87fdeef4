/**
 * Quarter's launch price and the custom app quote, with I/O. The sums are pure (`src/lib/quarter-product-price.ts`)
 * and the database decides again whenever an invoice is opened (`quarter_sign_agreement`, `quarter_open_invoice`,
 * `quarter_open_scope_invoice`) and whenever one is paid (`confirm_rails_credit_topup`). Nothing is charged here:
 * every charge is an invoice paid by bank transfer.
 */
import { catalogueFor, offersOf } from "@/lib/quarter-app-catalogue";
import { MODULES, MODULE_WORDS, customQuote, isModule, launchPricing, moduleLocked, standardPriced, upgradeModules, upgradePrice, type Module } from "@/lib/quarter-product-price";
import { cleanParts, startPathOf } from "@/lib/quarter-plan";

const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const COLS = "id, status, parts, product_type, launch_scope, launch_paid_at, custom_app_paid_at, start_path, brief, thrift, savings, akawo";

async function facts(sb: any, partnerId: string) {
  const [{ data: p, error }, { data: program }, { data: product }] = await Promise.all([
    sb.from("rails_partners").select(COLS).eq("id", partnerId).maybeSingle(),
    sb.from("rails_reward_programs").select("enabled").eq("partner_id", partnerId).maybeSingle(),
    sb.from("quarter_products").select("app, state, paid_at").eq("partner_id", partnerId).maybeSingle(),
  ]);
  if (error || !p) return null;
  return { p, rewards: program?.enabled === true, product: product ?? null };
}

/** How much a custom app for this business has to show and do, which is what its quote is worked out from. */
export function customParts(p: { product_type?: unknown; thrift?: unknown; savings?: unknown; akawo?: unknown; parts?: unknown }, rewards: boolean): number {
  const c = catalogueFor(offersOf(p, rewards));
  return c.reads.length + c.asks.length;
}

/**
 * What a business sees about price: what going live costs for the services switched on now, which services a live
 * business would have to pay for before switching on, and the quote for a custom app. Read fresh on every ask.
 */
export async function pricingOf(sb: any, partnerId: string) {
  const f = await facts(sb, partnerId);
  if (!f) return fail("not_read", "Your price could not be worked out just now. Try again.");
  const { p, rewards, product } = f;
  const path = startPathOf({ saved: p.start_path, brief: typeof p.brief === "string" ? p.brief : null, parts: cleanParts(p.parts), connected: false });
  const standard = Boolean(product) || standardPriced(path);
  const launch = launchPricing({ parts: p.parts, rewards, product_type: p.product_type, launch_scope: p.launch_scope });
  const paid = Boolean(p.launch_paid_at) || Boolean(product?.paid_at);
  const { data: open } = await sb.from("quarter_invoices").select("id, kind, amount_usd").eq("partner_id", partnerId).in("kind", ["upgrade", "custom"]).eq("status", "open");
  const openOf = (kind: string) => (open ?? []).find((v: any) => v.kind === kind) ?? null;
  const custom = openOf("custom");
  return {
    ok: true as const,
    // Whether this business pays a launch price at all, and whether it already has.
    standard, paid, live: p.status === "active",
    launch,
    // Services a live business must pay for before they can be switched on, each with its price.
    locked: MODULES.filter((m) => moduleLocked(p, m)).map((m) => ({ module: m, name: MODULE_WORDS[m], usd: upgradePrice([m]) })),
    upgrade_invoice: openOf("upgrade")?.id ?? null,
    // A custom app: offered to a business on Build, quoted from what it has to show and do, built only once paid.
    custom: path === "build" || Boolean(product) ? {
      quote: custom ? Number(custom.amount_usd).toFixed(2) : customQuote(customParts(p, rewards)),
      paid: Boolean(p.custom_app_paid_at), built: product?.app === true, invoice: custom?.id ?? null,
    } : null,
  };
}

/** Whether this service must be paid for before a live business can switch it on. A failed read refuses. */
export async function serviceLocked(sb: any, partnerId: string, modules: Module[]): Promise<Module[] | null> {
  const { data: p, error } = await sb.from("rails_partners").select("status, launch_scope, product_type").eq("id", partnerId).maybeSingle();
  if (error || !p) return null;
  return modules.filter((m) => moduleLocked(p, m));
}
export const LOCKED_WORDS = (modules: Module[]) => `${modules.map((m) => MODULE_WORDS[m]).join(" and ")} ${modules.length === 1 ? "is" : "are"} not part of what you launched with. Add ${modules.length === 1 ? "it" : "them"} for $${upgradePrice(modules)} under Set up, Services.`;

function refused(status: unknown) {
  switch (status) {
    case "already": return fail("already_paid", "That is already paid.");
    case "not_needed": return fail("not_needed", "There is nothing to pay for that. Switch it on under Set up, Services.");
    case "not_build": return fail("not_build", "A custom app is for a business building its own product.");
    case "invalid_amount": return fail("no_quote", "Your quote could not be worked out just now. Try again.");
    case "off": return fail("business_off", "This business is switched off. Contact Quarter to turn it back on.");
  }
  return fail("unavailable", "Your invoice could not be opened just now. Nothing was charged. Try again.");
}

/** Opens the invoice for services a live business adds. The database works out which are unpaid and what they cost. */
export async function addServices(sb: any, partnerId: string, modules: unknown) {
  const want = Array.isArray(modules) ? modules.filter(isModule) : [];
  if (!want.length) return fail("invalid", "Choose a service first.");
  const f = await facts(sb, partnerId);
  if (!f) return fail("unavailable", "Your invoice could not be opened just now. Nothing was charged. Try again.");
  if (!upgradeModules(f.p.status === "active" ? f.p.launch_scope : null, want, f.p.product_type).length) return refused("not_needed");
  const { data, error } = await sb.rpc("quarter_open_scope_invoice", { p_partner: partnerId, p_kind: "upgrade", p_modules: want });
  const done = (data ?? {}) as { status?: string; invoice_id?: string };
  return !error && done.status === "open" && typeof done.invoice_id === "string" ? { ok: true as const, invoice: done.invoice_id } : refused(error ? null : done.status);
}

/** Opens the invoice for a custom app at its quote. Nothing is built until it is paid. */
export async function askCustomApp(sb: any, partnerId: string) {
  const f = await facts(sb, partnerId);
  if (!f) return fail("unavailable", "Your quote could not be worked out just now. Try again.");
  const quote = customQuote(customParts(f.p, f.rewards));
  if (!quote) return refused("invalid_amount");
  const { data, error } = await sb.rpc("quarter_open_scope_invoice", { p_partner: partnerId, p_kind: "custom", p_amount: Number(quote) });
  const done = (data ?? {}) as { status?: string; invoice_id?: string };
  return !error && done.status === "open" && typeof done.invoice_id === "string" ? { ok: true as const, invoice: done.invoice_id } : refused(error ? null : done.status);
}
