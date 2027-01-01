/**
 * Rails gateway router: one white-label API over Safe Haven MFB (NGN banking)
 * and Quidax (crypto), billed by our fee schedule and revenue-shared with
 * partners. Mounted at /api/public/rails/v1/*.
 *
 * Auth: partners use `rk_test_…` / `rk_live_…` keys (SHA-256 hash stored).
 * /admin/* uses the platform master key (verifyServiceKey).
 */
import { z } from "zod";
import { airtimeAmountAllowed, AIRTIME_MIN_MESSAGE } from "@/lib/airtime";
import { validPartnerKey } from "./partner-key";
import { CustomerInput, customerIdentity, registrationDigits, identityRefusal, identityResult, providerIdentityType, ValidateIdentity, VerifyIdentity } from "./identity";
import { json as apiJson, verifyServiceKey } from "@/server/service-api.server";
import {
  OPERATIONS, computeFee, decimalsFor, fromUnits, ruleFor, splitFee, tierSplit, toUnits,
  type FeeSchedule, type Operation, markupRate, conversionSplit, usdtFeeIn, priceConversion, quoteTerms, readQuoteTerms, customerRate, partnerExchange,
  customerStatus,
  vasCommissionSplit, vasDiscount, usdSpreadBps, isPlatformOnly, FeeRuleZ, addMarkup, markupOf,
} from "./economics";
import { platformSchedule, resetPricingCache, withPricing } from "./pricing.server";
import { handlePartnerWallet, handleWalletAdmin } from "./partner-wallet.server";
import { chargeCreditNgn, handleCreditAdmin } from "./partner-credit.server";
import type { VerificationDeps } from "./verification.server";
import { attachCheck, keepIdentity, recordCheckOutcome } from "./identity-vault.server";
import { handleLevelAdmin, handleLevels, levelRefusal, releaseTransferHold, signupRefusal, walletRefusal, type LevelDeps } from "./levels.server";
import { hasLevels, lagosDayStart } from "./levels";
import { embedOrigin as embedSite, supportAgent } from "./hosted";
import { customerSearchTerm, mayCall, testRouteAllowed } from "./console";
import { refusedOnTheSpot, ipAllowed, keyScope, keySpend, readAllowed, type KeyScope } from "@/lib/quarter-keys";
import { activityCursor, earnedOf, isoDate, statementLine, statementTotals, adminStatementLine } from "./earnings";
import { trustedAppOrigin } from "@/server/public-origin";
import { publicBalance, publicStatement } from "./banking";
import { isPooled, pooledRouteAllowed, publicPooledBalance } from "./pooled";
import { HELD_REFUSAL, actingCard, actingCustomer, holdApplies } from "./owner-actions";
import { fundingOf, walletGate, blocksProduct, definiteRefusal, walletMark } from "./wallet";
import { storedRules, levelState } from "./levels.server";
import { isClaimed } from "./pre-send";
import { alertMove, depositEvent, rejectionReason, transactionEvent } from "./transaction-event";
import { cardTransaction, publicCardLedgerTransaction, sudoCardEvent, sudoWebhookToken } from "./card-events";
import { BRAND_REFUSAL, brandOffered, CardPinInput, pinChanged, pinRefusal, sudoPinPayload, CardTopupInput, bankSpendable, providerSpendable, cardListCurrency, readsBalance, sudoDone, withBalance, cardAccountId, CardholderInput, CardInput, CardStatusInput, cardFunding, cardRecord, cardRefused, defaultFundingSourceId, ngnSettlementAccountId, publicCard, sudoCardPayload, sudoCardholderPayload, sudoFailure } from "./cards";
import { UsdRateInput } from "./usd-cards";
import type { UsdCardDeps } from "./usd-cards.server";
import { quidax, quidaxConfigured, randomToken, safeHaven, safeHavenBaseUrl, safeHavenConfigured, sha256Hex, sudo, sudoConfigured } from "./providers.server";
import { checkCryptoSend } from "./crypto-limits.server";
import { cryptoLimitRefusal } from "./crypto-limits";

/** `fee_schedule` is what the partner is charged (its own rules over the platform's); `platform_schedule` is the platform rules in force. */
type Partner = { id: string; name: string; status: string; revenue_share_pct: number; fee_schedule: FeeSchedule; platform_schedule?: FeeSchedule; webhook_url: string | null; blocked_products?: string[]; level_enforcement?: string; level_enforced_from?: string | null; exchange_fee_bps?: number | null; exchange_fee_usdt?: number | string | null; card_funding?: string | null; key?: { id: string; scope: KeyScope; daily_limit_ngn: string | null } };

