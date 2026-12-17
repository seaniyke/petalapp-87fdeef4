import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * The Quarter partner dashboard. Every function checks who is signed in and which business they may open
 * (`consolePartner`); nothing here trusts a business id sent by the page.
 */
const Partner = z.object({ partner: z.string().uuid().optional() });
const NOT_YOURS = { ok: false as const, code: "no_access", message: "This account is not linked to that business." };

async function open(userId: string, wanted: string | undefined) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { consolePartner } = await import("@/server/rails/console.server");
  return { sb: supabaseAdmin as any, ...(await consolePartner(supabaseAdmin, userId, wanted ?? null)) };
}

const OFF = { ok: false as const, code: "business_off", message: "This business is switched off. Contact Quarter to turn it back on." };
const NOT_LIVE = { ok: false as const, code: "approval_required", message: "This opens once Quarter approves this business." };
/**
 * For anything that changes a business: its owner may only while it is working or in test mode; the platform
 * owner always may. `bank` is for steps that reach the bank, which a business in test mode never does.
 */
async function manage(userId: string, wanted: string | undefined, bank = false) {
  const o = await open(userId, wanted);
  if (!o.partner) return { ...o, partner: null, refusal: NOT_YOURS };
  const { mayCall } = await import("@/server/rails/console");
  if (bank && o.partner.status !== "active") return { ...o, partner: null, refusal: o.partner.status === "testing" ? NOT_LIVE : OFF };
  if (!o.access.admin && !mayCall(o.partner.status)) return { ...o, partner: null, refusal: OFF };
  return { ...o, refusal: null };
}

/** Everything the dashboard's first screen needs: who you are, the business, its earnings and cash-outs. */
export const getQuarterConsole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { asPartner, insightsFor, claimInvites } = await import("@/server/rails/console.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // A business the platform owner added with this person's email becomes theirs the first time they arrive.
    await claimInvites(supabaseAdmin, context.userId);
    const { access, partner } = await open(context.userId, data.partner);
    if (!partner) return { access, partner: null, wallet: null, payouts: [], earnings: [], insights: [], prices: [] };
    const { platformSchedule } = await import("@/server/rails/pricing.server");
    const { priceList } = await import("@/server/rails/console");
    const [wallet, payouts, statement] = await Promise.all([asPartner(partner.id, "GET", "/wallet"), asPartner(partner.id, "GET", "/payouts"), asPartner(partner.id, "GET", "/statement")]);
    return {
      access, partner,
      prices: priceList(await platformSchedule(supabaseAdmin)),
      insights: await insightsFor(supabaseAdmin, partner, wallet.status === 200 ? wallet.data : null),
      wallet: wallet.status === 200 ? wallet.data : null,
      payouts: payouts.status === 200 && Array.isArray(payouts.data?.data) ? payouts.data.data : [],
      earnings: statement.status === 200 && Array.isArray(statement.data?.data) ? statement.data.data : [],
    };
  });

export const quarterCashOut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ amount: z.string().regex(/^\d+(\.\d{1,2})?$/), key: z.string().min(8).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return { ...NOT_YOURS, status: 403 };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "POST", "/payouts", { amount: data.amount, idempotency_key: data.key });
    if (r.status === 201 || r.status === 200) return { ok: true as const, status: r.status, pending: false, message: "" };
    if (r.status === 202) return { ok: true as const, status: 202, pending: true, message: String(r.data?.message ?? "The bank has not confirmed this cash-out yet.") };
    const available = typeof r.data?.available === "string" ? ` You have ₦${r.data.available} available.` : "";
    const message = r.data?.error === "insufficient_earnings" ? `That is more than your earnings can cover once the fee is added.${available}` : String(r.data?.message ?? "The cash-out could not be started. Nothing was sent.");
    return { ok: false as const, status: r.status, code: String(r.data?.error ?? "failed"), message };
  });

export const quarterCustomers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ q: z.string().max(80).default(""), offset: z.number().int().min(0).max(1_000_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const, rows: [], total: null, limit: 25, offset: 0 };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "GET", `/customers?limit=25&offset=${data.offset}&q=${encodeURIComponent(data.q)}`);
    if (r.status !== 200) return { ok: false as const, rows: [], total: null, limit: 25, offset: data.offset };
    return { ok: true as const, rows: Array.isArray(r.data?.data) ? r.data.data : [], total: typeof r.data?.total === "number" ? r.data.total : null, limit: 25, offset: data.offset };
  });