function json(data: unknown, status = 200): Response {
  const response = apiJson(data, status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function db(): Promise<any> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const err = (status: number, code: string, message?: string) => json({ error: code, ...(message ? { message } : {}) }, status);

async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T | Response> {
  let raw: unknown;
  try { raw = await req.json(); } catch { return err(400, "invalid_json"); }
  const r = schema.safeParse(raw);
  return r.success ? r.data : json({ error: "invalid_request", issues: r.error.issues }, 422);
}

/** The caller's own address as the edge reports it; a header the caller sets itself is never trusted. */
const callerIp = (req: Request): string | null => req.headers.get("cf-connecting-ip")?.trim() || null;

async function partnerFromKey(req: Request): Promise<Partner | Response> {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!validPartnerKey(key)) return err(401, "unauthorized");
  const sb = await db();
  const { data: k } = await sb.from("rails_partner_keys").select("id, partner_id, revoked_at, scope, allowed_ips, rate_per_minute, daily_limit_ngn").eq("key_hash", await sha256Hex(key)).maybeSingle();
  if (!k || k.revoked_at) return err(401, "unauthorized");
  // A key tied to named addresses works from nowhere else, whoever holds it.
  if (!ipAllowed(Array.isArray(k.allowed_ips) ? k.allowed_ips : [], callerIp(req))) return err(403, "ip_not_allowed", "This key may not be used from this address.");
  const rate = Number(k.rate_per_minute);
  if (Number.isInteger(rate) && rate > 0) {
    // Fails closed: a limit that cannot be counted is not treated as "no limit".
    const { data: within, error } = await sb.rpc("rails_key_hit", { p_key: k.id, p_limit: rate });
    if (error || within === null) return err(503, "key_limit_unavailable");
    if (!within) { const r = err(429, "key_rate_limited", "This key has made too many requests this minute."); r.headers.set("Retry-After", "60"); return r; }
  }
  const { data: p } = await sb.from("rails_partners").select("id, name, status, revenue_share_pct, fee_schedule, markups, webhook_url, blocked_products, level_enforcement, level_enforced_from, exchange_fee_bps, exchange_fee_usdt, card_funding, auto_convert").eq("id", k.partner_id).maybeSingle();
  if (!p || !mayCall(p.status)) return err(403, "partner_inactive");
  void sb.from("rails_partner_keys").update({ last_used_at: new Date().toISOString() }).eq("id", k.id).then(() => undefined, () => undefined);
  const limit = k.daily_limit_ngn === null || k.daily_limit_ngn === undefined ? null : String(k.daily_limit_ngn);
  return { ...(await withPricing(sb, p)), key: { id: String(k.id), scope: keyScope(k.scope), daily_limit_ngn: limit } };
}

/**
 * What the key itself may do, checked before any route: a read-only key only looks things up, and a key with a
 * daily limit has the amount set aside under its own lock before the request goes on. Returns how to give the
 * amount back when the request is refused on the spot.
 */
async function keyGate(req: Request, m: string, seg: string[], key: NonNullable<Partner["key"]>): Promise<Response | { release: () => Promise<void> } | null> {
  if (key.scope !== "full" && !readAllowed(m, seg)) return err(403, "key_read_only", "This key can only read. Use a key that is allowed to make changes.");
  if (key.daily_limit_ngn === null || m === "GET") return null;
  let sent: unknown = null;
  try { sent = await req.clone().json(); } catch { /* judged below */ }
  const spend = keySpend(m, seg, sent);
  if (spend.kind === "none") return null;
  if (spend.kind === "uncounted") return err(403, "key_limit_not_supported", "This key has a daily limit, which covers bank transfers, in-app transfers and bills. Use a key without a limit for this request.");
  if (spend.kind === "invalid") return err(422, "invalid_request");
  const sb = await db();
  const { data, error } = await sb.rpc("rails_key_reserve_spend", { p_key: key.id, p_ref: spend.ref, p_amount: spend.amount, p_cap: key.daily_limit_ngn, p_since: lagosDayStart(Date.now()) });
  if (error || !data) return err(503, "key_limit_unavailable");
  if (data.result === "over") return err(403, "key_daily_limit", "This key has reached its daily limit.");
  // The same reference with another amount is not a repeat, and must never ride on the amount already counted.
  if (data.result === "mismatch") return err(409, "idempotency_conflict", "This reference was already used for a different amount.");
  if (data.result === "replayed") return null;
  if (data.result !== "reserved") return err(422, "invalid_request");
  return { release: async () => { try { await sb.from("rails_key_spends").delete().eq("key_id", key.id).eq("ref", spend.ref); } catch { /* the amount stays counted, which only narrows the key */ } } };
}

export async function issueKey(partnerId: string, mode: "test" | "live", limits: { scope: KeyScope; allowed_ips?: string[]; rate_per_minute?: number | null; daily_limit_ngn?: string | null } = { scope: "full" }) {
  const key = randomToken(`rk_${mode}_`);
  const sb = await db();
  const { error } = await sb.from("rails_partner_keys").insert({ partner_id: partnerId, key_hash: await sha256Hex(key), key_prefix: key.slice(0, 12), mode, scope: limits.scope, allowed_ips: limits.allowed_ips ?? [], rate_per_minute: limits.rate_per_minute ?? null, daily_limit_ngn: limits.daily_limit_ngn ?? null });
  if (error) throw new Error(error.message);
  return key;
}

async function customerOf(p: Partner, id: string) {
  const sb = await db();
  const { data } = await sb.from("rails_customers").select("*").eq("partner_id", p.id).eq("id", id).maybeSingle();
  return data as any | null;
}

const POOLED_REFUSAL = "This company customer is funded by collections and can only be used for collections and USD cards.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stops every route outside `pooledRouteAllowed` for a pooled customer, whether the customer is named in the
 * address or in the request body. Fails closed when the customer cannot be looked up.
 */
async function pooledGuard(req: Request, m: string, seg: string[], p: Partner): Promise<Response | null> {
  let id: unknown = seg[0] === "customers" ? seg[1] : null;
  if (!id && m !== "GET" && seg[0] !== "customers" && seg[0] !== "cards") {
    try { id = (await req.clone().json())?.customer_id; } catch { /* the route reports a bad body */ }
  }
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const sb = await db();
  const { data, error } = await sb.from("rails_customers").select("id").eq("partner_id", p.id).eq("id", id).eq("pooled", true).maybeSingle();
  if (error) return err(503, "customer_store_unavailable");
  return !data || pooledRouteAllowed(m, seg) ? null : err(403, "not_available_for_pooled_account", POOLED_REFUSAL);
}

/**
 * A customer Quarter's owner has put on hold: nothing may be changed, sent or spent for them, and their card
 * details are not shown. Reading them and receiving money carry on. Fails closed when they cannot be looked up.
 */
async function heldGuard(req: Request, m: string, seg: string[], p: Partner): Promise<Response | null> {
  if (!holdApplies(m, seg)) return null;
  let sent: unknown = null;
  if (m !== "GET" && seg[0] !== "customers" && seg[0] !== "cards") {
    try { sent = await req.clone().json(); } catch { /* the route reports a bad body */ }
  }
  const sb = await db();
  let id = actingCustomer(seg, sent);
  const card = id ? null : actingCard(seg);
  if (card) {
    const { data, error } = await sb.from("rails_cards").select("customer_id").eq("partner_id", p.id).eq("id", card).maybeSingle();
    if (error) return err(503, "customer_store_unavailable");
    id = typeof data?.customer_id === "string" ? data.customer_id : null;
  }
  if (!id) return null;
  const { data, error } = await sb.from("rails_customers").select("held_at").eq("partner_id", p.id).eq("id", id).maybeSingle();
  if (error) return err(503, "customer_store_unavailable");
  return data?.held_at ? err(403, "customer_on_hold", HELD_REFUSAL) : null;
}

/** A BVN/NIN lookup that came back good is charged to the partner's credit, once per identity reference. */
async function chargeLookup(sb: any, p: Partner, identityId: string) {
  await chargeCreditNgn(sb, p.id, "kyc_lookup", computeFee("0", ruleFor("kyc_lookup", p.fee_schedule)), `lookup-${identityId}`);
}

/** The fee of a ledger row as charged, and how it is shared between the business and the platform. */
function sharesOf(p: Partner, row: { kind: Operation; currency: string; amount: string; fee: bigint; flat_fee?: bigint; partner_fee?: bigint; markup?: bigint }) {
  const dec = decimalsFor(row.currency), rule = ruleFor(row.kind, p.fee_schedule);
  const swap = row.kind === "conversion" || row.kind === "crypto_buy" || row.kind === "crypto_sell";
  // The partner's own price inside the fee (`markup`, in the row's currency; worked out from the rule when the caller
  // gives none) is all the partner's and never more than what was charged. The rest is split as the rule says.
  const asked = swap ? 0n : row.markup ?? markupOf(row.amount, rule);
  const markup = asked > row.fee ? row.fee : asked, base = row.fee - markup;
  const split = swap
    ? conversionSplit(row.fee, row.flat_fee ?? 0n, p.revenue_share_pct, dec, row.partner_fee ?? 0n)
    : addMarkup(isPlatformOnly(row.kind, p.platform_schedule) ? splitFee(base, 0, dec)
      : tierSplit(row.amount, rule, dec) ?? splitFee(base, rule.partner_pct ?? p.revenue_share_pct, dec), markup, dec);
  return split;
}

/** Records a ledger row with the fee split; returns the existing row on idempotent replay. */
async function record(p: Partner, row: { kind: Operation; provider: string; customer_id: string | null; currency: string; amount: string; fee: bigint; flat_fee?: bigint; partner_fee?: bigint; markup?: bigint; idempotency_key?: string | undefined; provider_ref?: string | null; status: string; details: unknown }) {
  const split = sharesOf(p, row);
  const sb = await db();
  const { data, error } = await sb.from("rails_transactions").insert({
    partner_id: p.id, customer_id: row.customer_id, kind: row.kind, provider: row.provider, currency: row.currency.toLowerCase(),
    amount: row.amount, fee: split.fee, partner_share: split.partner_share, platform_share: split.platform_share,
    status: row.status, details: row.details, provider_ref: row.provider_ref ?? null, idempotency_key: row.idempotency_key ?? null,
  }).select("*").single();
  if (error) throw new Error(error.message);
  // The customer is told once the payment is through; this never fails or holds up the payment.
  if (data.status === "successful") await (await import("./customer-alert.server")).emailCustomerAlert(sb, data);
  return data;
}

async function replay(p: Partner, key: string | undefined) {
  if (!key) return null;
  const sb = await db();
  const { data } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("idempotency_key", key).maybeSingle();
  return data;
}

const providerFail = (name: string, r: { status: number; data: any }) =>
  json({ error: "provider_error", provider: name, provider_status: r.status, message: typeof r.data?.message === "string" ? r.data.message : undefined }, r.status === 503 ? 503 : 502);

// ───────────────────────────── schemas ─────────────────────────────

const ScheduleZ = z.record(z.enum(OPERATIONS), FeeRuleZ);
const PartnerZ = z.object({
  owner_user_id: z.string().uuid().nullable().optional(),
  name: z.string().min(2).max(120),
  revenue_share_pct: z.number().min(0).max(100),
  fee_schedule: ScheduleZ.optional(),
  webhook_url: z.string().url().max(500).optional(),
  /** Whether customer levels block products: off, only customers created after the switch, or everyone. */
  level_enforcement: z.enum(["off", "new", "all"]).optional(),
  /** Hosted pages: the partner's Custard AI agent, its accent colour, and the websites allowed to frame the pages. */
  support_agent_id: z.string().refine((v) => supportAgent(v) !== null, "letters, numbers and - _ . : only").nullable().optional(),
  brand_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour like "#006B68"').nullable().optional(),
  embed_origins: z.array(z.string().refine((v) => embedSite(v) !== null, 'an https address with no path, e.g. "https://app.example.com"')).max(20).optional(),
  /** Owner-set: the business also receives the ID number and picture links of its own customers' checks. */
  identity_details: z.boolean().optional(),
});
const Amount = z.string().regex(/^\d+(\.\d{1,8})?$/, "decimal string, e.g. \"5000.00\"");
const Idem = z.string().min(8).max(100).optional();

const VAS_TYPES: Record<string, string> = { AIRTIME: "airtime", DATA: "data", CABLETV: "cable-tv", UTILITY: "utility" };
const VAS_PAY: Record<string, { op: Operation; path: string; needs: string[] }> = {
  airtime: { op: "vas_airtime", path: "/vas/pay/airtime", needs: ["phone_number"] },
  data: { op: "vas_data", path: "/vas/pay/data", needs: ["phone_number", "bundle_code"] },
  "cable-tv": { op: "vas_cable_tv", path: "/vas/pay/cable-tv", needs: ["card_number", "bundle_code"] },
  utility: { op: "vas_utility", path: "/vas/pay/utility", needs: ["meter_number", "vend_type"] },
};

// ───────────────────────────── handler ─────────────────────────────

export const handleRails = (req: Request, path: string): Promise<Response> => route(req, path, null);

/**
 * The same partner routes for a partner already identified another way (the signed-in owner in the dashboard).
 * The caller decides who may act for `partnerId`; owner-key routes are never reachable this way.
 */
export async function handleRailsAsPartner(partnerId: string, req: Request, path: string): Promise<Response> {
  const sb = await db();
  const { data: p } = await sb.from("rails_partners").select("id, name, status, revenue_share_pct, fee_schedule, markups, webhook_url, blocked_products, level_enforcement, level_enforced_from, exchange_fee_bps, exchange_fee_usdt, card_funding, auto_convert").eq("id", partnerId).maybeSingle();
  if (!p) return err(404, "not_found");
  if (!mayCall(p.status)) return err(403, "partner_inactive");
  return route(req, path, await withPricing(sb, p));
}

async function route(req: Request, path: string, actor: Partner | null): Promise<Response> {
  const seg = path.split("/").filter(Boolean);
  const m = req.method;
  const at = (...parts: string[]) => seg.length === parts.length && parts.every((x, i) => x === "*" || x === seg[i]);

  if (m === "GET" && at("health")) {
    return json({ service: "rails", status: "ok", providers: { safehaven: safeHavenConfigured(), quidax: quidaxConfigured() } });
  }

  // ───── admin (platform master key) ─────
  if (seg[0] === "admin") {
    if (actor) return err(404, "not_found");
    const denied = verifyServiceKey(req);
    if (denied) return denied;
    const sb = await db();
    if (m === "PATCH" && at("admin", "wallet-transfers", "*")) {
      const b = await body(req, z.object({ status: z.enum(["successful", "failed"]), provider_reference: z.string().min(1).max(100), fee_collected: z.boolean().default(false) }).strict());
      if (b instanceof Response) return b;
      if (!UUID.test(seg[2]!)) return err(422, "invalid_transaction_id");
      const { data: tx, error: lookupError } = await sb.from("rails_transactions").select("*").eq("id", seg[2]!).in("kind", ["wallet_transfer", "wallet_withdrawal"]).maybeSingle();
      if (lookupError) return err(503, "transaction_store_unavailable");
      if (!tx) return err(404, "not_found");
      if (tx.kind === "wallet_withdrawal") {
        // A wallet payout the bank never answered for: the owner says what really happened, once.
        const { data: closed, error: closeError } = await sb.rpc("rails_close_wallet_withdrawal", { p_tx: tx.id, p_status: b.status });
        if (closeError || !closed) return err(503, "wallet_settlement_unavailable");
        return json({ transaction: closed });
      }
      const { data: result, error } = await sb.rpc("rails_close_wallet_transfer", { p_partner: tx.partner_id, p_tx: tx.id, p_status: b.status, p_provider_ref: b.provider_reference, p_collected: b.fee_collected });
      if (error || !result?.transaction) return err(503, "wallet_settlement_unavailable");
      try { await (await import("./wallet.server")).drainWalletEvents(2, tx.partner_id); } catch { /* queued */ }
      return json({ transaction: result.transaction });
    }
    // Payments that were reserved and never confirmed: the list, and the owner's one decision by hand (nothing was sent).
    if (seg[1] === "sends") return (await import("./pre-send.server")).adminSends(req, m, seg, sendDeps(sb));
    if (m === "PATCH" && at("admin", "card-loads", "*")) {
      const b = await body(req, z.object({ status: z.enum(["successful", "failed"]) }).strict());
      if (b instanceof Response) return b;
      if (!UUID.test(seg[2]!)) return err(422, "invalid_transaction_id");
      return (await import("./card-float.server")).settleFloatLoad(sb, seg[2]!, b.status, { json, err });
    }
    // Switches a business to float cards: its company float (made once) and its price per card.
    if (m === "POST" && at("admin", "partners", "*", "card-float")) {
      const b = await body(req, z.object({ card_price: z.string().regex(/^\d+(\.\d{1,2})?$/, "naira, e.g. \"200.00\"") }).strict());
      if (b instanceof Response) return b;
      if (!UUID.test(seg[2]!)) return err(422, "invalid_partner_id");
      const { data: floatId, error } = await sb.rpc("quarter_enable_card_float", { p_partner: seg[2]!, p_card_price: Number(b.card_price) });
      if (error || !floatId) return err(error?.message?.includes("not found") ? 404 : 500, "card_float_failed");
      resetPricingCache();
      return json({ partner_id: seg[2], card_funding: "float", float_customer_id: floatId, card_price: b.card_price });
    }
    if (m === "POST" && at("admin", "partners")) {
      const b = await body(req, PartnerZ.extend({ mode: z.enum(["test", "live"]).default("test") }));
      if (b instanceof Response) return b;
      const webhook_secret = randomToken("whsec_", 32);
      const { data: p, error } = await sb.from("rails_partners").insert({
        name: b.name, revenue_share_pct: b.revenue_share_pct, fee_schedule: b.fee_schedule ?? {}, webhook_url: b.webhook_url ?? null, webhook_secret,
        ...(b.support_agent_id != null ? { support_agent_id: b.support_agent_id } : {}), ...(b.brand_color != null ? { brand_color: b.brand_color } : {}),
        ...(b.embed_origins ? { embed_origins: b.embed_origins } : {}),
      }).select("id, name, revenue_share_pct, fee_schedule, webhook_url, support_agent_id, brand_color, embed_origins, created_at").single();
      if (error) return err(500, "db_error", error.message);
      return json({ partner: p, api_key: await issueKey(p.id, b.mode ?? "test"), webhook_secret, note: "Store the key and webhook secret now; they are not shown again." }, 201);
    }
    if (m === "GET" && at("admin", "partners")) {
      const { data } = await sb.from("rails_partners").select("id, name, status, revenue_share_pct, fee_schedule, markups, webhook_url, level_enforcement, level_enforced_from, support_agent_id, brand_color, embed_origins, created_at").order("created_at", { ascending: false });
      return json({ data });
    }
    if (m === "PATCH" && at("admin", "partners", "*")) {
      const b = await body(req, PartnerZ.partial().extend({ status: z.enum(["active", "suspended"]).optional() }));
      if (b instanceof Response) return b;
      // "New customers only" counts from the moment it is switched on; switching it on again later does not move that moment back.
      let since: Record<string, string> = {};
      if (b.level_enforcement === "new") {
        const { data: cur } = await sb.from("rails_partners").select("level_enforcement, level_enforced_from").eq("id", seg[2]).maybeSingle();
        if (cur?.level_enforcement !== "new" || !cur.level_enforced_from) since = { level_enforced_from: new Date().toISOString() };
      }
      const { data, error } = await sb.from("rails_partners").update({ ...b, ...since, updated_at: new Date().toISOString() }).eq("id", seg[2]).select("id, name, status, revenue_share_pct, fee_schedule, webhook_url, level_enforcement, level_enforced_from, support_agent_id, brand_color, embed_origins").maybeSingle();
      if (error) return err(500, "db_error", error.message);
      return data ? json({ partner: data }) : err(404, "not_found");
    }
    if (m === "POST" && at("admin", "partners", "*", "keys")) {
      const b = await body(req, z.object({ mode: z.enum(["test", "live"]).default("test") }));
      if (b instanceof Response) return b;
      const { data } = await sb.from("rails_partners").select("id").eq("id", seg[2]).maybeSingle();
      if (!data) return err(404, "not_found");
      const api_key = await issueKey(data.id, b.mode ?? "test");
      // The owner is told about a key Quarter made for them too, so no key appears unannounced.
      const { data: made } = await sb.from("rails_partner_keys").select("id, key_prefix, mode").eq("partner_id", data.id).eq("key_prefix", api_key.slice(0, 12)).order("created_at", { ascending: false }).limit(1);
      await (await import("./owner-notice.server")).emailKeyChange(sb, data.id, "created", made?.[0] ?? null);
      return json({ api_key }, 201);
    }
    // The platform's fee rules: every fee, share and margin, one rule per operation. A change applies within a minute.
    if (m === "GET" && at("admin", "fees")) {
      resetPricingCache();
      const schedule = await platformSchedule(sb);
      return json({ schedule: Object.fromEntries(OPERATIONS.map((op) => [op, ruleFor(op, schedule)])) });
    }
    if (m === "PUT" && at("admin", "fees", "*")) {
      const op = seg[2]!;
      if (!(OPERATIONS as readonly string[]).includes(op)) return err(404, "unknown_operation");
      const b = await body(req, FeeRuleZ.strict());
      if (b instanceof Response) return b;
      const { error } = await sb.from("rails_fee_defaults").upsert({ operation: op, rule: b, updated_at: new Date().toISOString() }, { onConflict: "operation" });
      if (error) return err(500, "db_error", error.message);
      resetPricingCache();
      return json({ operation: op, rule: b });
    }
    const levelAdmin = await handleLevelAdmin(req, m, seg, levelDeps);
    if (levelAdmin) return levelAdmin;
    const checks = await (await import("./verification.server")).handleVerificationAdmin(req, m, seg, verifyDeps);
    if (checks) return checks;
    const creditAdmin = await handleCreditAdmin(req, m, seg, walletDeps);
    if (creditAdmin) return creditAdmin;
    const walletAdmin = await handleWalletAdmin(req, m, seg, walletDeps);
    if (walletAdmin) return walletAdmin;
    // Fallback naira per dollar for USD cards, used only when Maplerad's live rate is unavailable. GET also shows the rates in force.
    if (at("admin", "rates", "usd") && (m === "GET" || m === "PUT")) {
      const { USD_RATE_KEY, usdRate, usdFx } = await import("./usd-cards.server");
      if (m === "PUT") {
        const b = await body(req, UsdRateInput);
        if (b instanceof Response) return b;
        if (toUnits(b.rate) <= 0n) return err(422, "invalid_rate");
        const { error } = await sb.from("system_settings").upsert({ key: USD_RATE_KEY, value: { rate: b.rate }, description: "Rails: fallback naira per US dollar for USD cards", updated_at: new Date().toISOString() }, { onConflict: "key" });
        if (error) return err(500, "db_error", error.message);
      }
      const load = await usdFx(sb, "buy");
      return json({ currency_pair: "USD/NGN", rate: await usdRate(sb), spread_bps: usdSpreadBps("buy", await platformSchedule(sb)), load, withdrawal: null, withdrawals_supported: false });
    }
    if (m === "GET" && at("admin", "statement")) {
      const u = new URL(req.url);
      // Summed in the database by the one earnings rule, so the totals match what each business sees and can cash out.
      const { data, error } = await sb.rpc("rails_admin_statement", { p_from: isoDate(u.searchParams.get("from")), p_to: isoDate(u.searchParams.get("to")) });
      if (error) return err(503, "statement_unavailable");
      return json({ data: (Array.isArray(data) ? data : []).map(adminStatementLine), complete: true });
    }
    if (seg[1] === "connect") return (await import("./connect.server")).adminConnect(req, m, seg);
    if (seg[1] === "crypto-orders") return (await import("./crypto-orders.server")).adminCryptoOrders(req, m, seg, cryptoDeps);
    if (seg[1] === "crypto-sales") return (await import("./crypto-ramp.server")).adminCryptoSales(req, m, seg, rampDeps);
    if (m === "GET" && at("admin", "card-settlement")) return (await import("./card-float.server")).cardSettlement({ json, err });
    return err(404, "not_found");
  }

  // ───── partner endpoints ─────
  const p = actor ?? await partnerFromKey(req);
  if (p instanceof Response) return p;
  if (p.key) {
    const { key, ...known } = p;
    const gate = await keyGate(req, m, seg, key);
    if (gate instanceof Response) return gate;
    if (gate) {
      // The amount is set aside first; only a refusal given on the spot gives it back.
      const res = await route(req, path, known);
      if (refusedOnTheSpot(res.status)) await gate.release();
      return res;
    }
  }
  const sb = await db();

  // A business still in test mode can look around but cannot reach a bank, a card or anyone's money.
  if (p.status !== "active") {
    // Its first calls (a customer, then the hosted page) are answered with test data kept apart from real customers.
    const tried = await (await import("./sandbox.server")).handleSandbox(req, m, seg, p, { json, err, body: body as import("./sandbox.server").SandboxDeps["body"], db, origin: embedOrigin, forward: forwardToPartner });
    if (tried) return tried;
    if (!testRouteAllowed(m, seg)) return err(403, "approval_required", (await import("./sandbox")).TEST_REFUSAL);
  }

  if (seg[0] === "links" || seg[0] === "connect") return (await import("./connect.server")).handleConnect(req, m, seg, p);
  if (seg[0] === "collections") {
    const { handleCollections } = await import("./collections.server");
    return handleCollections(req, seg, p.id);
  }

  // A pooled customer's money is in the platform's own bank account: only its allow-listed routes go further.
  const refused = await pooledGuard(req, m, seg, p);
  if (refused) return refused;
  const held = await heldGuard(req, m, seg, p);
  if (held) return held;
  if (m === "POST" && seg[0] === "transfers" && seg[1] === "wallet") return (await import("./wallet.server")).handleCustomerTransfers(req, seg, p, { transfer: transferOutcome, forward: forwardToPartner });
  if (m === "POST" && seg[0] === "customers" && seg.length === 3 && seg[2] === "bank-account") {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    return (await import("./wallet-account.server")).openWalletBankAccount(req, p, c, publicCustomer, transferOutcome);
  }
  if (m === "GET" && seg[0] === "customers" && seg.length === 4 && seg[2] === "wallet" && seg[3] === "balance") {
    const c = await customerOf(p, seg[1]!);
    if (!c || isPooled(c)) return err(404, "not_found");
    return (await import("./wallet.server")).readWallet(c);
  }
  if (m === "POST" && seg[0] === "customers" && seg.length === 4 && seg[2] === "wallet" && seg[3] === "transfer-to-bank") {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    return (await import("./wallet.server")).moveWalletToOwnAccount(req, p, c, { transfer: transferOutcome, forward: forwardToPartner });
  }

  // A wallet pays out only to a bank account in its owner's own name: the bank's name for it is read on every request.
  if (m === "POST" && seg[0] === "customers" && seg[2] === "wallet" && seg[3] === "withdraw" && (seg.length === 4 || (seg.length === 5 && seg[4] === "resolve"))) {
    const c = await customerOf(p, seg[1]!);
    if (!c || isPooled(c)) return err(404, "not_found");
    const w = await import("./wallet.server"), deps = { transfer: transferOutcome, resolve: resolveBankAccount, send: sendBankOutcome };
    return seg.length === 5 ? w.checkOwnBank(req, p, c, deps) : w.withdrawToOwnBank(req, p, c, deps);
  }

  // ───── A customer's conversation with the business's own team: words only, never money. ─────
  if (seg[0] === "customers" && seg[2] === "support" && (seg.length === 3 || seg.length === 4)) {
    const c = await customerOf(p, seg[1]!);
    if (!c || isPooled(c)) return err(404, "not_found");
    const answered = await (await import("./support.server")).handleSupport(req, m, seg, p, c, { json, err, body }, sb);
    if (answered) return answered;
  }

  // ───── Customer levels: the ladder and one customer's level. ─────
  const levels = await handleLevels(m, seg, p, (id) => customerOf(p, id), levelDeps);
  if (levels) return levels;

  if (m === "GET" && at("fees")) {
    const schedule = Object.fromEntries(OPERATIONS.map((op) => [op, ruleFor(op, p.fee_schedule)]));
    return json({ revenue_share_pct: p.revenue_share_pct, schedule });
  }

  // Buying crypto with naira: pay first, the coins follow (at once, or within minutes when the platform is short).
  if (seg[0] === "customers" && seg[2] === "crypto" && (seg[3] === "buy" || seg[3] === "orders")) return (await import("./crypto-orders.server")).handleCryptoOrders(req, m, seg, p, cryptoDeps);
  // Selling crypto for naira: the coins move first, the naira follows (at once, or as soon as it is there). Never failed once the coins are taken.
  if (seg[0] === "customers" && seg[2] === "crypto" && seg[3] === "auto-convert" && seg.length === 4) return (await import("./crypto-ramp.server")).handleAutoConvert(req, m, seg, p, rampDeps);
  if (seg[0] === "customers" && seg[2] === "crypto" && (seg[3] === "sell" || seg[3] === "sales")) return (await import("./crypto-ramp.server")).handleCryptoSales(req, m, seg, p, rampDeps);
  // Crypto payment requests: one address for one payment, matched to the business's own reference.
  if (seg[0] === "crypto" && seg[1] === "checkouts") return (await import("./crypto-ramp.server")).handleCryptoCheckouts(req, m, seg, p, rampDeps);

  // Money from abroad: a request is a crypto payment request settled to naira, with a link a sender abroad can pay.
  if (seg[0] === "customers" && seg[2] === "remit") return (await import("./remit.server")).handleRemit(req, m, seg, p, rampDeps);
  // The business's own view of money from abroad and money sent abroad. Read only.
  if (seg[0] === "remit") return (await import("./remit.server")).handleRemitDesk(req, m, seg, p, { json, err, db });

  // Thrift groups: members, turns and each round's payment, which is an ordinary in-app transfer.
  if (seg[0] === "thrift" && seg[1] === "groups") return (await import("./thrift.server")).handleThriftDesk(req, m, seg, p, { json, err, db });
  // Target savings: money set aside in the customer's own account until a day they choose.
  if (seg[0] === "savings" && seg[1] === "goals") return (await import("./savings.server")).handleSavingsDesk(req, m, seg, p, { json, err, db });
  if (seg[0] === "customers" && seg[2] === "savings") return (await import("./savings.server")).handleSavings(req, m, seg, p, { json, err, db, customerOf: (id: string) => customerOf(p, id), record: (row: any) => record(p, row), transfer: transferOutcome });
  if (seg[0] === "customers" && seg[2] === "thrift") return (await import("./thrift.server")).handleThrift(req, m, seg, p, { json, err, db, customerOf: (id: string) => customerOf(p, id), transfer: transferOutcome, forward: forwardToPartner });
  // Rewards: the business's pool and rules, and a customer's rewards, invite and move to their balance.
  const rewards = await (await import("./rewards.server")).handleRewards(req, m, seg, p, rewardDeps);
  if (rewards) return rewards;

  const wallet = await handlePartnerWallet(req, m, seg, p, walletDeps);
  if (wallet) return wallet;

  if (m === "GET" && at("statement")) {
    const u = new URL(req.url);
    const from = u.searchParams.get("from"), to = u.searchParams.get("to");
    if ((from && !isoDate(from)) || (to && !isoDate(to))) return err(422, "invalid_date", "from and to are dates, e.g. 2026-12-01T00:00:00Z.");
    // Summed in the database by the same rule as the cash-out balance, so the two always agree.
    const { data, error } = await sb.rpc("rails_partner_earnings", { p_partner: p.id, p_from: isoDate(from), p_to: isoDate(to) });
    if (error) return err(503, "statement_unavailable");
    const lines = (Array.isArray(data) ? data : []).map(statementLine);
    return json({ revenue_share_pct: p.revenue_share_pct, data: lines, totals: statementTotals(lines) });
  }

  if (m === "GET" && at("transactions", "*")) {
    if (!UUID.test(seg[1]!)) return err(422, "invalid_transaction_id");
    const { data: transaction, error } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("id", seg[1]!).maybeSingle();
    return error ? err(503, "transaction_store_unavailable") : transaction ? json({ transaction: publicCardLedgerTransaction(transaction) }) : err(404, "transaction_not_found");
  }
  if (m === "GET" && at("transactions")) {
    const u = new URL(req.url);
    const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 50) || 50));
    let q = sb.from("rails_transactions").select("id, customer_id, kind, provider, currency, amount, fee, partner_share, status, provider_ref, created_at, details").eq("partner_id", p.id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit);
    const customer = u.searchParams.get("customer_id");
    if (customer) { if (!UUID.test(customer)) return err(422, "invalid_customer"); q = q.eq("customer_id", customer); }
    // Optional filters: one or more kinds (comma-separated), a status, dates, and where the last page ended.
    const kinds = (u.searchParams.get("kind") ?? "").split(",").filter((k) => (OPERATIONS as readonly string[]).includes(k));
    if (u.searchParams.get("kind") && kinds.length === 0) return err(422, "invalid_kind");
    if (kinds.length) q = q.in("kind", kinds);
    const status = u.searchParams.get("status");
    if (status) { if (!["successful", "pending", "failed"].includes(status)) return err(422, "invalid_status"); q = q.eq("status", status); }
    const from = u.searchParams.get("from"), to = u.searchParams.get("to"), before = u.searchParams.get("before");
    if ((from && !isoDate(from)) || (to && !isoDate(to))) return err(422, "invalid_date", "from and to are dates, e.g. 2026-12-01T00:00:00Z.");
    if (from) q = q.gte("created_at", isoDate(from));
    if (to) q = q.lt("created_at", isoDate(to));
    if (before) {
      const cur = activityCursor(before);
      if (!cur) return err(422, "invalid_cursor");
      q = q.or(`created_at.lt."${cur.at}",and(created_at.eq."${cur.at}",id.lt.${cur.id})`);
    }
    // One payment by its reference: the transaction id, or the key the business sent with it.
    const reference = u.searchParams.get("reference");
    if (reference) {
      if (!/^[A-Za-z0-9._:-]{4,100}$/.test(reference)) return err(422, "invalid_reference");
      q = UUID.test(reference) ? q.or(`id.eq.${reference},idempotency_key.eq.${reference}`) : q.eq("idempotency_key", reference);
    }
    const { data, error } = await q;
    if (error) return err(503, "transactions_unavailable");
    // `expand=customer` adds who each payment belongs to (name and the business's own id for them), read in one go.
    const people = new Map<string, { id: string; name: string; external_ref: string | null }>();
    if (u.searchParams.get("expand") === "customer") {
      const ids = [...new Set((data ?? []).map((t: any) => t.customer_id).filter(Boolean))];
      const { data: cs, error: failed } = ids.length ? await sb.from("rails_customers").select("id, first_name, last_name, company_name, external_ref").eq("partner_id", p.id).in("id", ids) : { data: [], error: null };
      if (failed) return err(503, "transactions_unavailable");
      for (const c of cs ?? []) people.set(c.id, { id: c.id, name: c.company_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || "", external_ref: c.external_ref ?? null });
    }
    const expand = u.searchParams.get("expand") === "customer";
    const rows = (data ?? []).map(({ details, ...t }: any) => {
      const publicRow = t.kind === "card_purchase" ? publicCardLedgerTransaction({ ...t, details }) : t.kind === "card_withdrawal" ? publicCardLedgerTransaction(t) : t;
      return { ...publicRow, ...earnedOf({ ...t, details }), ...(expand ? { customer: people.get(t.customer_id) ?? null } : {}) };
    });
    const last = rows.length === limit ? rows[rows.length - 1] : null;
    return json({ data: rows, next: last ? `${last.created_at}|${last.id}` : null });
  }

  // The partner's own customers, newest first, a page at a time; `q` searches names, email, phone, company and the partner's own id for them.
  if (m === "GET" && at("customers")) {
    const u = new URL(req.url);
    const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 25) || 25));
    const offset = Math.max(0, Math.floor(Number(u.searchParams.get("offset") ?? 0)) || 0);
    let q = sb.from("rails_customers").select("*", { count: "exact" }).eq("partner_id", p.id).order("created_at", { ascending: false }).order("id", { ascending: true }).range(offset, offset + limit - 1);
    // `level` narrows the list to one customer level (0–3), as last worked out for each person.
    const level = u.searchParams.get("level");
    if (level !== null && level !== "") {
      if (!/^[0-3]$/.test(level)) return err(422, "invalid_level");
      q = (level === "0" ? q.or("kyc_level.eq.0,kyc_level.is.null") : q.eq("kyc_level", Number(level))).or("account_type.is.null,account_type.neq.business");
    }
    const term = customerSearchTerm(u.searchParams.get("q"));
    if (term) q = q.or(["first_name", "last_name", "email", "phone", "company_name", "external_ref"].map((c) => `${c}.ilike.%${term}%`).join(","));
    const { data, count, error } = await q;
    if (error) return err(503, "customer_store_unavailable");
    return json({ data: (data ?? []).map(publicCustomer), total: count ?? null, limit, offset });
  }

  // Customers: banking first. Crypto (Quidax) opens only when enable_crypto is true or later via /crypto/activate.
  if (m === "POST" && at("customers")) {
    const b = await body(req, CustomerInput);
    if (b instanceof Response) return b;
    const identity = customerIdentity(b);
    if (identity && b.identity_id) {
      const { data: session, error } = await sb.from("rails_identity_sessions").select("partner_id, identity_type, number_hash").eq("identity_id", b.identity_id).maybeSingle();
      if (error) return err(503, "identity_store_unavailable");
      // Historical BVN references remain usable for account creation only; never for personal-record reads.
      if (!session && identity.type !== "BVN") return err(404, "identity_not_found", "Initiate a new identity check through Rails first.");
      if (session && (session.partner_id !== p.id || session.identity_type !== identity.type || session.number_hash !== await sha256Hex(`${identity.type}:${identity.number}`))) return err(422, "identity_mismatch");
    }
    const { data: existing } = await sb.from("rails_customers").select("*").eq("partner_id", p.id).eq("external_ref", b.external_ref).maybeSingle();
    if (existing) return json({ customer: publicCustomer(existing), replayed: true });
    if (b.account_type !== "business") {
      const { customerTrialRefusal } = await import("./trial.server");
      const trialRefusal = await customerTrialRefusal(sb, p.id);
      if (trialRefusal) return err(trialRefusal === "trial_unavailable" ? 503 : 403, trialRefusal, trialRefusal === "trial_expired" ? "The product preview has ended. Its owner can reactivate it from Quarter." : trialRefusal === "preview_full" ? "This product preview has reached ten customer accounts." : "Preview access could not be checked. Try again shortly.");
    }
    // When levels block for this partner, a new person gets only what their starting level allows: 1 if the bank
    // opens their account, 0 otherwise. Checked before any provider is called.
    const person = b.account_type !== "business";
    const willBank = person && Boolean(identity && b.identity_id && b.otp);
    if (willBank) { const no = await signupRefusal(sb, p, 1, "bank_account", levelDeps); if (no) return no; }
    if (person && b.enable_crypto) { const no = await signupRefusal(sb, p, willBank ? 1 : 0, "crypto", levelDeps); if (no) return no; }
    const errors: Record<string, unknown> = {};
    let sh: any = null;
    if (b.account_type === "business") {
      // Corporate sub-account: a director verified through Rails (vID) + the company's RC/BN number.
      const { data: session, error: se } = await sb.from("rails_identity_sessions").select("partner_id, verified_at").eq("identity_id", b.identity_id!).maybeSingle();
      if (se) return err(503, "identity_store_unavailable");
      if (!session || session.partner_id !== p.id) return err(404, "identity_not_found", "Verify a director through Rails first.");
      if (!session.verified_at) return err(422, "director_not_verified", "Complete /identity/validate for the director before opening a business account.");
      const r = await safeHaven("POST", "/accounts/v2/subaccount", {
        phoneNumber: b.phone, emailAddress: b.email, externalReference: `${p.id.slice(0, 8)}-${b.external_ref}`,
        identityType: "vID", identityId: b.identity_id, companyRegistrationNumber: registrationDigits(b.business!.registration_number), autoSweep: false,
      });
      const okBody = r.ok && !(r.data?.statusCode && r.data.statusCode >= 400);
      if (okBody) sh = r.data?.data ?? r.data; else errors["safehaven"] = r.data?.message ?? r.status;
    } else if (identity && b.identity_id && b.otp) {
      const r = await safeHaven("POST", "/accounts/v2/subaccount", {
        phoneNumber: b.phone, emailAddress: b.email, externalReference: `${p.id.slice(0, 8)}-${b.external_ref}`,
        identityType: identity.type, identityNumber: identity.number, identityId: b.identity_id, otp: b.otp, autoSweep: false,
      });
      // Safe Haven can answer HTTP 201 with a 400 statusCode in the body; that is a refusal, not an account.
      if (r.ok && !(r.data?.statusCode && r.data.statusCode >= 400)) sh = r.data?.data ?? r.data; else errors["safehaven"] = r.data?.message ?? r.status;
    } else errors["safehaven"] = "skipped: BVN or NIN, identity_id and otp are needed to open the bank account";
    if (sh && person && b.identity_id) await chargeLookup(sb, p, b.identity_id);
    if (b.require_bank && !sh) return json({ error: "bank_account_not_opened", message: typeof errors["safehaven"] === "string" ? errors["safehaven"].slice(0, 200) : "The bank did not open the account." }, 422);
    // Crypto opens after the bank step, so a person whose bank account did not open is judged at level 0.
    let cryptoAllowed = Boolean(b.enable_crypto);
    if (cryptoAllowed && person && willBank && !sh && (await signupRefusal(sb, p, 0, "crypto", levelDeps))) {
      cryptoAllowed = false;
      errors["quidax"] = "skipped: the bank account did not open, so crypto can be activated once it does";
    }
    const qx = cryptoAllowed
      ? await quidax("POST", "/users", { email: b.email, first_name: b.first_name, last_name: b.last_name, phone_number: b.phone })
      : null;
    if (qx && !qx.ok) errors["quidax"] = qx.data?.message ?? qx.status;
    const { data: c, error } = await sb.from("rails_customers").insert({
      partner_id: p.id, external_ref: b.external_ref, first_name: b.first_name, last_name: b.last_name, email: b.email, phone: b.phone, country: b.country,
      quidax_user_id: qx?.ok ? (qx.data?.data?.id ?? null) : null,
      safehaven_account_id: sh?._id ?? sh?.id ?? null, safehaven_account_number: sh?.accountNumber ?? null,
      status: person && !sh ? "active" : customerStatus(Boolean(sh), Boolean(b.enable_crypto), Boolean(qx?.ok)), provider_errors: errors,
      account_type: b.account_type, company_name: b.business?.company_name ?? null,
      registration_number: b.business ? registrationDigits(b.business.registration_number) : null,
      kyc_level: b.account_type !== "business" && sh ? 1 : 0, // a bank account means the bank confirmed the BVN or NIN
    }).select("*").single();
    if (error) return err(500, "db_error", error.message);
    // Quarter's own record: whose number this is, and whether the bank confirmed it by opening the account.
    if (b.identity_id) await recordCheckOutcome(sb, { partner_id: p.id, identity_id: b.identity_id, kind: identity?.type, number: identity?.number, customer_id: c.id, verified: person && Boolean(sh) });
    return json({ customer: publicCustomer(c) }, 201);
  }

  // The bank runs the consent flow. The number is kept sealed in Quarter's own record (identity-vault) before the
  // bank is asked; the session row keeps only ownership, type and a hash, and a code is never kept anywhere.
  if (m === "POST" && at("identity", "verify")) {
    const b = await body(req, VerifyIdentity);
    if (b instanceof Response) return b;
    if (!process.env["SAFEHAVEN_DEBIT_ACCOUNT"]) return err(503, "identity_not_configured");
    const kept = await keepIdentity(sb, { partner_id: p.id, kind: b.type, number: b.number });
    if (!kept) return err(503, "identity_store_unavailable", "This number could not be recorded, so nothing was checked and nothing was charged. Try again in a moment.");
    const r = await safeHaven("POST", "/identity/v2", {
      type: providerIdentityType(b.type), number: b.number, debitAccountNumber: process.env["SAFEHAVEN_DEBIT_ACCOUNT"], async: false,
      ...(b.otp ? { otp: b.otp } : {}), ...(b.verifier_id ? { verifierId: b.verifier_id } : {}),
    });
    // Recorded so a refused check can be explained later; never the number, the code or the bank's raw answer.
    const notStarted = (bodyStatus: number | null, note: string) => console.warn("[rails] identity check not started", JSON.stringify({ partner: p.id, type: b.type, http: r.status, body_status: bodyStatus, note }));
    if (!r.ok) {
      notStarted(null, typeof r.data?.message === "string" ? r.data.message.replace(/\d{6,}/g, "[number]").replace(/\S+@\S+/g, "[email]").slice(0, 200) : "");
      return json({ error: "identity_verification_failed", provider: "safehaven", provider_status: r.status, message: "Safe Haven could not initiate this identity check.", success: false }, r.status === 503 ? 503 : r.status >= 400 && r.status < 500 ? 422 : 502);
    }
    // The bank can answer 200/201 and still refuse in the body, so the body decides.
    const refusal = identityRefusal(r.data);
    if (refusal) {
      notStarted(refusal.provider_status, refusal.note);
      return json({ error: refusal.error, provider: "safehaven", provider_status: refusal.provider_status, message: refusal.message, success: false }, refusal.status);
    }
    const id = r.data.data._id as string;
    await attachCheck(sb, kept, id);
    const instant = b.type === "VNIN" || b.type === "BVN_USSD" ? identityResult(r.data, b.type).success : false;
    const { error } = await sb.from("rails_identity_sessions").insert({ identity_id: id, partner_id: p.id, identity_type: b.type, number_hash: await sha256Hex(`${b.type}:${b.number}`), ...(instant ? { verified_at: new Date().toISOString() } : {}) });
    if (error) return err(503, "identity_store_unavailable", "Identity initiation could not be recorded. Do not automatically retry a billable verification.");
    // A check that needs no code is finished here, so it is charged here.
    if (instant) { await chargeLookup(sb, p, id); await recordCheckOutcome(sb, { partner_id: p.id, identity_id: id, verified: true, details: identityResult(r.data, b.type).data }); }
    return json({ identity_id: id, status: r.data?.data?.status ?? null, identity_type: b.type,
      requires_validation: b.type === "BVN" || b.type === "NIN",
      ...(b.type === "VNIN" || b.type === "BVN_USSD" ? identityResult(r.data, b.type) : {}),
    });
  }

  if (m === "POST" && at("identity", "validate")) {
    const b = await body(req, ValidateIdentity);
    if (b instanceof Response) return b;
    const { data: session, error } = await sb.from("rails_identity_sessions").select("identity_type").eq("partner_id", p.id).eq("identity_id", b.identity_id).maybeSingle();
    if (error) return err(503, "identity_store_unavailable");
    if (!session) return err(404, "identity_not_found", "Initiate a new identity check through Rails first.");
    if (session.identity_type !== "BVN" && session.identity_type !== "NIN") return err(422, "validation_not_required", "VNIN and BVN_USSD complete consent during initiation.");
    const r = await safeHaven("POST", "/identity/v2/validate", { identityId: b.identity_id, type: session.identity_type, otp: b.otp });
    if (!r.ok) return json({ error: "identity_validation_failed", provider: "safehaven", provider_status: r.status, message: "Safe Haven could not validate this code. Check the code and identity reference.", success: false }, r.status === 503 ? 503 : r.status >= 400 && r.status < 500 ? 422 : 502);
    const result = identityResult(r.data, session.identity_type);
    if (result.success) {
      await sb.from("rails_identity_sessions").update({ verified_at: new Date().toISOString() }).eq("identity_id", b.identity_id).eq("partner_id", p.id);
      await chargeLookup(sb, p, b.identity_id);
      await recordCheckOutcome(sb, { partner_id: p.id, identity_id: b.identity_id, verified: true, details: result.data });
    }
    return json({ ...result, identity_id: b.identity_id }, result.success ? 200 : result.status === "pending" ? 202 : 422);
  }

  // Opt-in crypto: opens the customer's Quidax sub-account on demand. Idempotent.
  if (m === "POST" && at("customers", "*", "crypto", "activate")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    if (c.quidax_user_id) return json({ customer: publicCustomer(c), replayed: true });
    { const no = await levelRefusal(sb, p, c, "crypto", levelDeps); if (no) return no; }
    const qx = await quidax("POST", "/users", { email: c.email, first_name: c.first_name, last_name: c.last_name, phone_number: c.phone });
    const errors = { ...(c.provider_errors ?? {}) } as Record<string, unknown>;
    if (!qx.ok) {
      errors["quidax"] = qx.data?.message ?? qx.status;
      await sb.from("rails_customers").update({ provider_errors: errors }).eq("id", c.id);
      return providerFail("quidax", qx);
    }
    delete errors["quidax"];
    const { data: u, error } = await sb.from("rails_customers").update({
      quidax_user_id: qx.data?.data?.id ?? null, provider_errors: errors,
      status: customerStatus(Boolean(c.safehaven_account_number), true, true),
    }).eq("id", c.id).select("*").single();
    if (error) return err(500, "db_error", error.message);
    return json({ customer: publicCustomer(u) }, 201);
  }

  // Live NGN balance of the customer's Safe Haven account (includes deposits made outside Rails).
  if (m === "GET" && at("customers", "*", "balance")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    if (isPooled(c)) {
      // Ledger balance only: verified collections minus card loads. The platform account itself is never shown.
      const left = await (await import("./usd-cards.server")).pooledBalance(sb, c.id);
      return left === null ? err(503, "balance_unavailable") : json({ customer_id: c.id, balance: publicPooledBalance(left) });
    }
    if (fundingOf(c) === "wallet") return (await import("./wallet.server")).readWallet(c);
    if (!c.safehaven_account_id) return err(409, "customer_has_no_bank_account");
    const r = await safeHaven("GET", `/accounts/${encodeURIComponent(c.safehaven_account_id)}`);
    if (!r.ok || !r.data?.data) return providerFail("safehaven", r);
    // What is set aside in savings is not spendable, so it is not counted as available.
    return json({ customer_id: c.id, balance: publicBalance(r.data.data, c.savings_locked) });
  }

  // Bank statement straight from Safe Haven: every credit, debit and fee on the account.
  if (m === "GET" && at("customers", "*", "statement")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    if (fundingOf(c) === "wallet") {
      const u = new URL(req.url), limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 25) || 25));
      const page = Math.max(0, Math.floor(Number(u.searchParams.get("page") ?? 0)) || 0);
      const { data, error, count } = await sb.from("rails_transactions").select("id,kind,amount,fee,status,created_at,details", { count: "exact" }).eq("partner_id", p.id).eq("customer_id", c.id).eq("details->>funding", "wallet").order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * limit, (page + 1) * limit - 1);
      return error ? err(503, "statement_unavailable") : json({ customer_id: c.id, data, pagination: { page, limit, total: count } });
    }
    if (!c.safehaven_account_id) return err(409, "customer_has_no_bank_account");
    const u = new URL(req.url);
    const page = Math.max(0, Math.floor(Number(u.searchParams.get("page") ?? 0)) || 0);
    const limit = Math.min(100, Math.max(1, Math.floor(Number(u.searchParams.get("limit") ?? 25)) || 25));
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    for (const k of ["from", "to"]) { const v = u.searchParams.get(k); if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) qs.set(k === "from" ? "fromDate" : "toDate", v); }
    const r = await safeHaven("GET", `/accounts/${encodeURIComponent(c.safehaven_account_id)}/statement?${qs}`);
    if (!r.ok) return providerFail("safehaven", r);
    const rows = Array.isArray(r.data?.data) ? r.data.data : [];
    const pg = r.data?.pagination ?? {};
    const bills = await (await import("./banking.server")).billsForStatement(sb, p.id, c.id, rows);
    return json({ customer_id: c.id, data: publicStatement(rows, bills), pagination: { page, limit, total: Number(pg.total ?? rows.length), pages: Number(pg.pages ?? 1) } });
  }

  // ───── Identity: one hosted session per customer visit; the identity check runs inside it. ─────
  if (m === "POST" && at("sessions")) return (await import("./verification.server")).startSession(req, p, verifyDeps);
  if (m === "GET" && at("customers", "*", "verification")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    return (await import("./verification.server")).readVerification(c, verifyDeps);
  }

  // ───── USD accounts (Maplerad): a US account in the customer's own name, approved after an identity check. ─────
  if (seg[0] === "customers" && seg[1] && seg[2] === "usd-account") {
    if (blocksProduct(p, "usd_account")) return err(403, "usd_account_not_available_for_partner");
    const c = await customerOf(p, seg[1]);
    if (!c) return err(404, "not_found");
    if (m === "POST" && seg.length === 3) { const no = await levelRefusal(sb, p, c, "usd_account", levelDeps); if (no) return no; }
    return (await import("./usd-accounts.server")).usdAccountRoute(req, m, seg, p, c, usdDeps);
  }

  // ───── Cards (Sudo, NGN virtual). Cardholder first, then cards. ─────
  if (m === "POST" && at("customers", "*", "cardholder")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    if (c.sudo_customer_id) return json({ cardholder_id: c.sudo_customer_id, replayed: true });
    if (!sudoConfigured()) return err(503, "cards_not_configured");
    const b = await body(req, CardholderInput);
    if (b instanceof Response) return b;
    const r = await sudo("POST", "/customers", sudoCardholderPayload(c, b));
    const id = r.data?.data?._id;
    if (!r.ok || !id) {
      // Recorded so a refusal can be explained later: statuses and the provider's words, never the request or the raw answer.
      const f = sudoFailure(r);
      console.warn("[rails] cardholder not created", JSON.stringify({ partner: p.id, customer: c.id, http: f.http, body_status: f.body_status, note: f.note }));
      return err(r.status === 403 ? 503 : 422, "cardholder_failed", f.message ?? "The cardholder could not be created.");
    }
    await sb.from("rails_customers").update({ sudo_customer_id: id }).eq("id", c.id);
    return json({ cardholder_id: id, status: r.data.data.status ?? "active" }, 201);
  }

  if (m === "POST" && at("customers", "*", "cards")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    // USD cards are company cards from Maplerad: no cardholder step, paid in naira at the set rate.
    let peek: any = null;
    try { peek = await req.clone().json(); } catch { /* reported by the schema below */ }
    if (typeof peek?.currency === "string" && peek.currency.toUpperCase() === "USD") {
      // A wallet's own rule decides first, whatever the business's level switch says: a starter has no dollar card.
      const no = (await walletRefusal(sb, c, "usd_card", levelDeps)) ?? (await levelRefusal(sb, p, c, "usd_card", levelDeps));
      return no ?? (await import("./usd-cards.server")).issueUsdCard(req, p, c, usdDeps);
    }
    if (isPooled(c)) return err(403, "not_available_for_pooled_account", POOLED_REFUSAL);
    if (!c.sudo_customer_id) return err(409, "cardholder_required", "Create the cardholder first: POST /customers/{id}/cardholder");
    // A float business's customers hold no bank account with us: the card is paid for from the company float and spends what is loaded onto it.
    if (p.card_funding === "float") {
      const no = await levelRefusal(sb, p, c, "ngn_card", levelDeps);
      return no ?? (await import("./card-float.server")).issueFloatCard(req, p, c, usdDeps);
    }
    const b = await body(req, CardInput);
    if (b instanceof Response) return b;
    const { data: prev } = await sb.from("rails_cards").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
    if (prev) { const balance = readsBalance(prev) ? await cardSpendable(sb, prev, null) : null; return json({ card: withBalance(publicCard(prev), balance), balance, replayed: true }); }
    if (!brandOffered(b.brand)) return err(422, "card_brand_unavailable", BRAND_REFUSAL);
    { const no = await levelRefusal(sb, p, c, "ngn_card", levelDeps); if (no) return no; }
    if (!c.safehaven_account_number) return err(409, "customer_has_no_bank_account");
    // A new card would spend straight from the account, past what is set aside in savings.
    if (Number(c.savings_locked) > 0) return err(409, "savings_locked", "A card spends straight from this account, and part of its balance is set aside in savings. The card can be made once the savings have opened.");
    const issueFee = computeFee("0", ruleFor("card_issuance", p.fee_schedule));
    if (issueFee > 0n && !(await hasFunds(c, issueFee))) return err(402, "insufficient_funds", `The card costs ₦${fromUnits(issueFee, 2)}.`);
    let debit = process.env["SUDO_DEBIT_ACCOUNT_ID"] ?? null;
    if (!debit) { const a = await sudo("GET", "/accounts?type=account&page=0&limit=50"); debit = a.ok ? ngnSettlementAccountId(a.data) : null; }
    if (!debit) return err(503, "cards_not_configured", "No NGN settlement account found on Sudo.");
    // The card is tied to the customer's own bank account, so it spends from that balance with nothing to load.
    let source = process.env["SUDO_FUNDING_SOURCE_ID"] ?? null;
    if (!source) { const f = await sudo("GET", "/fundingsources"); source = f.ok ? defaultFundingSourceId(f.data) : null; }
    // Recorded so a refusal can be explained later: statuses and the provider's words, never the request or the raw answer.
    const notMade = (step: "linked" | "own_balance", x: { status: number; data?: any }) => { const f = sudoFailure(x); console.warn("[rails] card not created", JSON.stringify({ partner: p.id, customer: c.id, step, http: f.http, body_status: f.body_status, note: f.note })); return f; };
    const link = { accountNumber: c.safehaven_account_number as string, bankCode: safeHavenBaseUrl().includes("sandbox") ? "999240" : "090286" };
    let r = await sudo("POST", "/cards", sudoCardPayload(c.sudo_customer_id, debit, source, b.brand, link));
    // Refused outright (no card was made): issue it with its own balance instead; the card says which kind it is.
    if (cardRefused(r)) { notMade("linked", r); r = await sudo("POST", "/cards", sudoCardPayload(c.sudo_customer_id, debit, source, b.brand)); }
    if (!r.ok || !r.data?.data?._id) { const f = notMade("own_balance", r); return err(r.status === 403 ? 503 : 422, "card_failed", f.message ?? "The card could not be created. Nothing was charged."); }
    // Which kind it is comes from the account Sudo attached, never from what was asked for.
    const funding = cardFunding(await attachedAccount(r.data.data), c.safehaven_account_number);
    const { data: row, error } = await sb.from("rails_cards").insert({ partner_id: p.id, customer_id: c.id, idempotency_key: b.idempotency_key, ...cardRecord(r.data.data), funding }).select("*").single();
    if (error) return err(500, "card_store_failed");
    // Money set aside while the card was being made pauses it at once.
    if (funding === "account") {
      const { data: locked } = await sb.rpc("rails_savings_locked", { p_customer: c.id });
      if (Number(locked) > 0 && await (await import("./savings.server")).pauseForSavings(sb, c.id)) { row.status = "inactive"; row.frozen_reason = "savings"; }
    }
    const feeCollection = await collectNgnFee(c.safehaven_account_number, issueFee, `card-${b.idempotency_key}`);
    await record(p, { kind: "card_issuance", provider: "sudo", customer_id: c.id, currency: "ngn", amount: "0", fee: issueFee, idempotency_key: `card-${b.idempotency_key}`, provider_ref: row.sudo_card_id, status: "successful", details: { card_id: row.id, fee_collection: feeCollection, funding } });
    // Read after the card's price was taken, so the figure is what the card can spend now.
    const balance = await cardSpendable(sb, row, r.data.data);
    return json({ card: withBalance(publicCard(row), balance), balance, fee: fromUnits(issueFee, 2), fee_collection: feeCollection }, 201);
  }

  if (m === "GET" && at("customers", "*", "cards")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    const u = new URL(req.url), only = cardListCurrency(u.searchParams.get("currency"));
    let q = sb.from("rails_cards").select("*").eq("partner_id", p.id).eq("customer_id", c.id);
    if (only) q = q.ilike("currency", only);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(50);
    if (error) return err(503, "cards_unavailable");
    const rows: any[] = data ?? [];
    // Each card carries what it can spend, read the same way as GET /cards/{id}; `balances=false` skips the reads.
    if (u.searchParams.get("balances") === "false") return json({ data: rows.map(publicCard) });
    const balances = await cardBalances(sb, rows);
    return json({ data: rows.map((k, i) => withBalance(publicCard(k), balances[i])) });
  }

  if (m === "GET" && at("cards", "float")) return (await import("./card-float.server")).floatSummary(sb, p, usdDeps);
  // Adding to the float by bank transfer: the float is the only customer these can name.
  if ((m === "POST" && at("cards", "float", "topups")) || (m === "GET" && at("cards", "float", "topups", "*"))) return (await import("./card-float.server")).floatTopup(req, m, seg[3] ?? null, p, usdDeps);
  if (m === "GET" && at("cards", "usd", "quote")) return (await import("./usd-cards.server")).usdQuote(req, p, usdDeps);

  if (seg[0] === "cards" && seg[1]) {
    const { data: card } = await sb.from("rails_cards").select("*").eq("partner_id", p.id).eq("id", seg[1]).maybeSingle();
    if (!card) return err(404, "not_found");
    if (card.provider === "maplerad") return (await import("./usd-cards.server")).usdCardRoute(req, m, seg, p, card, usdDeps);
    if (m === "GET" && at("cards", "*", "secure")) {
      const r = await (await import("./card-reveal.server")).revealNairaCard(sb, p.id, card);
      return "details" in r ? json(r.details) : err(r.status, r.error);
    }
    // Limits, refused payments, reports about a payment, the online sign-in step, the starting PIN by text and closing a card.
    if (seg.length > 2) { const cared = await (await import("./card-care.server")).cardCareRoute(req, m, seg, p, card, sb, usdDeps); if (cared) return cared; }
    if (m === "GET" && at("cards", "*")) {
      // Where the money sits decides whose figure is the balance, so a bank or ledger balance is read even when the card read fails.
      const early = card.funding === "prepaid" ? null : cardSpendable(sb, card, null);
      const r = await sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}`);
      if (r.ok && r.data?.data) {
        const live = cardRecord(r.data.data);
        if (live.status !== card.status) await sb.from("rails_cards").update({ status: live.status, updated_at: new Date().toISOString() }).eq("id", card.id);
        const balance = await (early ?? cardSpendable(sb, card, r.data.data));
        return json({ card: withBalance(publicCard({ ...card, status: live.status }), balance), balance, pin_changed: pinChanged(r.data.data), two_factor_enrolled: typeof r.data.data.is2FAEnrolled === "boolean" ? r.data.data.is2FAEnrolled : null });
      }
      const balance = early ? await early : null;
      return json({ card: withBalance(publicCard(card), balance), live: false, balance });
    }
    if (m === "PATCH" && at("cards", "*")) {
      const b = await body(req, CardStatusInput);
      if (b instanceof Response) return b;
      // A card that spends straight from the account stays paused while money is set aside in savings.
      const savers = card.funding === "account" && b.status === "active" ? await import("./savings.server") : null;
      if (savers) {
        const { data: locked, error: le } = await sb.rpc("rails_savings_locked", { p_customer: card.customer_id });
        if (le) return err(503, "savings_check_unavailable", "Your savings could not be checked. The card was not changed.");
        if (Number(locked) > 0) return err(409, "savings_locked", "This card spends straight from the account, and part of its balance is set aside in savings. It switches back on by itself once the savings have opened.");
      }
      const r = await sudo("PUT", `/cards/${encodeURIComponent(card.sudo_card_id)}`, { status: b.status });
      // The provider can answer 200 and still refuse in the body: the card is only called frozen or active when it really is.
      if (!sudoDone(r)) return err(422, "card_update_failed");
      // A freeze the customer or the business asked for is theirs: it is no longer released when savings open.
      let { data: row } = await sb.from("rails_cards").update({ status: b.status, ...(card.frozen_reason === "savings" ? { frozen_reason: null } : {}), updated_at: new Date().toISOString() }).eq("id", card.id).select("*").single();
      if (savers) {
        // Money set aside while the card was being switched on pauses it again.
        const { data: locked } = await sb.rpc("rails_savings_locked", { p_customer: card.customer_id });
        if (Number(locked) > 0 && await savers.pauseForSavings(sb, card.customer_id)) row = row ? { ...row, status: "inactive", frozen_reason: "savings" } : row;
      }
      const balance = row && readsBalance(row) ? await cardSpendable(sb, row, null) : null;
      return json({ card: withBalance(publicCard(row), balance), balance });
    }
    // Pre-funded top-up: customer's bank account pays amount + fee; amount funds the card, fee stays in the revenue account.
    if (m === "POST" && at("cards", "*", "topup")) {
      if (card.funding === "float") return (await import("./card-float.server")).loadFloatCard(req, p, card, usdDeps);
      // A card tied to the customer's bank account has no balance of its own to load.
      if (card.funding === "account") return err(409, "card_spends_from_account", "This card spends straight from the customer's bank account. Add money to the account instead.");
      const b = await body(req, CardTopupInput);
      if (b instanceof Response) return b;
      const prev = await replay(p, b.idempotency_key); if (prev) return prev.kind === "card_topup" ? json({ transaction: prev, replayed: true }) : err(409, "idempotency_key_reused", "This idempotency_key was used for something else.");
      const { data: c } = await sb.from("rails_customers").select("*").eq("id", card.customer_id).maybeSingle();
      if (!c?.safehaven_account_number) return err(409, "customer_has_no_bank_account");
      if (card.status !== "active") return err(409, "card_not_active");
      const settlement = process.env["SUDO_SETTLEMENT_BANK_ACCOUNT"];
      const debit = process.env["SUDO_DEBIT_ACCOUNT_ID"] ?? null;
      if (!settlement) return err(503, "cards_not_configured", "Card funding account is not set.");
      const amount = toUnits(b.amount);
      if (amount <= 0n) return err(400, "invalid_amount");
      const fee = computeFee(b.amount, ruleFor("card_topup", p.fee_schedule));
      if (!(await hasFunds(c, amount + fee))) return err(402, "insufficient_funds", `Needs ₦${fromUnits(amount + fee, 2)} including the ₦${fromUnits(fee, 2)} fee.`);
      const live = await sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}`);
      const cardAccount = live.ok ? cardAccountId(live.data?.data) : null;
      if (!cardAccount) return err(502, "card_account_unavailable");
      // Asked of Sudo again before any money moves: a card that turns out to be tied to the bank account is never loaded.
      const attached = await attachedAccount(live.data?.data);
      if (!attached) return err(502, "card_account_unavailable");
      if (cardFunding(attached, c.safehaven_account_number) === "account") {
        await sb.from("rails_cards").update({ funding: "account", updated_at: new Date().toISOString() }).eq("id", card.id);
        return err(409, "card_spends_from_account", "This card spends straight from the customer's bank account. Add money to the account instead.");
      }
      const settlementId = debit ?? (await (async () => { const a = await sudo("GET", "/accounts?type=account&page=0&limit=50"); return a.ok ? ngnSettlementAccountId(a.data) : null; })());
      if (!settlementId) return err(503, "cards_not_configured", "No NGN settlement account found on Sudo.");
      // 1) Move the top-up amount from the customer's bank account into the card settlement account.
      const moved = await transferWithinSafeHaven(c.safehaven_account_number, settlement, amount, `${b.idempotency_key}-load`, "Card top-up");
      if (!moved) return err(502, "card_topup_debit_failed", "The customer's account could not be debited. Nothing was charged.");
      // 2) Credit the card from the Sudo settlement account.
      const fund = await sudo("POST", "/accounts/transfer", { debitAccountId: settlementId, creditAccountId: cardAccount, amount: Number(fromUnits(amount, 2)), narration: "Card top-up", paymentReference: b.idempotency_key });
      // A refusal inside a 200 answer is not a funded card: the load stays pending rather than being called done.
      const funded = sudoDone(fund);
      // 3) Fee into the platform revenue account (only once the card is funded).
      const feeCollection = funded ? await collectNgnFee(c.safehaven_account_number, fee, b.idempotency_key) : "none";
      const tx = await record(p, { kind: "card_topup", provider: "sudo", customer_id: c.id, currency: "ngn", amount: b.amount, fee: funded ? fee : 0n, idempotency_key: b.idempotency_key, provider_ref: fund.data?.data?._id ?? null, status: funded ? "successful" : "pending", details: { card_id: card.id, fee_collection: feeCollection, card_funding: funded ? "funded" : "owed" } });
      return json({ transaction: tx }, funded ? 201 : 202);
    }
    // Money taken off a card. Only a company-float card holds money Quarter keeps; it goes back to the float.
    if (m === "POST" && at("cards", "*", "withdraw")) {
      if (card.funding === "float") return (await import("./card-float.server")).withdrawFloatCard(req, p, card, usdDeps);
      if (card.funding === "account") return err(409, "card_spends_from_account", "This card spends straight from the customer's bank account, so there is nothing on the card to take back.");
      return err(409, "card_withdrawal_unavailable", "Money cannot be taken off this card. Freeze it or spend what is left.");
    }
    // Purchase history, read live from Sudo (newest first) and projected to safe fields only.
    if (m === "GET" && at("cards", "*", "transactions")) {
      const u = new URL(req.url);
      const page = Math.max(0, Math.floor(Number(u.searchParams.get("page") ?? 0)) || 0);
      const limit = Math.min(100, Math.max(1, Math.floor(Number(u.searchParams.get("limit") ?? 25)) || 25));
      const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
      for (const k of ["from", "to"]) { const v = u.searchParams.get(k); if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) qs.set(k === "from" ? "fromDate" : "toDate", v); }
      const r = await sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}/transactions?${qs}`);
      if (!r.ok || !Array.isArray(r.data?.data)) return err(502, "card_transactions_unavailable");
      const total = Number(r.data?.pagination?.total ?? r.data.data.length) || 0;
      const rows = r.data.data as any[];
      const authOf = (o: any): string | null => typeof o?.authorization === "string" && o.authorization ? o.authorization : typeof o?.authorization?._id === "string" && o.authorization._id ? o.authorization._id : null;
      const fees = new Map<string, string>();
      if (card.funding === "float") {
        const ids = [...new Set(rows.map(authOf).filter((v): v is string => typeof v === "string"))];
        if (ids.length) {
          const { data: holds } = await sb.from("rails_card_ledger").select("auth, details").eq("card_id", card.id).eq("kind", "hold").in("auth", ids);
          for (const h of holds ?? []) if (h.auth && Number(h.details?.quarter_fee) > 0) fees.set(h.auth, Number(h.details.quarter_fee).toFixed(2));
        }
      }
      return json({ data: rows.map((o) => { const auth = authOf(o), quarterFee = auth ? fees.get(auth) : undefined; return cardTransaction(o, { ...card, ...(quarterFee ? { quarter_fee: quarterFee } : {}) }); }), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
    }
    if (m === "GET" && at("cards", "*", "token")) {
      const [r, seen] = await Promise.all([sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}/token`), sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}`)]);
      const token = r.data?.data?.token;
      if (!r.ok || !token) return err(422, "card_token_failed");
      // `pin_changed`: the same vault shows the PIN the card was made with, which is the card's PIN only while this is false (null = not known).
      return json({ token, vault_url: "https://vault.sudo.cards", vault_id: "vdl2xefo5", card_id: card.sudo_card_id, pin_changed: seen.ok ? pinChanged(seen.data?.data) : null });
    }
    // The card's own 4-digit PIN, changed by giving the one it has now. Neither PIN is stored or logged.
    if (m === "PUT" && at("cards", "*", "pin")) {
      const b = await body(req, CardPinInput);
      if (b instanceof Response) return b;
      const r = await sudo("PUT", `/cards/${encodeURIComponent(card.sudo_card_id)}/pin`, sudoPinPayload(b));
      if (sudoDone(r)) {
        await (await import("./customer-alert.server")).emailCardPinChanged(sb, card);
        return json({ changed: true, pin_changed: true });
      }
      const why = pinRefusal(r), f = sudoFailure(r);
      // Statuses only: Sudo's words are left out here because they answer a request that carried PINs.
      console.warn("[rails] card PIN not changed", JSON.stringify({ partner: p.id, card: card.id, outcome: why, http: f.http, body_status: f.body_status }));
      if (why === "incorrect_card_pin") return err(422, why, "That is not the card's current PIN. The PIN was not changed.");
      if (why === "card_pin_not_changed") return err(422, why, "The card's PIN was not changed.");
      return err(502, why, "The change could not be confirmed. The card may have either PIN.");
    }
  }

  if (m === "GET" && at("customers", "*")) {
    const c = await customerOf(p, seg[1]!);
    return c ? json({ customer: publicCustomer(c) }) : err(404, "not_found");
  }

  if (m === "POST" && at("customers", "*", "virtual-accounts")) {
    const c = await customerOf(p, seg[1]!);
    if (!c) return err(404, "not_found");
    const b = await body(req, z.object({ amount: Amount.optional(), validity_minutes: z.number().int().min(5).max(1440).default(60), idempotency_key: Idem }));
    if (b instanceof Response) return b;
    const prev = await replay(p, b.idempotency_key); if (prev) return json({ transaction: prev, replayed: true });
    const ref = b.idempotency_key ?? crypto.randomUUID();
    const r = await safeHaven("POST", "/virtual-accounts", {
      validFor: (b.validity_minutes ?? 60) * 60, amountControl: b.amount ? "Fixed" : "OverPayment", amount: b.amount ? Number(b.amount) : 0,
      callbackUrl: callbackUrl(req, "safehaven"), externalReference: ref,
      settlementAccount: { bankCode: "090286", accountNumber: c.safehaven_account_number ?? process.env["SAFEHAVEN_DEBIT_ACCOUNT"] },
    });
    if (!r.ok) return providerFail("safehaven", r);
    const v = r.data?.data ?? r.data;
    const tx = await record(p, { kind: "virtual_account", provider: "safehaven", customer_id: c.id, currency: "ngn", amount: b.amount ?? "0", fee: computeFee(b.amount ?? "0", ruleFor("virtual_account", p.fee_schedule)), idempotency_key: ref, provider_ref: v?._id ?? ref, status: "successful", details: { account_number: v?.accountNumber, account_name: v?.accountName, bank: "Safe Haven MFB", expires_at: v?.expiryDate } });
    return json({ virtual_account: { account_number: v?.accountNumber, account_name: v?.accountName, bank: "Safe Haven MFB", expires_at: v?.expiryDate, reference: ref }, transaction: tx }, 201);
  }

  // Live market rates with our buy/sell markup; no customer or crypto opt-in needed.
  if (m === "GET" && at("rates")) {
    const raw = new URL(req.url).searchParams.get("pairs") ?? "usdtngn,btcngn,ethngn";
    const pairs = [...new Set(raw.toLowerCase().split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9]{4,16}$/.test(x)))].slice(0, 10);
    if (!pairs.length) return err(400, "invalid_pairs");
    const bps = ruleFor("conversion", p.fee_schedule).spread_bps ?? 0;
    const mine = partnerExchange(p.exchange_fee_bps, p.exchange_fee_usdt, p.platform_schedule), own = mine.bps;
    const rates: Record<string, unknown> = {};
    for (const pair of pairs) {
      const r = await quidax("GET", `/markets/tickers/${pair}`);
      if (!r.ok) { rates[pair] = { error: "unavailable" }; continue; }
      const t = tickerOf(r.data, pair);
      const last = String(t.last ?? "0"), ask = String(t.sell ?? t.last ?? "0"), bid = String(t.buy ?? t.last ?? "0");
      const quote = pair.endsWith("ngn") ? "ngn" : pair.slice(-4);
      const dec = decimalsFor(quote);
      rates[pair] = {
        base: pair.slice(0, pair.length - quote.length), quote,
        buy_price: fromUnits(customerRate(ask, "buy", bps, own), dec),
        sell_price: fromUnits(customerRate(bid, "sell", bps, own), dec),
        market_price: last, high_24h: String(t.high ?? ""), low_24h: String(t.low ?? ""),
        at: (() => { const a = Number(r.data?.data?.[pair]?.at ?? r.data?.data?.at ?? r.data?.at ?? 0); return new Date(a > 0 ? (a < 1e12 ? a * 1000 : a) : Date.now()).toISOString(); })(),
      };
    }
    return json({ rates, markup_pct: bps / 100, exchange_fee_pct: own / 100, exchange_fee_usdt: mine.usdt, transaction_fee_usdt: ruleFor("conversion", p.fee_schedule).usdt_fee ?? "0", indicative: true });
  }

  if (m === "GET" && at("banks")) {
    const r = await safeHaven("GET", "/transfers/banks");
    if (!r.ok) return providerFail("safehaven", r);
    return json({ data: (r.data?.data ?? []).map((x: any) => ({ code: x.bankCode, name: x.name })) });
  }

  if (m === "POST" && at("transfers", "resolve")) {
    const b = await body(req, z.object({ bank_code: z.string().min(3).max(10), account_number: z.string().regex(/^\d{10}$/) }));
    if (b instanceof Response) return b;
    const r = await safeHaven("POST", "/transfers/name-enquiry", { bankCode: b.bank_code, accountNumber: b.account_number });
    if (!r.ok) return providerFail("safehaven", r);
    const d = r.data?.data ?? {};
    return json({ account_name: d.accountName ?? null, session_id: d.sessionId ?? null, bank_code: b.bank_code, account_number: b.account_number });
  }

  if (m === "POST" && at("transfers", "bank")) {
    const b = await body(req, z.object({
      customer_id: z.string().uuid(), session_id: z.string().min(5), bank_code: z.string(), account_number: z.string().regex(/^\d{10}$/),
      amount: Amount, narration: z.string().max(100).default("Transfer"), idempotency_key: z.string().min(8).max(100),
    }));
    if (b instanceof Response) return b;
    return (await import("./bank-transfer.server")).startBankTransfer(p, { ...b, narration: b.narration ?? "Transfer" }, bankTransferDeps(p, sb));
  }
  if (m === "POST" && at("transfers", "bank", "*", "reconcile")) {
    if (!z.string().uuid().safeParse(seg[2]).success) return err(404, "not_found");
    return (await import("./bank-transfer.server")).reconcileBankTransfer(p, seg[2]!, bankTransferDeps(p, sb));
  }

  // ─────────── Bill payments (Safe Haven VAS) ───────────
  if (m === "GET" && at("vas", "services")) {
    const r = await safeHaven("GET", "/vas/services");
    if (!r.ok) return providerFail("safehaven", r);
    return json({ data: (r.data?.data ?? []).map((x: any) => ({ id: x._id, name: x.name, type: VAS_TYPES[x.identifier as string] ?? String(x.identifier ?? "").toLowerCase() })) });
  }

  if (m === "GET" && at("vas", "services", "*", "categories")) {
    if (!/^[a-f0-9]{24}$/i.test(seg[2]!)) return err(400, "invalid_service_id");
    const r = await safeHaven("GET", `/vas/service/${seg[2]}/service-categories`);
    if (!r.ok) return providerFail("safehaven", r);
    return json({ data: (r.data?.data ?? []).map((x: any) => ({ id: x._id, name: x.name, code: x.identifier, fixed_amount: Boolean(x.isFixedAmount), logo_url: x.logoUrl ?? null })) });
  }

  if (m === "GET" && at("vas", "categories", "*", "products")) {
    if (!/^[a-f0-9]{24}$/i.test(seg[2]!)) return err(400, "invalid_category_id");
    const r = await safeHaven("GET", `/vas/service-category/${seg[2]}/products`);
    if (!r.ok) return providerFail("safehaven", r);
    return json({ data: (r.data?.data ?? []).map((x: any) => ({ bundle_code: String(x.bundleCode), name: x.validity ?? x.name ?? null, amount: String(x.amount ?? ""), fixed_amount: Boolean(x.isAmountFixed) })) });
  }

  if (m === "POST" && at("vas", "verify")) {
    const b = await body(req, z.object({ service_category_id: z.string().regex(/^[a-f0-9]{24}$/i), number: z.string().min(5).max(30) }));
    if (b instanceof Response) return b;
    const r = await safeHaven("POST", "/vas/verify", { serviceCategoryId: b.service_category_id, entityNumber: b.number });
    if (!r.ok || (r.data?.statusCode && r.data.statusCode >= 400)) return err(422, "verification_failed", "The meter or card number could not be verified.");
    return json({ data: r.data?.data ?? null });
  }

  if (m === "POST" && seg[0] === "vas" && seg.length === 2 && VAS_PAY[seg[1]!]) {
    const kind = VAS_PAY[seg[1]!]!;
    const b = await body(req, z.object({
      customer_id: z.string().uuid(), service_category_id: z.string().regex(/^[a-f0-9]{24}$/i), amount: Amount,
      phone_number: z.string().regex(/^\+?\d{10,14}$/).optional(), bundle_code: z.string().max(50).optional(),
      card_number: z.string().max(30).optional(), meter_number: z.string().max(30).optional(), vend_type: z.string().max(20).optional(),
      idempotency_key: z.string().min(8).max(100),
    }));
    if (b instanceof Response) return b;
    const missing = kind.needs.filter((f) => !(b as any)[f]);
    if (missing.length) return err(400, "missing_fields", `Required: ${missing.join(", ")}`);
    const c = await customerOf(p, b.customer_id);
    if (!c) return err(404, "not_found");
    // A repeated request is answered from the ledger; one still without an answer is looked up at the bank, never paid again.
    const sends = await import("./pre-send.server"), deps = sendDeps(sb);
    { const again = await sends.replaySend(p, b.idempotency_key, kind.op, c.id, deps, c); if (again) return again; }
    if (kind.op === "vas_airtime" && !airtimeAmountAllowed(b.amount)) return err(422, "airtime_below_minimum", AIRTIME_MIN_MESSAGE);
    const wallet = fundingOf(c) === "wallet";
    if (!wallet && !c.safehaven_account_number) return err(409, "customer_has_no_bank_account");
    if (wallet) {
      const rules = await storedRules(sb), state = await levelState(sb, c.id, c);
      if (!rules || !state || state.level === null) return err(503, "limit_check_unavailable");
      const no = walletGate(state.level, rules, "bill_payments");
      if (no) return json({ error: no.code, message: no.message }, 403);
    } else { const no = await levelRefusal(sb, p, c, "bill_payments", levelDeps); if (no) return no; }
    const fee = computeFee(b.amount, ruleFor(kind.op, p.fee_schedule));
    if (!wallet) {
      const kept = await (await import("./savings.server")).savingsRefusal(sb, c, toUnits(b.amount) + fee, b.idempotency_key);
      if (kept) return err(kept.status, kept.code, kept.message);
    }
    const debitAccount = wallet ? process.env["SAFEHAVEN_REVENUE_ACCOUNT"] : c.safehaven_account_number;
    if (!debitAccount) return err(503, "wallet_not_configured");
    // Written down before the bank is asked, from a wallet or a bank account alike: one request key buys a bill once.
    let held: any;
    try { held = await record(p, { kind: kind.op, provider: "safehaven", customer_id: c.id, currency: "ngn", amount: b.amount, fee, idempotency_key: b.idempotency_key, status: "pending", details: { ...(wallet ? { funding: "wallet" } : {}), send: "claimed", beneficiary: b.phone_number ?? b.card_number ?? b.meter_number } }); }
    catch { return (await sends.replaySend(p, b.idempotency_key, kind.op, c.id, deps, c).catch(() => null)) ?? (wallet ? err(402, "insufficient_wallet_funds") : err(503, "reservation_unavailable")); }
    let r;
    try { r = await safeHaven("POST", kind.path, {
      serviceCategoryId: b.service_category_id, amount: Number(b.amount), channel: "WEB", debitAccountNumber: debitAccount,
      phoneNumber: b.phone_number, bundleCode: b.bundle_code, cardNumber: b.card_number, meterNumber: b.meter_number, vendType: b.vend_type,
      externalReference: b.idempotency_key,
    }); } catch { return json({ transaction: held, reconciliation_required: true }, 202); }
    if (!r.ok || (r.data?.statusCode && r.data.statusCode >= 400)) {
      if (!r.unsent && !definiteRefusal(r)) return json({ transaction: held, reconciliation_required: true }, 202);
      // Nothing was bought. A wallet bill keeps its failed row (its hold is released); a bank bill took nothing, so its reservation goes.
      if (wallet) await (await import("./usd-cards.server")).closeTx(sb, held, "failed", { reason: "provider_refused", send: "answered" });
      else await sends.dropClaim({ sb }, held);
      return providerFail("safehaven", { status: r.ok ? 400 : r.status, data: r.data });
    }
    const d = r.data?.data ?? {};
    const status = mapStatus(d.status);
    // Customer pays full face value: if Safe Haven debited a discounted amount, we collect the difference with the fee.
    // The pay response often omits debitedAmount; Safe Haven's VAS record carries it, so read it back by our reference.
    const debited = d.debitedAmount ?? d.amountDebited ?? (status === "failed" ? null : await vasDebitedAmount(b.idempotency_key));
    const discount = status === "failed" ? 0n : vasDiscount(b.amount, debited);
    const feeCollection = status === "failed" ? "none" : wallet ? "collected" : await collectNgnFee(c.safehaven_account_number, fee + discount, b.idempotency_key);
    const rawCommission = d.commission ?? d.commissionAmount ?? d.providerCommission ?? null;
    const reported = rawCommission != null && /^\d+(\.\d+)?$/.test(String(rawCommission)) ? toUnits(String(rawCommission)) : 0n;
    const earned = discount > 0n ? discount : reported;
    const commission = status !== "failed" && earned > 0n ? { ...vasCommissionSplit(kind.op, earned, 2, p.platform_schedule), source: discount > 0n ? "discount_collected" : "provider_reported" } : null;
    const details = { ...walletMark(c), send: "answered", service_category_id: b.service_category_id, beneficiary: b.phone_number ?? b.card_number ?? b.meter_number, bundle_code: b.bundle_code, token: d.utilityToken ?? d.token ?? undefined, fee_collection: feeCollection, commission };
    const tx = await (await import("./usd-cards.server")).closeTx(sb, held, status, details, d._id ?? d.reference ?? null);
    const { data: saved, error } = await sb.from("rails_transactions").select("*").eq("id", held.id).maybeSingle();
    if (error || !saved || saved.status !== status) return json({ transaction: held, reconciliation_required: true }, 202);
    return json({ transaction: tx }, 201);
  }

  if (m === "GET" && at("customers", "*", "wallets", "*", "address")) {
    const c = await customerOf(p, seg[1]!);
    if (!c?.quidax_user_id) return err(409, "customer_has_no_crypto_account");
    const cur = seg[3]!.toLowerCase();
    if (!/^[a-z0-9]{2,10}$/.test(cur)) return err(422, "invalid_currency");
    const asked = (new URL(req.url).searchParams.get("network") ?? "").trim().toLowerCase();
    if (asked && !/^[a-z0-9]{2,20}$/.test(asked)) return err(422, "unsupported_network");
    // The network asked for is the network answered: an address is never given for a different one.
    const got = await (await import("./crypto-ramp.server")).depositAddress(sb, c, cur, asked || null);
    if ("refusal" in got) return err(got.refusal.status, got.refusal.code, got.refusal.message);
    return json({ currency: cur, network: got.network || null, address: got.address?.address ?? null, destination_tag: got.address?.tag ?? null });
  }

  if (m === "GET" && at("customers", "*", "wallets", "*", "networks")) {
    const c = await customerOf(p, seg[1]!);
    if (!c?.quidax_user_id) return err(409, "customer_has_no_crypto_account");
    const cur = seg[3]!.toLowerCase();
    if (!/^[a-z0-9]{2,10}$/.test(cur)) return err(422, "invalid_currency");
    const r = await quidax("GET", `/users/${c.quidax_user_id}/wallets/${cur}`);
    if (!r.ok) return providerFail("quidax", r);
    const { networksOf, defaultNetwork } = await import("./crypto-ramp");
    return json({ currency: cur, default_network: defaultNetwork(r.data?.data), data: networksOf(r.data?.data) });
  }

  if (m === "GET" && at("customers", "*", "wallets")) {
    const c = await customerOf(p, seg[1]!);
    if (!c?.quidax_user_id) return err(409, "customer_has_no_crypto_account");
    const r = await quidax("GET", `/users/${c.quidax_user_id}/wallets`);
    if (!r.ok) return providerFail("quidax", r);
    return json({ data: (r.data?.data ?? []).map((w: any) => ({ currency: w.currency, balance: w.balance, locked: w.locked })) });
  }

  if (m === "POST" && at("transfers", "crypto")) {
    const b = await body(req, z.object({
      customer_id: z.string().uuid(), currency: z.string().regex(/^[a-zA-Z0-9]{2,10}$/), amount: Amount, address: z.string().min(3).max(200),
      network: z.string().max(20).optional(), destination_tag: z.string().max(50).optional(), idempotency_key: z.string().min(8).max(100),
    }));
    if (b instanceof Response) return b;
    const c = await customerOf(p, b.customer_id);
    if (!c?.quidax_user_id) return err(409, "customer_has_no_crypto_account");
    const sends = await import("./pre-send.server"), deps = sendDeps(sb);
    { const again = await sends.replaySend(p, b.idempotency_key, "crypto_withdrawal", c.id, deps, c); if (again) return again; }
    { const no = await levelRefusal(sb, p, c, "crypto", levelDeps); if (no) return no; }
    const cur = b.currency.toLowerCase();
    const fee = computeFee(b.amount, ruleFor("crypto_withdrawal", p.fee_schedule));
    const limits = await checkCryptoSend(c.quidax_user_id, cur, b.amount, b.network, fee);
    if (limits) return json({ error: limits.code, message: limits.message, ...(limits.minimum ? { minimum: limits.minimum, currency: limits.currency } : {}) }, limits.status);
    // Reserved under the request key, sent once, and looked up (never sent again) when the answer is unclear.
    return sends.startCryptoSend(p, c, b, fee, deps);
  }

  // Conversion quote: provider quote minus our spread. The quote id is Quidax's.
  if (m === "POST" && at("conversions", "quote")) {
    const b = await body(req, z.object({ customer_id: z.string().uuid(), from_currency: z.string().regex(/^[a-zA-Z0-9]{2,10}$/), to_currency: z.string().regex(/^[a-zA-Z0-9]{2,10}$/), from_amount: Amount }));
    if (b instanceof Response) return b;
    const c = await customerOf(p, b.customer_id);
    if (!c?.quidax_user_id) return err(409, "customer_has_no_crypto_account");
    const r = await quidax("POST", `/users/${c.quidax_user_id}/swap_quotation`, { from_currency: b.from_currency.toLowerCase(), to_currency: b.to_currency.toLowerCase(), from_amount: b.from_amount });
    if (!r.ok || r.data?.status === "error" || r.data?.data?.code) { const limit = cryptoLimitRefusal(r.data); return limit ? json({ error: limit.code, message: limit.message, ...(limit.minimum ? { minimum: limit.minimum, currency: limit.currency } : {}) }, limit.status) : providerFail("quidax", r); }
    const q = r.data?.data ?? {};
    const to = b.to_currency.toLowerCase();
    const rule = ruleFor("conversion", p.fee_schedule);
    const flat = await conversionFlatFee(to, rule.usdt_fee);
    const mine = partnerExchange(p.exchange_fee_bps, p.exchange_fee_usdt, p.platform_schedule), own = mine.bps;
    // A business's fixed fee is set in USDT and taken in what the customer receives.
    const ownFlat = await conversionFlatFee(to, mine.usdt);
    if (flat === null || ownFlat === null) return err(503, "fee_rate_unavailable");
    const dec = decimalsFor(to);
    const price = priceConversion(String(q.to_amount ?? "0"), b.from_currency, rule, flat, own, ownFlat);
    if (price.belowFee || price.net <= 0n) return err(400, "amount_below_fee");
    // The fees just shown are kept with the quote, so its confirmation charges these and no others.
    if (q.id) {
      const { error: keep } = await sb.from("rails_swap_quotes").upsert({ partner_id: p.id, quote_id: String(q.id), customer_id: c.id, to_currency: to, terms: quoteTerms(rule, flat, own, ownFlat, mine.usdt) }, { onConflict: "partner_id,quote_id" });
      if (keep) return err(503, "quote_unavailable");
    }
    return json({
      quote_id: q.id, from_currency: b.from_currency.toLowerCase(), from_amount: b.from_amount, to_currency: to, to_amount: fromUnits(price.net, dec),
      fee: fromUnits(price.spread + price.flatFee + price.partnerFee, dec), transaction_fee: { usdt: rule.usdt_fee ?? "0", amount: fromUnits(price.flatFee, dec), currency: to },
      // The partner's own exchange fee: all of it is the partner's.
      exchange_fee: { pct: own / 100, usdt: mine.usdt, amount: fromUnits(price.partnerFee, dec), currency: to }, expires_at: q.expires_at ?? null,
    });
  }

  if (m === "POST" && at("conversions", "*", "execute")) {
    const b = await body(req, z.object({ customer_id: z.string().uuid(), idempotency_key: z.string().min(8).max(100) }));
    if (b instanceof Response) return b;
    const c = await customerOf(p, b.customer_id);
    if (!c?.quidax_user_id) return err(409, "customer_has_no_crypto_account");
    const sends = await import("./pre-send.server"), deps = sendDeps(sb);
    { const again = await sends.replaySend(p, b.idempotency_key, "conversion", c.id, deps, c); if (again) return again; }
    { const no = await levelRefusal(sb, p, c, "crypto", levelDeps); if (no) return no; }
    // Reserved under the request key before the quote is confirmed: one key confirms a quote at most once.
    return sends.startSwap(p, c, seg[1]!, b.idempotency_key, deps);
  }

  return err(404, "not_found");
}

// ───────────────────────────── helpers ─────────────────────────────

function publicCustomer(c: any) {
  return {
    id: c.id, external_ref: c.external_ref, account_type: c.account_type ?? "individual", funding: fundingOf(c),
    business: c.account_type === "business" ? { company_name: c.company_name, registration_number: c.registration_number } : null,
    first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, country: c.country ?? "NG", status: c.status, on_hold: Boolean(c.held_at),
    bank_account: c.safehaven_account_number ? { account_number: c.safehaven_account_number, bank: "Safe Haven MFB" } : null,
    crypto_account: Boolean(c.quidax_user_id), setup_issues: c.provider_errors ?? {}, created_at: c.created_at,
    banking: {
      status: c.safehaven_account_number ? "active" : c.provider_errors?.safehaven && !String(c.provider_errors.safehaven).startsWith("skipped") ? "failed" : "unactivated",
      account_number: c.safehaven_account_number ?? null,
    },
    crypto: { status: c.quidax_user_id ? "active" : c.provider_errors?.quidax ? "failed" : "unactivated" },
    identity: { status: c.kyc_status ?? "unverified", verified_at: c.kyc_verified_at ?? null },
    level: hasLevels(c) ? (c.kyc_level ?? 0) : null,
  };
}


function mapStatus(s: unknown): string {
  const v = String(s ?? "").toLowerCase();
  if (/(success|completed|done|confirmed|accepted)/.test(v)) return "successful";
  if (/(fail|reject|cancel|declin)/.test(v)) return "failed";
  return "pending";
}

function callbackUrl(req: Request, provider: string): string {
  const token = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  return `${new URL(req.url).origin}/api/public/rails/webhooks/${provider}?token=${encodeURIComponent(token)}`;
}

/** The account Sudo attached to a card, read in full when the card carries only its id; null when it cannot be read. */
async function attachedAccount(card: any): Promise<any | null> {
  const a = card?.account;
  if (a && typeof a === "object") return a;
  if (typeof a !== "string") return null;
  const r = await sudo("GET", `/accounts/${encodeURIComponent(a)}`);
  return r.ok && r.data?.data ? r.data.data : null;
}

/**
 * What a naira card can spend right now, read from where its money really sits: the customer's bank account for a card
 * tied to it, Quarter's own card ledger for a float card, and the card's own account at the provider for a prepaid one
 * (`live` is the card as the provider returned it). Null when it cannot be read; never a guess.
 */
async function cardSpendable(sb: any, card: any, live: any | null): Promise<string | null> {
  try {
    if (card.provider === "maplerad") return await (await import("./usd-cards.server")).usdCardBalance(card);
    if (card.funding === "float") return await (await import("./card-float.server")).floatCardBalance(sb, card.id);
    if (card.funding === "account") {
      const { data: c } = await sb.from("rails_customers").select("safehaven_account_id").eq("id", card.customer_id).maybeSingle();
      if (!c?.safehaven_account_id) return null;
      const r = await safeHaven("GET", `/accounts/${encodeURIComponent(c.safehaven_account_id)}`);
      return r.ok ? bankSpendable(r.data?.data) : null;
    }
    let seen = live;
    if (!seen) { const k = await sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}`); seen = k.ok ? k.data?.data : null; }
    const id = cardAccountId(seen);
    if (!id) return null;
    const r = await sudo("GET", `/accounts/${encodeURIComponent(id)}/balance`);
    return r.ok ? providerSpendable(r.data?.data) : null;
  } catch { return null; }
}

/**
 * What each card on one customer's list can spend, in list order. Cards tied to the bank account share one bank read
 * (they spend the same balance); a card that was never made or is closed has nothing to read.
 */
async function cardBalances(sb: any, cards: any[]): Promise<(string | null)[]> {
  const bank = new Map<string, Promise<string | null>>();
  return Promise.all(cards.map((k) => {
    if (!readsBalance(k)) return null;
    if (k.provider === "maplerad" || k.funding !== "account") return cardSpendable(sb, k, null);
    const key = String(k.customer_id);
    if (!bank.has(key)) bank.set(key, cardSpendable(sb, k, null));
    return bank.get(key)!;
  }));
}

/** One page of Safe Haven's own bill records, newest first; null when the bank did not answer. */
export async function vasRecords(page: number): Promise<any[] | null> {
  const r = await safeHaven("GET", `/vas/transactions?page=${page}&limit=50`);
  return r.ok && Array.isArray(r.data?.data) ? r.data.data : null;
}

/** Reads what Safe Haven actually debited for a VAS purchase, from its VAS record matched on our reference. */
async function vasDebitedAmount(ref: string): Promise<unknown> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await safeHaven("GET", "/vas/transactions?page=0&limit=50");
    const hit = (r.data?.data ?? []).find((t: any) => t?.externalReference === ref);
    if (hit?.debitedAmount != null) return hit.debitedAmount;
    await new Promise((res) => setTimeout(res, 1500));
  }
  return null;
}