/** Opens a hosted page for one customer and returns its link (shown once). */
export const quarterOpenSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ customer_id: z.string().uuid(), capabilities: z.array(z.enum(["identity", "account", "cards", "support", "payments", "assistant"])).min(1).max(6) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "POST", "/sessions", { customer_id: data.customer_id, capabilities: data.capabilities });
    if (r.status !== 201 || typeof r.data?.session?.url !== "string") return { ok: false as const, code: String(r.data?.error ?? "failed"), message: String(r.data?.message ?? "The page could not be opened for this customer.") };
    return { ok: true as const, url: r.data.session.url as string, expires_at: String(r.data.session.expires_at ?? "") };
  });

export const quarterSaveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ settings: z.object({ brand_color: z.string().max(20).nullable(), support_agent_id: z.string().max(200).nullable(), embed_origins: z.array(z.string().max(200)).max(20), webhook_url: z.string().max(500).nullable() }) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveSettings } = await import("@/server/rails/console.server");
    return saveSettings(sb, partner.id, data.settings);
  });

/** The business's own logo, sent as a file; `remove` takes it off. The picture is checked by its contents on the server. */
export const quarterSaveLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => {
    if (!(d instanceof FormData)) throw new Error("Send the logo as a file.");
    const partner = d.get("partner"), file = d.get("file");
    const scope = Partner.parse(typeof partner === "string" && partner ? { partner } : {});
    const remove = d.get("remove") === "1";
    if (!remove && (!(file instanceof File) || file.size === 0 || file.size > 1024 * 1024)) throw new Error("Use a picture of 1 MB or less.");
    return { ...scope, file: !remove && file instanceof File ? file : null };
  })
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveLogo } = await import("@/server/rails/console.server");
    return saveLogo(sb, partner.id, data.file ? new Uint8Array(await data.file.arrayBuffer()) : null);
  });

/** The business's own bank: short name, own web address, its exchange fee on crypto swaps and the assistant. */
export const quarterSaveBank = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ bank: z.object({ site_slug: z.string().max(60).nullable(), site_host: z.string().max(260).nullable(), exchange_fee_pct: z.number().min(0).max(100), exchange_fee_usdt: z.string().max(8).optional(), assistant_enabled: z.boolean(), signup_enabled: z.boolean().optional(), sender_name: z.string().max(60).nullable().optional(), reply_to_email: z.string().max(200).nullable().optional(), markups: z.record(z.string().max(40), z.object({ flat: z.string().max(12).optional(), percent: z.number().min(0).max(100).optional() })).optional() }) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveBank } = await import("@/server/rails/console.server");
    return saveBank(sb, partner, data.bank);
  });

export const quarterBanks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await manage(context.userId, data.partner, true);
    if (!partner) return { banks: [] };
    const { nigerianBanks } = await import("@/server/rails/router.server");
    const banks = await nigerianBanks();
    // The bank's list repeats some codes under two names; each code is offered once.
    const seen = new Set<string>();
    return { banks: (banks ?? []).filter((b) => (seen.has(b.code) ? false : (seen.add(b.code), true))).sort((a, b) => a.name.localeCompare(b.name)) };
  });

/** Checks an account with the bank; with `save`, registers it as where cash-outs are paid. */
export const quarterPayoutAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ bank_code: z.string().max(10), account_number: z.string().max(10), save: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { payoutAccount } = await import("@/server/rails/console.server");
    return payoutAccount(sb, partner, access.admin, { bank_code: data.bank_code, account_number: data.account_number }, data.save);
  });

/** The owner's BVN check, step one: the bank texts a code. Confirms the name a personal payout account must carry. */
export const quarterOwnerNameStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ bvn: z.string().max(11) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { ownerNameStart } = await import("@/server/rails/console.server");
    return ownerNameStart(sb, partner, access.admin, { bvn: data.bvn });
  });

/** Step two: the code from the bank. The confirmed first and last name are saved once. */
export const quarterOwnerNameConfirm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ code: z.string().max(10) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { ownerNameConfirm } = await import("@/server/rails/console.server");
    return ownerNameConfirm(sb, partner, access.admin, { code: data.code });
  });

/** The owner's ID-and-selfie check, for when the BVN code cannot be received: opens the provider's page. */
export const quarterOwnerIdStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { ownerIdStart } = await import("@/server/rails/owner-check.server");
    const { trustedAppOrigin } = await import("@/server/public-origin");
    const { getRequest } = await import("@tanstack/react-start/server");
    const origin = (process.env["QUARTER_DASHBOARD_ORIGIN"] || trustedAppOrigin(getRequest().url)).replace(/\/+$/, "");
    return ownerIdStart(sb, partner, access.admin, `${origin}/dashboard${data.partner ? `?partner=${data.partner}` : ""}`);
  });