/** Available NGN on the customer's Safe Haven account covers `need`. */
async function hasFunds(c: { id?: string; safehaven_account_id: string | null; savings_locked?: unknown }, need: bigint): Promise<boolean> {
  if (!c.safehaven_account_id) return false;
  const r = await safeHaven("GET", `/accounts/${encodeURIComponent(c.safehaven_account_id)}`);
  const a = r.data?.data;
  if (!r.ok || !a) return false;
  const free = Number(a.accountBalance ?? 0) - Number(a.lienBalance ?? 0);
  if (toUnits(String(free)) < need) return false;
  // Money set aside in savings does not count: the payment must fit in what is left.
  return !(await (await import("./savings.server")).savingsRefusal(await db(), c, need, `funds-${crypto.randomUUID()}`, free));
}

/** One Safe Haven internal transfer; true only on a provider success. */
async function transferWithinSafeHaven(from: string, to: string, amount: bigint, ref: string, narration: string): Promise<boolean> {
  if (amount <= 0n) return true;
  const enq = await safeHaven("POST", "/transfers/name-enquiry", { bankCode: "090286", accountNumber: to });
  const session = enq.data?.data?.sessionId;
  if (!enq.ok || !session) return false;
  const r = await safeHaven("POST", "/transfers", { nameEnquiryReference: session, debitAccountNumber: from, beneficiaryBankCode: "090286", beneficiaryAccountNumber: to, amount: Number(fromUnits(amount, 2)), saveBeneficiary: false, narration, paymentReference: ref });
  return r.ok && mapStatus(r.data?.data?.status) !== "failed";
}

/**
 * One Safe Haven internal transfer with a three-way answer: "confirmed" only when the bank says it completed,
 * "failed" only when it certainly did not happen, otherwise "uncertain" (never treated as paid or as refundable).
 */
async function transferOutcome(from: string, to: string, amount: bigint, ref: string, narration: string): Promise<"confirmed" | "failed" | "uncertain"> {
  if (amount <= 0n) return "confirmed";
  const found = await resolveBankAccount("090286", to);
  if (!found) return "failed"; // nothing was sent
  return sendBankOutcome(from, found.session, "090286", to, amount, ref, narration);
}

/** Looks up an account at any Nigerian bank: the holder's name and the reference a payment to it must carry. */
export async function resolveBankAccount(bankCode: string, account: string): Promise<{ name: string | null; session: string } | null> {
  const enq = await safeHaven("POST", "/transfers/name-enquiry", { bankCode, accountNumber: account });
  const session = enq.data?.data?.sessionId;
  if (!enq.ok || typeof session !== "string" || !session) return null;
  const name = enq.data?.data?.accountName;
  return { name: typeof name === "string" && name.trim() ? name.trim() : null, session };
}

/** One payment to a looked-up account, with the three-way answer described on `transferOutcome`. */
export async function sendBankOutcome(from: string, session: string, bankCode: string, to: string, amount: bigint, ref: string, narration: string): Promise<"confirmed" | "failed" | "uncertain"> {
  if (amount <= 0n) return "confirmed";
  const r = await safeHaven("POST", "/transfers", { nameEnquiryReference: session, debitAccountNumber: from, beneficiaryBankCode: bankCode, beneficiaryAccountNumber: to, amount: Number(fromUnits(amount, 2)), saveBeneficiary: false, narration, paymentReference: ref });
  const refused = (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) || (r.ok && Number(r.data?.statusCode) >= 400);
  if (refused) return "failed";
  if (!r.ok) return "uncertain";
  const t = r.data?.data ?? {};
  const status = mapStatus(t.status);
  if (status === "failed") return "failed";
  return (status === "successful" || t.responseCode === "00") && t.isReversed !== true ? "confirmed" : "uncertain";
}