/** Where the owner's ID check stands; the provider is asked again while it is still waiting. */
export const quarterOwnerIdState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { ownerIdState } = await import("@/server/rails/owner-check.server");
    return ownerIdState(sb, partner.id);
  });

/** Whether the business's own web address is serving yet. */
export const quarterSiteHostCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { siteHostCheck } = await import("@/server/rails/console.server");
    return siteHostCheck(sb, partner);
  });

/** A business's credit: balance, totals, its history a page at a time, and a payment account still waiting. */
export const quarterCredit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ before: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { creditActivity } = await import("@/server/rails/partner-credit.server");
    return creditActivity(sb, partner.id, data.before ?? null);
  });

/** Opens the temporary bank account a business pays into to add credit. */
export const quarterTopupStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ amount_usd: z.number(), key: z.string().max(64) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { startTopup } = await import("@/server/rails/credit-topup.server");
    return startTopup(sb, partner.id, { amount_usd: data.amount_usd, key: data.key });
  });

/** Whether a credit payment has arrived; the bank is asked while it is still waiting. */
export const quarterTopupCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { checkTopup } = await import("@/server/rails/credit-topup.server");
    return checkTopup(sb, partner.id, data.id);
  });

export const quarterKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { keys: [] };
    const { listKeys } = await import("@/server/rails/console.server");
    return { keys: await listKeys(sb, partner.id) };
  });

export const quarterCreateKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ mode: z.enum(["test", "live"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { createKey } = await import("@/server/rails/console.server");
    return createKey(sb, partner.id, data.mode);
  });

export const quarterRevokeKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { revokeKey } = await import("@/server/rails/console.server");
    return revokeKey(sb, partner.id, data.id);
  });

/** Platform owner only: who signs in to a business's dashboard. */
export const quarterSetOwner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ partner: z.string().uuid(), email: z.string().email().max(200).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner } = await open(context.userId, data.partner);
    if (!access.admin || !partner) return NOT_YOURS;
    const { setOwner } = await import("@/server/rails/console.server");
    return setOwner(sb, partner.id, data.email);
  });

/** Registers the signed-in person's business. It starts in test mode until the platform owner approves it. */
export const quarterSignUp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ name: z.string().max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { signUp } = await import("@/server/rails/console.server");
    return signUp(supabaseAdmin, context.userId, { name: data.name });
  });

/** Platform owner only: lets an approved business work with real customers and money. */
export const quarterApprove = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ partner: z.string().uuid(), revenue_share_pct: z.number().min(0).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner } = await open(context.userId, data.partner);
    if (!access.admin || !partner) return NOT_YOURS;
    const { approve } = await import("@/server/rails/console.server");
    return approve(sb, partner.id, { revenue_share_pct: data.revenue_share_pct });
  });

/** Platform owner only: every business on Quarter, to open any of their dashboards. */
export const quarterBusinesses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess, listBusinesses } = await import("@/server/rails/console.server");
    const access = await consoleAccess(supabaseAdmin, context.userId);
    if (!access.admin) return { ok: false as const, rows: [] };
    return { ok: true as const, rows: await listBusinesses(supabaseAdmin) };
  });

/** Platform owner only: adds a business and invites its owner by email. */
export const quarterAddBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ name: z.string().max(200), owner_email: z.string().max(200).nullable(), revenue_share_pct: z.number().min(0).max(100).nullable(), site_slug: z.string().max(60).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess, addBusiness } = await import("@/server/rails/console.server");
    const access = await consoleAccess(supabaseAdmin, context.userId);
    if (!access.admin) return NOT_YOURS;
    return addBusiness(supabaseAdmin, data);
  });

/** Where this business's bank is and what its server calls: the facts behind the copy-ready code. */
export const quarterInstall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return null;
    const { installFacts } = await import("@/server/rails/console.server");
    const { trustedAppOrigin } = await import("@/server/public-origin");
    const { getRequest } = await import("@tanstack/react-start/server");
    return installFacts(partner, process.env["QUARTER_EMBED_ORIGIN"] || trustedAppOrigin(getRequest().url));
  });

/** Whether this address is Quarter's own, so the first page shows Quarter rather than the engine. */
export const quarterFrontDoor = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequest } = await import("@tanstack/react-start/server");
  const { isQuarterHost } = await import("@/server/rails/console");
  return { quarter: isQuarterHost(new URL(getRequest().url).host) };
});