export async function nigerianBanks(): Promise<{ code: string; name: string }[] | null> {
  const r = await safeHaven("GET", "/transfers/banks");
  return r.ok && Array.isArray(r.data?.data) ? r.data.data.map((x: any) => ({ code: String(x.bankCode), name: String(x.name) })) : null;
}

/** Moves an NGN fee from the customer's account into the platform revenue account, when one is set. */
export async function collectNgnFee(fromAccount: string, fee: bigint, ref: string): Promise<string> {
  const to = process.env["SAFEHAVEN_REVENUE_ACCOUNT"];
  if (fee <= 0n) return "none";
  if (!to) return "owed";
  const enq = await safeHaven("POST", "/transfers/name-enquiry", { bankCode: "090286", accountNumber: to });
  const session = enq.data?.data?.sessionId;
  if (!enq.ok || !session) return "owed";
  const r = await safeHaven("POST", "/transfers", { nameEnquiryReference: session, debitAccountNumber: fromAccount, beneficiaryBankCode: "090286", beneficiaryAccountNumber: to, amount: Number(fromUnits(fee, 2)), saveBeneficiary: false, narration: "Service fee", paymentReference: `${ref}-fee` });
  return r.ok ? "collected" : "owed";
}

/** Quidax nests a single ticker under data.<pair>.ticker; older shapes used data.ticker. */
export function tickerOf(d: any, pair: string): any {
  return d?.data?.[pair]?.ticker ?? d?.data?.ticker ?? d?.ticker ?? {};
}

/** The flat USDT conversion fee in the receiving currency; null when no USDT price is available. */
async function conversionFlatFee(currency: string, usdt: string | undefined): Promise<bigint | null> {
  if (!usdt || toUnits(usdt) <= 0n) return 0n;
  const cur = currency.toLowerCase();
  if (cur === "usdt") return usdtFeeIn(cur, usdt, null);
  const direct = await quidax("GET", `/markets/tickers/usdt${cur}`);
  const dt = direct.ok ? tickerOf(direct.data, `usdt${cur}`) : null;
  if (dt?.last && Number(dt.last) > 0) return usdtFeeIn(cur, usdt, String(dt.last));
  const inv = await quidax("GET", `/markets/tickers/${cur}usdt`);
  const it = inv.ok ? tickerOf(inv.data, `${cur}usdt`) : null;
  if (it?.last && Number(it.last) > 0) return usdtFeeIn(cur, usdt, (1 / Number(it.last)).toFixed(8));
  return null;
}

/**
 * What a confirmed swap gave the customer and what it earned. The fees are the ones kept with the quote when it was
 * shown; only a quote with nothing kept (made before quotes were kept) is priced at today's rules, and then a
 * missing USDT price never blocks a swap that already happened: that flat fee is recorded as 0.
 */
async function swapPrice(p: Partner, s: any, to: string, quoteId?: string) {
  const sb = await db();
  const { data: kept } = quoteId ? await sb.from("rails_swap_quotes").select("to_currency, terms").eq("partner_id", p.id).eq("quote_id", quoteId).maybeSingle() : { data: null };
  const locked = kept && kept.to_currency === to ? readQuoteTerms(kept.terms) : null;
  const received = String(s?.received_amount ?? s?.to_amount ?? "0"), from = String(s?.from_currency ?? "usdt");
  if (locked) {
    const price = priceConversion(received, from, locked.rule, locked.flat, locked.ownBps, locked.ownFlat);
    return { net: price.net, spread: price.spread, flatFee: price.flatFee, partnerFee: price.partnerFee, bps: locked.ownBps, usdt: locked.usdt };
  }
  const rule = ruleFor("conversion", p.fee_schedule);
  const flat = (await conversionFlatFee(to, rule.usdt_fee)) ?? 0n;
  const mine = partnerExchange(p.exchange_fee_bps, p.exchange_fee_usdt, p.platform_schedule);
  const price = priceConversion(received, from, rule, flat, mine.bps, (await conversionFlatFee(to, mine.usdt)) ?? 0n);
  return { net: price.net, spread: price.spread, flatFee: price.flatFee, partnerFee: price.partnerFee, bps: mine.bps, usdt: mine.usdt };
}

/** What the reserve-then-send paths (bills, crypto sent out, swaps) need from this router. */
function sendDeps(sb: any): import("./pre-send.server").SendDeps {
  return {
    sb, json, record, existing: replay, quidax: (method, path, body) => quidax(method, path, body), bills: vasRecords, collectFee: collectCryptoFee, priceSwap: swapPrice, shares: sharesOf, status: mapStatus,
    refusal: (r) => { const limit = cryptoLimitRefusal(r.data); return limit ? json({ error: limit.code, message: limit.message, ...(limit.minimum ? { minimum: limit.minimum, currency: limit.currency } : {}) }, limit.status) : providerFail("quidax", r); },
    alert: async (tx) => { await (await import("./customer-alert.server")).emailCustomerAlert(sb, tx); },
  };
}
/** The watchdog's pass over payments that were reserved and never got an answer: looked up at the provider, never sent again. */
export async function sweepReservedSends() {
  const sb = await db();
  return (await import("./pre-send.server")).sweepSends(sendDeps(sb), async (id) => {
    const { data } = await sb.from("rails_partners").select("*").eq("id", id).maybeSingle();
    return data ? (await withPricing(sb, data)) as Partner : null;
  });
}

/** Moves a crypto fee from the customer's Quidax sub-account to the master account. */
async function collectCryptoFee(userId: string, currency: string, fee: bigint, ref: string): Promise<string> {
  if (fee <= 0n) return "none";
  const master = process.env["QUIDAX_MASTER_USER_ID"];
  if (!master) return "owed";
  const r = await quidax("POST", `/users/${userId}/withdraws`, { currency, amount: fromUnits(fee, decimalsFor(currency)), fund_uid: master, reference: ref, transaction_note: "service fee" });
  return r.ok ? "collected" : "owed";
}

// ───────────────────────────── webhooks ─────────────────────────────

/** Inbound provider events: verify, store once, update the ledger, forward to the partner. */
export async function handleRailsWebhook(req: Request, provider: string): Promise<Response> {
  if (provider === "collections") {
    const { handleCollectionWebhook } = await import("./collections.server");
    return handleCollectionWebhook(req);
  }
  if (provider === "connect") return (await import("./connect.server")).handleConnectWebhook(req);
  if (provider === "reward-fundings") return (await import("./rewards.server")).handleRewardFundingWebhook(req, await db());
  if (provider === "credit-topups") {
    const { handleTopupWebhook } = await import("./credit-topup.server");
    return handleTopupWebhook(req, await db());
  }
  const raw = await req.text();
  const { hmacHex, safeEqual } = await import("./providers.server");
  if (provider === "sudo") return handleSudoCardWebhook(req, raw, safeEqual);
  if (provider === "sudo-auth") return (await import("./card-float.server")).handleCardGateway(req, raw, db);
  if (provider === "didit") return (await import("./verification.server")).handleDiditWebhook(req, raw, verifyDeps);
  if (provider === "maplerad") return (await import("./usd-cards.server")).handleMapleradWebhook(req, raw, usdDeps);
  if (provider === "quidax") {
    const secret = process.env["QUIDAX_WEBHOOK_SECRET"];
    const sig = req.headers.get("quidax-signature") ?? "";
    const parts = Object.fromEntries(sig.split(",").map((x) => x.split("=") as [string, string]));
    if (!secret || !parts["t"] || !parts["s"] || !safeEqual(await hmacHex(secret, `${parts["t"]}.${raw}`), parts["s"])) return err(401, "bad_signature");
    // A rightly signed alert that is old is a captured one being sent again.
    if (!(await import("./webhook-stamp")).freshStamp(parts["t"], Date.now())) return err(401, "stale_signature");
  } else if (provider === "safehaven") {
    const expected = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
    const got = new URL(req.url).searchParams.get("token") ?? "";
    if (expected.length < 16 || !safeEqual(got, expected)) return err(401, "bad_token");
  } else return err(404, "not_found");

  let payload: any;
  try { payload = JSON.parse(raw); } catch { return err(400, "invalid_json"); }
  const d = payload?.data ?? payload;
  const eventType = payload?.eventType ?? payload?.event ?? payload?.type ?? d?.type ?? null;
  const baseId = String(d?.id ?? d?._id ?? d?.sessionId ?? d?.paymentReference ?? (await sha256Hex(raw)));
  // The crypto provider sends several alerts about one deposit (seen, then settled) under one id: each is its own event.
  const eventId = provider === "quidax" && eventType ? `${baseId}:${String(eventType).slice(0, 60)}` : baseId;
  const sb = await db();
  const { error: dup } = await sb.from("rails_webhook_events").insert({ provider, event_id: eventId, event_type: eventType, payload });
  if (dup && dup.code !== "23505") return err(500, "webhook_store_failed");

  // A crypto deposit is booked once by the provider's own id, counted toward its payment request, and the
  // business is told through the kept, signed alerts. A repeated alert books nothing twice.
  if (provider === "quidax" && /deposit/i.test(String(eventType ?? ""))) {
    const ramp = await import("./crypto-ramp.server");
    let booked: Awaited<ReturnType<typeof ramp.bookDeposit>>;
    try { booked = await ramp.bookDeposit(sb, d, "webhook", rampDeps); } catch { return err(503, "deposit_store_unavailable"); }
    await sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", provider).eq("event_id", eventId);
    if (booked?.tx?.partner_id) { try { await (await import("./wallet.server")).drainWalletEvents(2, booked.tx.partner_id); } catch { /* queued */ } }
    return json({ ok: true, ...(booked ? {} : { ignored: true }) });
  }

  const ref = String(d?.paymentReference ?? d?.reference ?? d?.sessionId ?? d?.id ?? "");
  const status = mapStatus(d?.status);
  let tx: any = null;
  if (ref) {
    ({ data: tx } = await sb.from("rails_transactions").select("*").eq("provider", provider).eq("details->>provider_reference", ref).maybeSingle());
    if (!tx) ({ data: tx } = await sb.from("rails_transactions").select("*").eq("provider", provider).eq("provider_ref", ref).maybeSingle());
    if (!tx) {
      const { data: legacy } = await sb.from("rails_transactions").select("*").eq("provider", provider).eq("idempotency_key", ref).maybeSingle();
      if (legacy?.details?.bank_reservation !== true) tx = legacy;
    }
  }
  if (tx?.kind === "bank_transfer" && tx.details?.bank_reservation === true) {
    const { data: p } = await sb.from("rails_partners").select("*").eq("id", tx.partner_id).maybeSingle();
    if (!p) return err(503, "bank_settlement_unavailable");
    try {
      await (await import("./bank-transfer.server")).settleBankTransfer(p, tx, d, bankTransferDeps(p, sb));
    } catch { return err(503, "bank_settlement_unavailable"); }
    const { error: processedError } = await sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", provider).eq("event_id", eventId);
    if (processedError) return err(503, "bank_event_store_unavailable");
    return json({ ok: true });
  }
  // Wallet transfers own both sides; an event must never complete just the sender or regress a terminal result.
  if (tx?.kind === "wallet_transfer") {
    if (status === "pending") return json({ ok: true, pending: true });
    const { data: closed, error } = await sb.rpc("rails_close_wallet_transfer", { p_partner: tx.partner_id, p_tx: tx.id, p_status: status, p_provider_ref: ref, p_collected: tx.details?.route === "bank_to_wallet" || Number(tx.fee) === 0 || tx.details?.fee_collection === "collected" });
    if (error || !closed?.transaction) return err(503, "wallet_settlement_unavailable");
    await sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", provider).eq("event_id", eventId);
    try { await (await import("./wallet.server")).drainWalletEvents(2, tx.partner_id); } catch { /* queued */ }
    return json({ ok: true });
  }
  // An alert seen before is finished only once it was fully handled; one cut off part-way is handled again
  // (every step below is safe to repeat), and one still being handled is left to the request that has it.
  const seenBefore = dup?.code === "23505";
  if (seenBefore) {
    const { data: seen } = await sb.from("rails_webhook_events").select("processed_at, created_at").eq("provider", provider).eq("event_id", eventId).maybeSingle();
    if (seen?.processed_at) return json({ ok: true, duplicate: true });
    if (seen?.created_at && Date.now() - Date.parse(seen.created_at) < 30_000) return json({ ok: true, duplicate: true, in_progress: true }, 202);
    // A deposit booked under this alert's own id by the request that was cut off.
    if (!tx) ({ data: tx } = await sb.from("rails_transactions").select("*").eq("provider", provider).eq("provider_ref", eventId).maybeSingle());
  }

  let alertFor: any = null;
  if (tx) {
    let now = tx;
    if (isClaimed(tx)) {
      // A payment reserved before it was sent is settled only from the provider's own record; the alert just prompts a look.
      const p = await pricedPartner(tx.partner_id);
      if (p) { try { now = await (await import("./pre-send.server")).reconcileSend(p, tx, sendDeps(sb)); } catch { /* the watchdog looks again */ } }
    } else if (alertMove(tx.status, status) === "move") {
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
      if (status === "failed") patch["details"] = { ...(tx.details ?? {}), alert_reason: rejectionReason(d) };
      const { data: moved, error: moveError } = await sb.from("rails_transactions").update(patch).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
      if (moveError) return err(503, "ledger_unavailable");
      if (moved) {
        now = moved;
        // The customer is told once, by the request that really moved the payment.
        const alerts = await import("./customer-alert.server");
        if (status === "successful") await alerts.emailCustomerAlert(sb, moved); else await alerts.emailCustomerReversal(sb, moved);
      } else ({ data: now } = await sb.from("rails_transactions").select("*").eq("id", tx.id).maybeSingle());
    }
    // A finished payment the provider's alert agrees with: the business's alert is kept and re-sent until accepted.
    if (now && (now.status === "successful" || now.status === "failed") && now.status === status) alertFor = now;
  } else {
    // Inbound deposit we did not start: find the customer and book it with our deposit fee.
    // Pooled customers are skipped: their account is the platform's own, and only verified collections credit them.
    const isCrypto = provider === "quidax";
    const userKey = isCrypto ? String(d?.user?.id ?? d?.user_id ?? "") : String(d?.creditAccountNumber ?? d?.accountNumber ?? "");
    const col = isCrypto ? "quidax_user_id" : "safehaven_account_number";
    const { data: c } = userKey ? await sb.from("rails_customers").select("id, partner_id").eq(col, userKey).eq("pooled", false).maybeSingle() : { data: null };
    if (c && /deposit|credit|inward/i.test(String(eventType ?? "deposit"))) {
      const { data: p } = await sb.from("rails_partners").select("id, name, status, revenue_share_pct, fee_schedule, markups, webhook_url").eq("id", c.partner_id).maybeSingle();
      if (p) {
        const currency = isCrypto ? String(d?.currency ?? "usdt").toLowerCase() : "ngn";
        const amount = String(d?.amount ?? "0");
        const kind: Operation = isCrypto ? "crypto_deposit" : "bank_deposit";
        const partner = await withPricing(sb, p) as Partner;
        const fee = computeFee(amount, ruleFor(kind, partner.fee_schedule));
        try { alertFor = await record(partner, { kind, provider, customer_id: c.id, currency, amount, fee, provider_ref: ref || eventId, status, details: { source: "webhook" } }); }
        catch { return err(503, "deposit_store_unavailable"); }
      }
    }
  }
  // The alert is kept before the provider's event is marked handled, so a receiver that is down never loses it.
  if (alertFor && !(await keepAlert(sb, alertFor))) return err(503, "alert_store_unavailable");
  const { error: doneError } = await sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", provider).eq("event_id", eventId);
  if (doneError) return err(503, "event_store_unavailable");
  if (alertFor) { try { await (await import("./wallet.server")).drainWalletEvents(2, alertFor.partner_id); } catch { /* kept; the watchdog sends it */ } }
  return json({ ok: true });
}

/**
 * Keeps the business's alert about one payment and its result, once: a deposit that arrived by itself keeps its
 * deposit fields, everything else the one settlement format the database builds. False when it could not be kept.
 */
async function keepAlert(sb: any, tx: any): Promise<boolean> {
  if ((tx.kind === "bank_deposit" || tx.kind === "crypto_deposit") && tx.details?.source === "webhook") {
    const { error } = await sb.from("rails_wallet_events").upsert(
      { partner_id: tx.partner_id, transaction_id: tx.id, status: tx.status, payload: depositEvent(tx, tx.status) },
      { onConflict: "transaction_id,status", ignoreDuplicates: true });
    return !error;
  }
  if (tx.status !== "successful" && tx.status !== "failed") return true;
  const { error } = await sb.rpc("rails_enqueue_tx_event", { p_tx: tx.id });
  return !error;
}

/** Card activity from Sudo: only cards Rails issued, one-time codes never stored, redelivered until the partner accepts. */
async function handleSudoCardWebhook(req: Request, raw: string, safeEqual: (a: string, b: string) => boolean): Promise<Response> {
  const expected = process.env["SUDO_WEBHOOK_TOKEN"] ?? "";
  const got = sudoWebhookToken(req.headers.get("authorization"), new URL(req.url).searchParams.get("token"));
  if (expected.length < 16 || !safeEqual(got, expected)) return err(401, "bad_token");
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return err(400, "invalid_json"); }
  const ev = sudoCardEvent(payload);
  if (!ev) return json({ ok: true, ignored: true });
  const sb = await db();
  const { data: card } = await sb.from("rails_cards").select("id, partner_id, customer_id, status, masked_pan, funding").eq("sudo_card_id", ev.sudoCardId).maybeSingle();
  if (!card) return json({ ok: true, ignored: true });
  // A float card's balance follows what the issuer reports (each alert once); if that cannot be saved, the issuer sends it again.
  const settled = card.funding === "float" ? await (await import("./card-float.server")).settleFloatCard(sb, card.id, payload) : null;
  if (settled && !settled.ok) return err(503, "card_balance_unavailable");
  const ref = { id: card.id as string, customer_id: card.customer_id as string, ...(settled?.quarterFee ? { quarter_fee: settled.quarterFee } : {}) };
  const idPart = payload?._id ?? payload?.data?._id;
  const eventId = typeof idPart === "string" && idPart ? idPart : await sha256Hex(raw);
  const stop = await claimCardEvent("sudo", eventId, String(payload.type), ev.stored(ref));
  if (stop) return stop;
  if (ev.status && ev.status !== card.status) await sb.from("rails_cards").update({ status: ev.status, updated_at: new Date().toISOString() }).eq("id", card.id);
  // Cashback on a card that spends from the customer's own bank account: given once per payment, never deciding this answer.
  await (await import("./rewards.server")).cardReward(sb, card, ev.stored(ref), eventId);
  // The cardholder is told alongside the partner; their email never decides the answer to the issuer.
  const [delivered] = await Promise.all([forwardToPartner(card.partner_id, ev.build(ref)), (await import("./customer-alert.server")).emailCardActivity(sb, card, ev.stored(ref), eventId)]);
  if (delivered) await sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", "sudo").eq("event_id", eventId);
  // Not accepted by the partner: answer with an error so the issuer keeps the event for re-sending.
  return delivered ? json({ ok: true, delivered }) : err(502, "partner_delivery_failed");
}

/**
 * Stores a card event once. Returns the answer to send when it must not be handled now
 * (already delivered, or a first delivery still in flight); null means handle it.
 */
async function claimCardEvent(provider: string, eventId: string, eventType: string, payload: unknown): Promise<Response | null> {
  const sb = await db();
  const { error: dup } = await sb.from("rails_webhook_events").insert({ provider, event_id: eventId, event_type: eventType, payload });
  if (dup?.code === "23505") {
    const { data: seen } = await sb.from("rails_webhook_events").select("processed_at, created_at").eq("provider", provider).eq("event_id", eventId).maybeSingle();
    if (seen?.processed_at) return json({ ok: true, duplicate: true });
    // A first delivery may still be in flight: only a later re-send (30s+) tries again.
    if (seen?.created_at && Date.now() - Date.parse(seen.created_at) < 30_000) return json({ ok: true, duplicate: true, in_progress: true }, 202);
  } else if (dup) return err(500, "webhook_store_failed");
  return null;
}

/** True when the partner accepted the event, or has no receiver to send it to. */
export async function forwardToPartner(partnerId: string, event: unknown): Promise<boolean> {
  const sb = await db();
  const { data: p } = await sb.from("rails_partners").select("webhook_url, webhook_secret").eq("id", partnerId).maybeSingle();
  if (!p?.webhook_url || !p.webhook_secret) return true;
  const { hmacHex } = await import("./providers.server");
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000).toString();
  try {
    const res = await fetch(p.webhook_url, { method: "POST", headers: { "Content-Type": "application/json", "X-Rails-Signature": `t=${t},s=${await hmacHex(p.webhook_secret, `${t}.${body}`)}` }, body });
    return res.ok;
  } catch { return false; /* partner endpoint down; event stays stored */ }
}

/** Where hosted session links point: the Quarter address when set, else this app's public address. */
const embedOrigin = (req: Request) => (process.env["QUARTER_EMBED_ORIGIN"] || trustedAppOrigin(req.url)).replace(/\/+$/, "");
const verifyDeps: VerificationDeps = { json, err, body: body as VerificationDeps["body"], db, forward: forwardToPartner, origin: embedOrigin };
const levelDeps: LevelDeps = { json, err, body: body as LevelDeps["body"], db };
function bankTransferDeps(p: Partner, sb: any): import("./bank-transfer.server").BankTransferDeps {
  return {
    sb, customer: (id) => customerOf(p, id),
    gate: async (c, amount, key) => {
      // Savings first: a transfer that would dip into them is refused before any of the day's allowance is held.
      const kept = await (await import("./savings.server")).savingsRefusal(sb, c, toUnits(amount) + computeFee(amount, ruleFor("bank_transfer", p.fee_schedule)), key);
      if (kept) return err(kept.status, kept.code, kept.message);
      return levelRefusal(sb, p, c, "bank_transfer", levelDeps, { amount, key });
    },
    release: (key) => releaseTransferHold(sb, p, key),
    notify: async (tx, previous) => {
      const alerts = await import("./customer-alert.server");
      if (tx.status === "successful") await alerts.emailCustomerAlert(sb, tx);
      else if (previous === "pending") await alerts.emailCustomerReversal(sb, tx);
      await (await import("./wallet.server")).drainWalletEvents(2, p.id);
    },
  };
}
const cryptoDeps: import("./crypto-orders.server").CryptoOrderDeps = { json, err, body: body as any, db, record, replay, hasFunds, transfer: transferOutcome, customerOf, level: async (p, c) => levelRefusal(await db(), p, c, "crypto", levelDeps) };
const walletDeps = { json, err, body, db, resolveBank: resolveBankAccount, sendBank: sendBankOutcome };
const rewardDeps: import("./rewards.server").RewardDeps = { json, err, body: body as any, db, customerOf, transfer: transferOutcome };
/** Rewards in the background: deposits whose alert never came, moves to a bank account still waiting, and low-pool emails. */
/** Wallet payouts nobody is watching, and old wallets of customers who now have a bank account. */
export async function sweepWalletPayouts() {
  return (await import("./wallet.server")).settleWalletPayouts(await db(), transferOutcome);
}
export async function sweepRewards() {
  return (await import("./rewards.server")).sweepRewards(await db(), transferOutcome);
}
/** A business with the prices it is charged, for work that starts without a request from it (alerts and sweeps). */
async function pricedPartner(id: string): Promise<Partner | null> {
  const sb = await db();
  const { data: p } = await sb.from("rails_partners").select("id, name, status, revenue_share_pct, fee_schedule, markups, webhook_url, blocked_products, level_enforcement, level_enforced_from, exchange_fee_bps, exchange_fee_usdt, card_funding, auto_convert").eq("id", id).maybeSingle();
  return p ? (await withPricing(sb, p)) as Partner : null;
}
const rampDeps: import("./crypto-ramp.server").RampDeps = { json, err, body: body as any, db, record, replay, customerOf, level: async (p, c) => levelRefusal(await db(), p, c, "crypto", levelDeps), resolveBank: resolveBankAccount, sendBank: sendBankOutcome, partnerOf: pricedPartner as any };
/** Quarter's owner's money desk: the account behind every card payment, and crypto sales waiting to be paid. */
export async function ownerTreasury() {
  const read = async (r: Promise<Response>) => { try { const x = await r; return x.ok ? await x.json() : null; } catch { return null; } };
  const ask = (path: string[]) => new Request(`https://internal/${path.join("/")}`);
  const [cards, sales, buys] = await Promise.all([
    read((await import("./card-float.server")).cardSettlement({ json, err })),
    read((await import("./crypto-ramp.server")).adminCryptoSales(ask(["admin", "crypto-sales"]), "GET", ["admin", "crypto-sales"], rampDeps)),
    read((await import("./crypto-orders.server")).adminCryptoOrders(ask(["admin", "crypto-orders"]), "GET", ["admin", "crypto-orders"], cryptoDeps)),
  ]);
  const autopilot = await (await import("./crypto-treasury.server")).treasuryDesk(await db()).catch(() => null);
  const cardReturns = await (await import("./card-return.server")).cardReturnDesk(await db()).catch(() => null);
  return { cards, cardReturns, sales, autopilot, buys: buys ? { waiting: buys.waiting, overdue: buys.overdue, coins_owed: buys.coins_owed, platform_balances: buys.platform_balances } : null };
}
/** The owner switches the autopilot, or says what happened to one of its moves that never got a clear answer. */
export async function ownerAutopilot(input: { on: boolean } | { move: string; happened: boolean }, by: string): Promise<{ ok: boolean }> {
  const t = await import("./crypto-treasury.server"), sb = await db();
  if ("on" in input) { await t.setAutopilot(sb, input.on, by); return { ok: true }; }
  return { ok: await t.resolveMove(sb, input.move, input.happened) };
}
/** The owner settles a sale the code could not prove either way, or runs the pass over waiting sales now. */
export async function ownerSaleAction(id: string | null, action: "taken" | "not_taken" | "paid" | "retry" | "settle", origin: string): Promise<{ ok: boolean; error?: string }> {
  const ramp = await import("./crypto-ramp.server");
  const seg = action === "settle" ? ["admin", "crypto-sales", "settle"] : ["admin", "crypto-sales", id ?? "", "resolve"];
  const r = await ramp.adminCryptoSales(new Request(`${origin}/internal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }), "POST", seg, rampDeps);
  if (r.ok) return { ok: true };
  const b: any = await r.json().catch(() => ({}));
  return { ok: false, error: String(b?.message ?? b?.error ?? "not_done") };
}
/** The watchdog's pass over the crypto wallet: sales waiting to be paid, and payment requests still waiting. */
export async function sweepCryptoRamp(origin?: string) {
  const sb = await db(), ramp = await import("./crypto-ramp.server");
  // Crypto that arrived for customers who asked for naira is sold first, so its coins are counted in the same pass.
  const auto = await ramp.sweepAutoConvert(sb, rampDeps).catch(() => null);
  // The autopilot turns the coins already taken into naira and tops up the main account before waiting sales are paid.
  const autopilot = await (await import("./crypto-treasury.server")).sweepTreasury(sb, ramp.ownAccount).catch(() => null);
  const sales = await ramp.settleCryptoSales(sb, rampDeps, origin);
  const checkouts = await ramp.sweepCryptoCheckouts(sb, rampDeps);
  // Sends abroad whose dollars have been bought are sent on, for customers who are not looking.
  const abroad = await (await import("./remit-send.server")).sweepRemitSends(sb, rampDeps.partnerOf).catch(() => null);
  return { auto, autopilot, sales, checkouts, abroad };
}
const usdDeps: UsdCardDeps = { json, err, body, db, record, replay, hasFunds, transfer: transferOutcome, resolveBank: resolveBankAccount, sendBank: sendBankOutcome, banks: nigerianBanks, forward: forwardToPartner, claimEvent: claimCardEvent };
