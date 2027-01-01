import type { DeskGroupDetail, DeskSummary } from "@/lib/quarter-thrift";
import type { SavingsDesk } from "@/lib/quarter-savings";
import type { DeskRow as RemitDeskRow, DeskSummary as RemitDeskSummary } from "@/lib/quarter-remit";
import type { Program, PublicFunding, PublicPromo, RewardActivity, RewardsDesk } from "@/lib/quarter-rewards";
import { LIST_PAGE, LIST_PAGE_MAX } from "@/lib/paging";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { StoreDetails } from "./quarter-store";
import { DOC_KINDS, MAX_DOC_BYTES } from "./quarter-documents";
import type { When } from "@/lib/quarter-earnings";
import { STAFF_ROLES, isStaff, roleMay, type Area } from "@/lib/quarter-team";
import { SignUpInput } from "@/server/rails/console";
import { KeyLimitsInput } from "./quarter-keys";

/**
 * The Quarter partner dashboard. Every function checks who is signed in and which business they may open
 * (`consolePartner`); nothing here trusts a business id sent by the page.
 */
const StoreSave = StoreDetails.extend({ partner: z.string().uuid().optional() });
const Partner = z.object({ partner: z.string().uuid().optional() });
const NOT_YOURS = { ok: false as const, code: "no_access", message: "This account is not linked to that business." };

/**
 * The business a call is about. A team member (support, operations) gets it only when the call names a screen
 * their role opens (`staffArea`); every other call sees no business at all, so anything new is owner-only until
 * it says otherwise.
 */
async function open(userId: string, wanted: string | undefined, staffArea?: Area) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { consolePartner } = await import("@/server/rails/console.server");
  const found = await consolePartner(supabaseAdmin, userId, wanted ?? null);
  if (found.partner && isStaff(found.role) && !(staffArea && roleMay(found.role, staffArea))) return { sb: supabaseAdmin as any, ...found, partner: null };
  return { sb: supabaseAdmin as any, ...found };
}

const OFF = { ok: false as const, code: "business_off", message: "This business is switched off. Contact Quarter to turn it back on." };
const NOT_LIVE = { ok: false as const, code: "approval_required", message: "This opens once Quarter approves this business." };
/**
 * For anything that changes a business: its owner may only while it is working or in test mode; the platform
 * owner always may. `bank` is for steps that reach the bank, which a business in test mode never does.
 */
/** Where Quarter's dashboard lives, for links and for Quarter's own emails. */
async function dashboardOrigin(): Promise<string> {
  const [{ trustedAppOrigin }, { getRequest }] = await Promise.all([import("@/server/public-origin"), import("@tanstack/react-start/server")]);
  return (process.env["QUARTER_DASHBOARD_ORIGIN"] || trustedAppOrigin(getRequest().url)).replace(/\/+$/, "");
}
/** Quarter's own email to a business owner; never throws. */
async function emailOwner(sb: unknown, partnerId: string, stage: "welcome" | "live", origin: string): Promise<void> {
  const { emailOwner: send } = await import("@/server/rails/owner-email.server");
  await send(sb, partnerId, stage, origin);
}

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
    const { consolePartner } = await import("@/server/rails/console.server");
    const { access, partner, role } = await consolePartner(supabaseAdmin, context.userId, data.partner ?? null);
    const none = { wallet: null, payouts: [], payouts_total: null, earnings: [], insights: [], prices: [], launch: null, golive: null, domain: null };
    if (!partner) return { access, partner: null, role: null, inbox_waiting: null, ...none };
    const { waitingCount } = await import("@/server/rails/support.server");
    const { priceList, staffPartner, mayCall } = await import("@/server/rails/console");
    // A team member sees the business's name and look and how many customers are waiting; none of its money or settings.
    if (isStaff(role)) return { access, partner: staffPartner(partner), role, inbox_waiting: mayCall(partner.status) ? await waitingCount(supabaseAdmin, partner.id) : null, ...none };
    const { platformSchedule } = await import("@/server/rails/pricing.server");
    const { launchFacts } = await import("@/server/rails/launch.server");
    const { goLiveFacts } = await import("@/server/rails/golive.server");
    const { domainFacts } = await import("@/server/rails/domain-order.server");
    const [wallet, payouts, statement, launch, golive, domain] = await Promise.all([
      asPartner(partner.id, "GET", "/wallet"), asPartner(partner.id, "GET", `/payouts?limit=${PAYOUT_PAGE}`), asPartner(partner.id, "GET", "/statement"),
      launchFacts(supabaseAdmin, partner),
      // Only a business still in test mode, or one with an invoice, has anything to show here.
      goLiveFacts(supabaseAdmin, partner.id).catch(() => null),
      // A live business's own domain name: what is still to do, or its links once it is live.
      domainFacts(supabaseAdmin, partner).catch(() => null),
    ]);
    return {
      access, partner, launch, golive, domain, role, inbox_waiting: await waitingCount(supabaseAdmin, partner.id),
      prices: priceList(await platformSchedule(supabaseAdmin)),
      insights: await insightsFor(supabaseAdmin, partner, wallet.status === 200 ? wallet.data : null),
      wallet: wallet.status === 200 ? wallet.data : null,
      payouts: payouts.status === 200 && Array.isArray(payouts.data?.data) ? payouts.data.data : [],
      payouts_total: payouts.status === 200 && typeof payouts.data?.total === "number" ? (payouts.data.total as number) : null,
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

/** Cash-outs shown at a time on Overview. */
const PAYOUT_PAGE = LIST_PAGE;
/** Earlier cash-outs, a page at a time. */
export const quarterPayouts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ offset: z.number().int().min(0).max(1_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const, rows: [], total: null };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "GET", `/payouts?limit=${PAYOUT_PAGE}&offset=${data.offset}`);
    if (r.status !== 200 || !Array.isArray(r.data?.data)) return { ok: false as const, rows: [], total: null };
    const rows = (r.data.data as any[]).map((x) => ({ id: String(x.id), amount: String(x.amount ?? "0"), fee: String(x.fee ?? "0"), status: String(x.status ?? ""), account_number: typeof x.account_number === "string" ? (x.account_number as string) : null, created_at: String(x.created_at ?? "") }));
    return { ok: true as const, rows, total: typeof r.data.total === "number" ? (r.data.total as number) : null };
  });

export const quarterCustomers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ q: z.string().max(80).default(""), offset: z.number().int().min(0).max(1_000_000).default(0), level: z.number().int().min(0).max(3).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner, "customers");
    if (!partner) return { ok: false as const, rows: [], total: null, limit: LIST_PAGE, offset: 0 };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "GET", `/customers?limit=${LIST_PAGE}&offset=${data.offset}&q=${encodeURIComponent(data.q)}${data.level === undefined ? "" : `&level=${data.level}`}`);
    if (r.status !== 200) return { ok: false as const, rows: [], total: null, limit: LIST_PAGE, offset: data.offset };
    return { ok: true as const, rows: Array.isArray(r.data?.data) ? r.data.data : [], total: typeof r.data?.total === "number" ? r.data.total : null, limit: LIST_PAGE, offset: data.offset };
  });

/** A business's thrift groups, a page at a time, or one group with its members and rounds. Read only. */
export const quarterThrift = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ offset: z.number().int().min(0).max(1_000_000).default(0), group: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner, "customers");
    if (!partner) return { ok: false as const, summary: null, group: null };
    const { asPartner } = await import("@/server/rails/console.server");
    if (data.group) {
      const r = await asPartner(partner.id, "GET", `/thrift/groups/${data.group}`);
      return r.status === 200 && r.data?.id ? { ok: true as const, summary: null, group: r.data as DeskGroupDetail } : { ok: false as const, summary: null, group: null };
    }
    const r = await asPartner(partner.id, "GET", `/thrift/groups?limit=${LIST_PAGE}&offset=${data.offset}`);
    return r.status === 200 && Array.isArray(r.data?.groups) ? { ok: true as const, summary: r.data as DeskSummary, group: null } : { ok: false as const, summary: null, group: null };
  });

/** A business's customers' savings goals, a page at a time, with the totals. Read only. */
export const quarterSavings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ offset: z.number().int().min(0).max(1_000_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner, "customers");
    if (!partner) return { ok: false as const, desk: null };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "GET", `/savings/goals?limit=${LIST_PAGE}&offset=${data.offset}`);
    return r.status === 200 && Array.isArray(r.data?.goals) ? { ok: true as const, desk: r.data as SavingsDesk } : { ok: false as const, desk: null };
  });

/** A remittance business's money from abroad or money sent abroad, a page at a time, with the totals for both. Read only. */
export const quarterRemit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ side: z.enum(["in", "out"]).default("in"), offset: z.number().int().min(0).max(1_000_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner, "customers");
    if (!partner) return { ok: false as const, summary: null, rows: [], total: null };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, "GET", `/remit?side=${data.side}&limit=${LIST_PAGE}&offset=${data.offset}`);
    if (r.status !== 200 || !r.data?.summary || !Array.isArray(r.data.rows)) return { ok: false as const, summary: null, rows: [], total: null };
    return { ok: true as const, summary: r.data.summary as RemitDeskSummary, rows: r.data.rows as RemitDeskRow[], total: typeof r.data.total === "number" ? (r.data.total as number) : null };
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

/** The owner chooses how the business's own app looks. Looks only: nothing here changes what the app does. */
export const quarterSaveDesign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ design: z.record(z.string().max(20), z.union([z.string().max(20), z.boolean(), z.null()])).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveDesign } = await import("@/server/rails/console.server");
    return saveDesign(sb, partner.id, data.design);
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

/** Replaces the signing secret for alerts; the new one is shown once. Sign-in only, never by key. */
export const quarterRotateAlertSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { rotateAlertSecret } = await import("@/server/rails/console.server");
    return rotateAlertSecret(sb, partner.id);
  });

/** The last alerts Quarter kept for this business and whether its server took each. Read only. */
export const quarterAlertHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { alertHistory } = await import("@/server/rails/console.server");
    return alertHistory(sb, partner.id);
  });

/** Sends one signed test alert to the business's own server. */
export const quarterTestAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { sendTestAlert } = await import("@/server/rails/console.server");
    return sendTestAlert(sb, partner.id);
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
  .inputValidator((d) => Partner.extend({ bank: z.object({ site_slug: z.string().max(60).nullable(), site_host: z.string().max(260).nullable(), exchange_fee_pct: z.number().min(0).max(100), exchange_fee_usdt: z.string().max(8).optional(), assistant_enabled: z.boolean(), signup_enabled: z.boolean().optional(), customer_alerts_enabled: z.boolean().optional(), auto_convert: z.boolean().optional(), sender_name: z.string().max(60).nullable().optional(), reply_to_email: z.string().max(200).nullable().optional(), markups: z.record(z.string().max(40), z.object({ flat: z.string().max(12).optional(), percent: z.number().min(0).max(100).optional() })).optional() }) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveBank } = await import("@/server/rails/console.server");
    return saveBank(sb, partner, data.bank, access.admin);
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
    return ownerIdStart(sb, partner, access.admin, `${origin}/dashboard/cashout${data.partner ? `?partner=${data.partner}` : ""}`);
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

/** Saves only a bank's short name or its own web address. */
export const quarterSaveAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ site_slug: z.string().max(60).nullable().optional(), site_host: z.string().max(260).nullable().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveAddress } = await import("@/server/rails/console.server");
    return saveAddress(sb, partner, { ...(data.site_slug !== undefined ? { site_slug: data.site_slug } : {}), ...(data.site_host !== undefined ? { site_host: data.site_host } : {}) }, access.admin);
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
  .inputValidator((d) => Partner.extend({ before: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).optional(), limit: z.number().int().min(1).max(LIST_PAGE_MAX).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { creditActivity } = await import("@/server/rails/partner-credit.server");
    return creditActivity(sb, partner.id, data.before ?? null, data.limit ?? LIST_PAGE);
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
  .inputValidator((d) => Partner.extend({ mode: z.enum(["test", "live"]), limits: KeyLimitsInput.optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { createKey } = await import("@/server/rails/console.server");
    return createKey(sb, partner.id, data.mode, { path: partner.path, developer_access: partner.developer_access }, data.limits ?? {});
  });

/** Changes what a working key may do, where it may be used from, and its ceilings. Sign-in only, never by key. */
export const quarterUpdateKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ id: z.string().uuid(), limits: KeyLimitsInput }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { updateKey } = await import("@/server/rails/console.server");
    return updateKey(sb, partner.id, data.id, data.limits);
  });

/** Turns developer access (keys) on or off for a business. Off also switches off every working key. */
export const quarterDeveloperAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ on: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    // Turning it off is always allowed to the owner, even for a business that is switched off.
    const { sb, partner, refusal } = data.on ? await manage(context.userId, data.partner) : { ...(await open(context.userId, data.partner)), refusal: null };
    if (!partner) return refusal ?? NOT_YOURS;
    const { setDeveloperAccess } = await import("@/server/rails/console.server");
    return setDeveloperAccess(sb, partner.id, data.on);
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
  .inputValidator((d) => SignUpInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { signUp } = await import("@/server/rails/console.server");
    const done = await signUp(supabaseAdmin, context.userId, data);
    if (done.ok) {
      // The setup screen is finished: what was kept for it is forgotten, so it never comes back half-filled.
      await supabaseAdmin.from("quarter_saved_progress").delete().eq("user_id", context.userId).eq("place", "setup");
      await emailOwner(supabaseAdmin, done.partner.id, "welcome", await dashboardOrigin());
    }
    return done;
  });

/** Platform owner only: lets an approved business work with real customers and money. */
export const quarterApprove = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ partner: z.string().uuid(), revenue_share_pct: z.number().min(0).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, access, partner } = await open(context.userId, data.partner);
    if (!access.admin || !partner) return NOT_YOURS;
    const { approve } = await import("@/server/rails/console.server");
    const done = await approve(sb, partner.id, { revenue_share_pct: data.revenue_share_pct });
    if (done.ok) await emailOwner(sb, partner.id, "live", await dashboardOrigin());
    return done;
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

/** Platform owner only: any customer or payment across every business, a page at a time. Reads only. */
export const quarterOversee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ kind: z.enum(["customers", "payments"]), q: z.string().max(80).optional(), page: z.number().int().min(1).max(5000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return { ok: false as const, kind: data.kind, rows: [], total: 0, page: 1 };
    const { overseeCustomers, overseePayments } = await import("@/server/rails/oversight.server");
    const found = data.kind === "customers" ? await overseeCustomers(supabaseAdmin, data) : await overseePayments(supabaseAdmin, data);
    return { ...found, kind: data.kind };
  });

/** Platform owner only: each business's customer helper lately, Quarter's reserve, and every built product. */
export const quarterOverseeService = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return { ok: false as const, reserve_usd: null, helpers: [], products: [] };
    const [{ overseeService }, { linkedBusinesses }] = await Promise.all([import("@/server/rails/oversight.server"), import("@/server/rails/custard-api.server")]);
    return { ok: true as const, ...(await overseeService(supabaseAdmin, await linkedBusinesses())) };
  });

/** Platform owner only: switches a business live, to test mode or off, and sets the share it keeps. */
export const quarterOwnerBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ partner: z.string().uuid(), status: z.enum(["active", "testing", "suspended"]).optional(), revenue_share_pct: z.number().min(0).max(100).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { changeBusiness } = await import("@/server/rails/owner-actions.server");
    const done = await changeBusiness(supabaseAdmin, context.userId, data.partner, { ...(data.status ? { status: data.status } : {}), ...(data.revenue_share_pct !== undefined ? { revenue_share_pct: data.revenue_share_pct } : {}) });
    if (done.ok && done.wentLive) await emailOwner(supabaseAdmin, data.partner, "live", await dashboardOrigin());
    return done;
  });

/** Platform owner only: puts a customer on hold, or releases them. */
export const quarterOwnerHold = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ customer: z.string().uuid(), hold: z.boolean(), reason: z.string().max(200).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { holdCustomer } = await import("@/server/rails/owner-actions.server");
    return holdCustomer(supabaseAdmin, context.userId, data.customer, data.hold, data.reason);
  });

/** Platform owner only: Quarter's own price for every operation. */
export const quarterOwnerPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return { ok: false as const, rows: [] };
    const { listPrices } = await import("@/server/rails/owner-actions.server");
    return { ok: true as const, rows: await listPrices(supabaseAdmin) };
  });

/** Platform owner only: saves one price. The server checks the whole rule again. */
export const quarterOwnerSavePrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ operation: z.string().max(40), rule: z.record(z.string(), z.unknown()) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { savePrice } = await import("@/server/rails/owner-actions.server");
    return savePrice(supabaseAdmin, context.userId, data.operation, data.rule);
  });

/** Platform owner only: every level's limits and the verified wallet's. */
export const quarterOwnerLimits = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return { ok: false as const, levels: [], wallet: null };
    const { listLimits } = await import("@/server/rails/owner-actions.server");
    return listLimits(supabaseAdmin);
  });

const LimitText = z.string().max(20).nullable();
/** Platform owner only: saves one level's limits, or the verified wallet's. The server checks every figure again. */
export const quarterOwnerSaveLimits = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ level: z.number().int().min(0).max(3).optional(), limits: z.record(z.string().max(40), LimitText) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { saveLevelLimits, saveWalletLimits } = await import("@/server/rails/owner-actions.server");
    return data.level === undefined ? saveWalletLimits(supabaseAdmin, context.userId, data.limits) : saveLevelLimits(supabaseAdmin, context.userId, data.level, data.limits);
  });

/** Platform owner only: a customer's kept identity records, or every record of one number. Never the numbers. */
export const quarterOwnerIdentity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ customer: z.string().uuid().optional(), number: z.string().max(60).optional(), page: z.number().int().min(1).max(5000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return { ok: false as const, code: "not_yours", rows: [], total: 0, page: 1 };
    const { listRecords } = await import("@/server/rails/identity-vault.server");
    return listRecords(supabaseAdmin, context.userId, data);
  });

/** Platform owner only: opens one record's number. Who opened it and why is written down before anything is shown. */
export const quarterOwnerIdentityOpen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ record: z.string().uuid(), reason: z.string().trim().min(4).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { openRecord } = await import("@/server/rails/identity-vault.server");
    return openRecord(supabaseAdmin, context.userId, data.record, data.reason);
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
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { connectionView } = await import("@/lib/quarter-connection");
    const [product, used] = await Promise.all([
      supabaseAdmin.from("quarter_products").select("state, url").eq("partner_id", partner.id).maybeSingle(),
      supabaseAdmin.from("rails_partner_keys").select("id").eq("partner_id", partner.id).is("revoked_at", null).not("last_used_at", "is", null).limit(1),
    ]);
    if (product.error || used.error) throw new Error("Your connection could not be loaded. Try again.");
    return {
      ...installFacts(partner, process.env["QUARTER_EMBED_ORIGIN"] || "https://usequarter.com"),
      connection: connectionView({ status: partner.status, usedKey: Boolean(used.data?.length), productState: product.data?.state ?? null, productUrl: product.data?.url ?? null }),
      product_url: product.data?.state === "ready" ? product.data.url : null,
      /** A built website, at any stage: its own domain name is then a website and an app, not an app alone. */
      has_product: Boolean(product.data),
    };
  });

/** Whether this address is Quarter's own, so the first page shows Quarter rather than the engine. */
export const quarterFrontDoor = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequest } = await import("@tanstack/react-start/server");
  const { isQuarterHost } = await import("@/server/rails/console");
  return { quarter: isQuarterHost(new URL(getRequest().url).host) };
});

/** One customer as the business sees them: who they are, their live balance, their cards and recent activity. */
export const quarterCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ customer_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner, role } = await open(context.userId, data.partner, "customers");
    if (!partner) return NOT_YOURS;
    const { asPartner } = await import("@/server/rails/console.server");
    const id = data.customer_id, live = partner.status === "active";
    const none = { status: 0, data: null as any };
    // A business in test mode has no real accounts, so the bank is only asked for a working business.
    const [who, balance, cards, activity] = await Promise.all([
      asPartner(partner.id, "GET", `/customers/${id}`), live ? asPartner(partner.id, "GET", `/customers/${id}/balance`) : none,
      live ? asPartner(partner.id, "GET", `/customers/${id}/cards?balances=false`) : none, asPartner(partner.id, "GET", `/transactions?customer_id=${id}&limit=5`),
    ]);
    if (who.status !== 200 || !who.data?.customer) return { ok: false as const, code: "not_found", message: "That customer could not be loaded." };
    const b = balance.status === 200 ? balance.data?.balance : null;
    return {
      ok: true as const,
      /** The customer as the list shows them, so one opened from a link shows even when they are on another page. */
      row: who.data.customer as any,
      // A wallet customer has no bank account: the balance is their wallet, with the most it may hold.
      balance: b && typeof b.available_balance !== "undefined" ? { available: String(b.available_balance), currency: String(b.currency ?? "ngn"), wallet: b.funding === "wallet", limit: typeof b.limit === "string" ? b.limit : null } : null,
      your_id: typeof who.data.customer.external_ref === "string" ? (who.data.customer.external_ref as string) : null,
      state: String(who.data.customer.status ?? ""),
      // "none": no bank account yet; "unavailable": the bank did not answer.
      balance_state: b ? ("ok" as const) : balance.status === 409 || !live ? ("none" as const) : ("unavailable" as const),
      cards: ((cards.status === 200 && Array.isArray(cards.data?.data) ? cards.data.data : []) as any[]).map((k) => ({ id: String(k.id), linked: k.funding === "account", name: typeof k.name === "string" ? k.name : null, brand: String(k.brand ?? ""), masked: String(k.masked_pan ?? ""), status: String(k.status ?? ""), currency: String(k.currency ?? "NGN") })),
      // What the business earned on a payment is the owner's to see, not the team's.
      activity: ((activity.status === 200 && Array.isArray(activity.data?.data) ? activity.data.data : []) as any[]).map(activityRow).map((r) => (isStaff(role) ? { ...r, earned: "0" } : r)),
      more_activity: activity.status === 200 && typeof activity.data?.next === "string",
    };
  });

const activityRow = (t: any) => ({
  id: String(t.id), kind: String(t.kind), currency: String(t.currency ?? "ngn"), amount: String(t.amount ?? "0"), status: String(t.status ?? ""), earned: String(t.earned ?? "0"), created_at: String(t.created_at ?? ""),
  fee: String(t.fee ?? "0"), customer_id: typeof t.customer_id === "string" ? (t.customer_id as string) : null,
  customer_name: typeof t.customer?.name === "string" ? (t.customer.name as string) : "", customer_ref: typeof t.customer?.external_ref === "string" ? (t.customer.external_ref as string) : "",
});
/** A period, or a named month such as 2026-11. */
const PeriodZ = z.union([z.enum(["today", "this_week", "last_week", "this_month", "last_month", "all"]), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]);
const ServiceZ = z.enum(["transfers", "deposits", "wallet", "airtime", "data", "tv", "electricity", "crypto", "cards", "dollars"]);

/** What the business earned in a period, per service, by the same rule as its cash-out balance. */
export const quarterEarnings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ period: PeriodZ.default("this_month") }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { asPartner } = await import("@/server/rails/console.server");
    const { periodRange } = await import("@/lib/quarter-earnings");
    const range = periodRange(data.period as When), q = new URLSearchParams(range as Record<string, string>).toString();
    const r = await asPartner(partner.id, "GET", `/statement${q ? `?${q}` : ""}`);
    if (r.status !== 200 || !Array.isArray(r.data?.data)) return { ok: false as const, code: "unavailable", message: "Your earnings could not be loaded just now." };
    type Line = { group: string; kind: string; currency: string; count: number; volume: string; partner_share: string; commission: string; earned: string };
    type Total = { currency: string; count: number; volume: string; added: string; commission: string; earned: string };
    return { ok: true as const, period: data.period as When, lines: r.data.data as Line[], totals: (Array.isArray(r.data.totals) ? r.data.totals : []) as Total[] };
  });

/** The business's payments, newest first, a page at a time; filtered by period, service and status. */
export const quarterActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({
    period: PeriodZ.default("this_month"), service: ServiceZ.optional(), status: z.enum(["successful", "pending", "failed"]).optional(),
    customer_id: z.string().uuid().optional(), reference: z.string().regex(/^[A-Za-z0-9._:-]{4,100}$/).optional(),
    before: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).optional(), limit: z.number().int().min(1).max(LIST_PAGE_MAX).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    // One customer's payments belong with the customer; the whole list is the Payments screen.
    const { partner, role } = await open(context.userId, data.partner, data.customer_id ? "customers" : "payments");
    if (!partner) return NOT_YOURS;
    const { asPartner } = await import("@/server/rails/console.server");
    const { periodRange, SERVICES } = await import("@/lib/quarter-earnings");
    const q = new URLSearchParams({ limit: String(data.limit ?? LIST_PAGE), expand: "customer", ...(data.reference ? { reference: data.reference } : {}), ...(periodRange(data.period as When) as Record<string, string>), ...(data.customer_id ? { customer_id: data.customer_id } : {}), ...(data.service ? { kind: SERVICES[data.service].join(",") } : {}), ...(data.status ? { status: data.status } : {}), ...(data.before ? { before: data.before } : {}) });
    const r = await asPartner(partner.id, "GET", `/transactions?${q.toString()}`);
    if (r.status !== 200 || !Array.isArray(r.data?.data)) return { ok: false as const, code: "unavailable", message: "Your payments could not be loaded just now." };
    return { ok: true as const, rows: (r.data.data as any[]).map(activityRow).map((x) => (isStaff(role) ? { ...x, earned: "0" } : x)), next: typeof r.data.next === "string" ? (r.data.next as string) : null };
  });

/** Whether emails to this business's customers went out: the latest to one address, or the totals for a period. Never a code or an email's text. */
export const quarterEmailReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ period: PeriodZ.default("this_month"), query: z.string().trim().min(1).max(120).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { emailReport } = await import("@/server/rails/email-log.server");
    const { periodRange, whenLabel } = await import("@/lib/quarter-earnings");
    const r = await emailReport(sb, partner, { ...periodRange(data.period as When), period: whenLabel(data.period as When), query: data.query });
    return r.ok ? r : { ok: false as const, code: "unavailable", message: "The email record could not be read just now." };
  });

/** The business's own email account for emails to its customers. Saving sends a test to the signed-in owner first. */
export const quarterSaveSender = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ from: z.string().max(200), key: z.string().max(140).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveSender } = await import("@/server/rails/partner-email.server");
    const { data: me } = await sb.auth.admin.getUserById(context.userId);
    return saveSender(sb, partner, typeof me?.user?.email === "string" ? me.user.email : null, { from: data.from, ...(data.key ? { key: data.key } : {}) });
  });

export const quarterRemoveSender = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { removeSender } = await import("@/server/rails/partner-email.server");
    return removeSender(sb, partner.id);
  });

/** The business owner's own choice about Quarter product updates. */
export const quarterSetMarketing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { setQuarterMarketing } = await import("@/server/rails/quarter-marketing.server");
    return setQuarterMarketing(sb, context.userId, partner.id, data.enabled);
  });

/** Platform owner only: recent partner updates and the size of the opted-in audience. */
export const quarterCampaigns = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { listQuarterCampaigns } = await import("@/server/rails/quarter-marketing.server");
    return listQuarterCampaigns(supabaseAdmin, context.userId);
  });

/** Platform owner only: sends one update to opted-in partners, never to a supplied or cold list. */
export const quarterSendCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    subject: z.string().max(140), body_text: z.string().max(5000),
    link_url: z.string().max(500).default(""), link_label: z.string().max(40).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sendQuarterCampaign } = await import("@/server/rails/quarter-marketing.server");
    return sendQuarterCampaign(supabaseAdmin, context.userId, data);
  });

/** The first screen: what the owner is building, the added parts customers see, and the customer helper switch. */
export const quarterStudioSave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ brief: z.string().max(600).optional(), parts: z.array(z.enum(["cards", "crypto", "dollars"])).max(3).optional(), helper: z.boolean().optional(), savings: z.boolean().optional(), akawo: z.boolean().optional(), path: z.enum(["launch", "build", "embed"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveStudio } = await import("@/server/rails/console.server");
    const { partner: _which, ...change } = data;
    return saveStudio(sb, partner, change);
  });

/** A business in test mode asks Quarter to open real customers and money. */
export const quarterAskLive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { askLive } = await import("@/server/rails/console.server");
    return askLive(sb, partner);
  });

/** The business's own built product: where the build has reached, its address and its go-live price. */
export const quarterProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { product: null, can_build: false, change: null };
    const [{ productFacts }, { trustedAppOrigin }, { getRequest }] = await Promise.all([import("@/server/rails/product.server"), import("@/server/public-origin"), import("@tanstack/react-start/server")]);
    return productFacts(sb, partner.id, trustedAppOrigin(getRequest().url));
  });

/** Asks for a change to the business's finished website. The live version stays online until the change passes. */
export const quarterChangeProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ words: z.string().min(1).max(2000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const [{ changeProduct }, { trustedAppOrigin }, { getRequest }] = await Promise.all([import("@/server/rails/product.server"), import("@/server/public-origin"), import("@tanstack/react-start/server")]);
    return changeProduct(sb, partner.id, context.userId, data.words, trustedAppOrigin(getRequest().url));
  });

/** Returns the business's website to the version before its last change. */
export const quarterUndoChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { undoChange } = await import("@/server/rails/product.server");
    return undoChange(sb, partner.id);
  });

/** Starts building the business's own product from what its owner said. One per business. */
export const quarterBuildProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const [{ startProduct }, { trustedAppOrigin }, { getRequest }] = await Promise.all([import("@/server/rails/product.server"), import("@/server/public-origin"), import("@tanstack/react-start/server")]);
    return startProduct(sb, partner.id, trustedAppOrigin(getRequest().url));
  });

/** Whether this business has a co-founder of its own, and what its customers' helper has been doing. */
export const quarterCofounder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { linked: false as const };
    const { cofounderFacts } = await import("@/server/rails/custard-api.server");
    return cofounderFacts(sb, partner.id);
  });

/** Gives a new business its own co-founder once its owner has said what they are building. Safe to ask again. */
export const quarterCofounderSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await manage(context.userId, data.partner);
    if (!partner) return { state: "none" as const };
    const { openBusiness } = await import("@/server/rails/custard-api.server");
    return openBusiness(sb, partner.id);
  });

/** Opens this business's own co-founder for the signed-in owner. The address works once and only for a few minutes. */
export const quarterCofounderOpen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { cofounderOpen } = await import("@/server/rails/custard-api.server");
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : null;
    return cofounderOpen(sb, partner.id, email);
  });

/** Store progress is private to the same business access authority as the dashboard. */
export const quarterStore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const, details: null };
    const { data: details, error } = await sb.from("quarter_store_submissions").select("platform, app_name, description, support_email, privacy_url, account_ready, bundle_id").eq("partner_id", partner.id).maybeSingle();
    return { ok: !error, details: error || !details ? null : { ...details, bundle_id: details.bundle_id ?? "" } as import("./quarter-store").StoreInput };
  });
export const quarterStoreSave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => StoreSave.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { partner: _scope, bundle_id, ...rest } = data;
    const details = { ...rest, bundle_id: bundle_id || null };
    // The first store package fixes the store ID for good: Google ties the app to it.
    const { storeIdMayChange } = await import("@/server/rails/app-package.server");
    if (!(await storeIdMayChange(sb, partner.id, details.bundle_id))) return { ok: false as const, message: "Your app's store ID is fixed by your first store package and cannot change. Your other details were not saved; put the ID back and save again." };
    const { error } = await sb.from("quarter_store_submissions").upsert({ ...details, partner_id: partner.id, updated_at: new Date().toISOString() }, { onConflict: "partner_id" });
    return error ? { ok: false as const, message: "Your store details could not be saved. Try again." } : { ok: true as const };
  });

/** Where the product is live and what each phone package is doing. Read-only; asks the builder about unfinished ones. */
export const quarterAppPackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const };
    const { packageFacts } = await import("@/server/rails/app-package.server");
    return packageFacts(sb, partner);
  });

/** Starts the test app or the signed store package for this business. One at a time, a few a day. */
export const quarterAppPackageStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ kind: z.enum(["test", "store", "iphone"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { startPackage, startIphone } = await import("@/server/rails/app-package.server");
    return data.kind === "iphone" ? startIphone(sb, partner, context.userId) : startPackage(sb, partner, data.kind, context.userId);
  });

const StoreName = z.enum(["apple", "google"]);
/** Which of its own store accounts this business has connected, and what was last sent there. Never a key. */
export const quarterStoreAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const, ready: false, apple: null, google: null, play: { package: null, pictures: null } };
    const { storeFacts } = await import("@/server/rails/store-accounts.server");
    return storeFacts(sb, partner.id);
  });

/** Connects the business's own Apple or Google account. The key is checked with the store, then kept sealed. */
export const quarterStoreConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ store: StoreName, google_key: z.string().max(20_000).optional(), issuer_id: z.string().max(64).optional(), key_id: z.string().max(32).optional(), key: z.string().max(5000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { connectStore } = await import("@/server/rails/store-accounts.server");
    const { partner: _scope, ...input } = data;
    return connectStore(sb, partner, context.userId, input);
  });

/** Asks the store again whether the key still works and whether the app exists there yet. */
export const quarterStoreCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ store: StoreName }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { checkStore } = await import("@/server/rails/store-accounts.server");
    return checkStore(sb, partner, data.store);
  });

/** Forgets a connected store key. */
export const quarterStoreDisconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ store: StoreName }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { disconnectStore } = await import("@/server/rails/store-accounts.server");
    return disconnectStore(sb, partner.id, data.store);
  });

/** Sends the newest Play Store package to the business's own Play Console, as a draft the owner releases. */
export const quarterStoreSend = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { sendPackage } = await import("@/server/rails/store-accounts.server");
    return sendPackage(sb, partner, context.userId);
  });

/** Puts the screenshots drawn in the guide on the business's own Play store page. */
export const quarterStorePictures = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ pictures: z.array(z.string().max(2_400_000)).min(2).max(8) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { sendPictures } = await import("@/server/rails/store-accounts.server");
    return sendPictures(sb, partner, context.userId, data.pictures);
  });

// ───── The business's own team ─────

/** Who is on the team. The owner's screen only. */
export const quarterTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const, members: [] };
    const { listTeam } = await import("@/server/rails/team.server");
    return { ok: true as const, members: await listTeam(sb, partner.id) };
  });

export const quarterTeamInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ email: z.string().max(200), role: z.enum(STAFF_ROLES), name: z.string().max(60).default("") }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { inviteMember } = await import("@/server/rails/team.server");
    return inviteMember(sb, partner, context.userId, { email: data.email, role: data.role, name: data.name }, await dashboardOrigin());
  });

export const quarterTeamChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ member: z.string().uuid(), role: z.enum(STAFF_ROLES).optional(), remove: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { removeMember, setMemberRole } = await import("@/server/rails/team.server");
    if (data.remove) return removeMember(sb, partner.id, data.member);
    return setMemberRole(sb, partner.id, data.member, data.role);
  });

// ───── The inbox: customers waiting for an answer from the business's own team ─────

/** The business for an inbox call: its owner or anyone on its team, while the business is working or in test mode. */
async function inbox(userId: string, wanted: string | undefined) {
  const o = await open(userId, wanted, "inbox");
  if (!o.partner) return { ...o, partner: null, refusal: NOT_YOURS };
  const { mayCall } = await import("@/server/rails/console");
  if (!o.access.admin && !mayCall(o.partner.status)) return { ...o, partner: null, refusal: OFF };
  return { ...o, refusal: null };
}

export const quarterInbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ filter: z.enum(["waiting", "open", "closed"]).default("waiting"), offset: z.number().int().min(0).max(1_000_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await inbox(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { inboxList } = await import("@/server/rails/support.server");
    return inboxList(sb, partner.id, data.filter, data.offset);
  });

export const quarterInboxThread = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ thread: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await inbox(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { inboxThread } = await import("@/server/rails/support.server");
    return inboxThread(sb, partner.id, data.thread);
  });

/** An answer from the signed-in person. Who they are comes from their sign-in, never from the page. */
export const quarterInboxReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ thread: z.string().uuid(), body: z.string().max(2000), key: z.string().min(8).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, role, refusal } = await inbox(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { inboxReply } = await import("@/server/rails/support.server");
    const { staffLabel } = await import("@/server/rails/support");
    let name = role === "admin" ? "Quarter" : "Owner";
    if (isStaff(role)) {
      const me = await (await import("@/server/rails/team.server")).memberOf(sb, partner.id, context.userId);
      if (!me) return NOT_YOURS;
      name = staffLabel(me.name, me.email, "Team");
    }
    return inboxReply(sb, partner.id, { id: context.userId, name }, data.thread, { body: data.body, key: data.key });
  });

export const quarterInboxClose = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ thread: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await inbox(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { inboxClose } = await import("@/server/rails/support.server");
    return inboxClose(sb, partner.id, data.thread);
  });

/** Answers typed into the go-live application. Lengths are capped here; whether they are complete is judged on sending. */
const GoLiveDraft = z.object({
  party: z.enum(["company", "individual"]), legal_name: z.string().max(600), reg_number: z.string().max(600), about: z.string().max(600), address_line: z.string().max(600), city: z.string().max(600),
  state: z.string().max(600), director_name: z.string().max(600), phone: z.string().max(600), customers: z.string().max(40), website: z.string().max(600), confirmed: z.boolean(),
  domain_way: z.enum(["own", "buy", "later"]), domain: z.string().max(260),
}).partial();

/** A business's go-live application: what it has told Quarter so far and where the review stands. */
export const quarterApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { applicationOf } = await import("@/server/rails/golive.server");
    return applicationOf(sb, partner);
  });

/** Keeps the answers typed so far, so the application can be finished later. */
export const quarterApplicationSave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ answers: GoLiveDraft }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { saveDraft } = await import("@/server/rails/golive.server");
    return saveDraft(sb, partner, data.answers);
  });

/** Names a business could buy, with what the first year costs. Owner only; nothing is bought or held here. */
export const quarterDomainSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ q: z.string().trim().min(2).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { searchNames } = await import("@/server/rails/domain-order.server");
    return searchNames(data.q);
  });

/** Opens the invoice for the domain name a live business is buying through Quarter. Paid by bank transfer only. */
export const quarterDomainPay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { payForName } = await import("@/server/rails/domain-order.server");
    return payForName(sb, partner);
  });

/** Sends the application to Quarter for review. */
export const quarterApplicationSubmit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ answers: GoLiveDraft }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { submitApplication } = await import("@/server/rails/golive.server");
    return submitApplication(sb, partner, data.answers);
  });

/** Keeps one company document for the go-live application. The file is checked on the server, never trusted by name. */
export const quarterDocumentSave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => {
    if (!(d instanceof FormData)) throw new Error("Send the document as a file.");
    const partner = d.get("partner"), file = d.get("file");
    return { ...Partner.extend({ kind: z.enum(DOC_KINDS) }).parse({ kind: d.get("kind"), ...(typeof partner === "string" && partner ? { partner } : {}) }), file: file instanceof File ? file : null };
  })
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    if (!data.file) return { ok: false as const, code: "no_file", message: "Choose a file first." };
    if (data.file.size > MAX_DOC_BYTES) return { ok: false as const, code: "too_big", message: "That file is over 10 MB. Choose a smaller one." };
    const { saveDocument } = await import("@/server/rails/documents.server");
    return saveDocument(sb, partner, context.userId, { kind: data.kind, name: data.file.name, bytes: new Uint8Array(await data.file.arrayBuffer()) });
  });

/** A short-lived link to one of a business's documents, for its own owner or Quarter's owner reviewing it. */
export const quarterDocumentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ kind: z.enum(DOC_KINDS) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { documentLink } = await import("@/server/rails/documents.server");
    return documentLink(sb, partner.id, data.kind);
  });

/** Platform owner only: the applications waiting for a decision, and the latest decided ones. */
export const quarterOwnerApplications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { listApplications } = await import("@/server/rails/golive.server");
    return listApplications(supabaseAdmin);
  });

/** Platform owner only: approves an application, asks for one more thing, or declines it. */
export const quarterOwnerDecide = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ partner: z.string().uuid(), decision: z.enum(["approved", "changes", "declined"]), share: z.number().min(0).max(100).optional(), note: z.string().trim().max(600).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { decideApplication } = await import("@/server/rails/golive.server");
    return decideApplication(supabaseAdmin, context.userId, data.partner, { decision: data.decision, share: data.share, note: data.note });
  });

const InvoiceRef = Partner.extend({ invoice: z.string().uuid() });
/** The invoice a business has to pay, and a bank transfer still waiting for it. */
export const quarterInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ invoice: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { invoiceView } = await import("@/server/rails/golive.server");
    return invoiceView(sb, partner, data.invoice ?? null);
  });

/** Opens the bank account for exactly an invoice's amount. Invoices are paid by bank transfer only. */
export const quarterInvoicePay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => InvoiceRef.extend({ key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { payInvoice } = await import("@/server/rails/golive.server");
    return payInvoice(sb, partner, { invoice: data.invoice, key: data.key });
  });

/** Whether an invoice's payment has arrived; the bank is asked while the transfer is still waiting. */
export const quarterInvoiceCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => InvoiceRef.extend({ topup: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { checkInvoice } = await import("@/server/rails/golive.server");
    return checkInvoice(sb, partner, { invoice: data.invoice, topup: data.topup });
  });

/** The invoice as a PDF to download. */
export const quarterInvoiceFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => InvoiceRef.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { invoiceFileFor } = await import("@/server/rails/golive.server");
    return invoiceFileFor(sb, partner, data.invoice);
  });

/** Opens the invoice for one thing a business buys from Quarter: its own domain name, its product's launch, or credits. */
export const quarterInvoiceOpen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ kind: z.enum(["launch", "domain", "credit"]), amount_usd: z.number().int().positive().max(100000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { openInvoice } = await import("@/server/rails/golive.server");
    return openInvoice(sb, partner, { kind: data.kind, amount_usd: data.amount_usd });
  });

/** The owner cancels a credit purchase they started, so it is not shown again. Money that still arrives is credited. */
export const quarterInvoiceCancel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => InvoiceRef.extend({ topup: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { cancelInvoice } = await import("@/server/rails/golive.server");
    return cancelInvoice(sb, partner, { invoice: data.invoice, topup: data.topup });
  });

const InvoiceCursor = z.string().max(80).optional();
/** A business's invoices, newest first, a page at a time. */
export const quarterInvoices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ before: InvoiceCursor }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { listInvoices } = await import("@/server/rails/golive.server");
    return listInvoices(sb, partner, data.before ?? null);
  });

/** Platform owner only: every invoice Quarter has issued, across businesses. */
export const quarterOwnerInvoices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ before: InvoiceCursor }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerInvoices } = await import("@/server/rails/golive.server");
    return ownerInvoices(supabaseAdmin, data.before ?? null);
  });

/** Platform owner only: any invoice as a PDF. */
export const quarterOwnerInvoiceFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ invoice: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerInvoiceFile } = await import("@/server/rails/golive.server");
    return ownerInvoiceFile(supabaseAdmin, data.invoice);
  });

const PartyInput = z.object({
  kind: z.enum(["company", "individual"]), legal_name: z.string().max(200), reg_number: z.string().max(40), address: z.string().max(400), signer_name: z.string().max(200), signer_title: z.string().max(120),
}).partial();
/** A business's service agreement: signed, ready to sign, or not open yet. */
export const quarterAgreement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { agreementView } = await import("@/server/rails/agreement.server");
    return agreementView(sb, partner);
  });

/** Signs the agreement on screen. Who signed, when and from where are kept with it. */
export const quarterAgreementSign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ party: PartyInput, signature: z.unknown(), agreed: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal, role } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    // Only the business's own owner signs for it. Quarter's owner looking at a business never signs in its name.
    if (role !== "owner") return { ok: false as const, code: "owner_only", message: "Only the owner of this business can sign its agreement." };
    const { getRequestHeader, getRequestIP } = await import("@tanstack/react-start/server");
    const { data: me } = await sb.auth.admin.getUserById(context.userId);
    const { signAgreement } = await import("@/server/rails/agreement.server");
    const draft = Object.fromEntries(Object.entries(data.party).filter(([, v]) => v !== undefined));
    return signAgreement(sb, partner, { id: context.userId, email: me?.user?.email ?? null, ip: getRequestHeader("cf-connecting-ip") ?? getRequestIP({ xForwardedFor: true }) ?? null, agent: getRequestHeader("user-agent") ?? null }, { party: draft, signature: data.signature, agreed: data.agreed });
  });

/** The business's signed agreement as a PDF to download. */
export const quarterAgreementFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { agreementFileFor } = await import("@/server/rails/agreement.server");
    return agreementFileFor(sb, partner);
  });

/** Platform owner only: every signed agreement, and the live businesses still to sign. */
export const quarterOwnerAgreements = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerAgreements } = await import("@/server/rails/agreement.server");
    return ownerAgreements(supabaseAdmin);
  });

/** A float business's Cards screen: the float, the price of a card and its cards, a page at a time. */
export const quarterCardDesk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ page: z.number().int().min(1).max(10_000).default(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { cardDesk } = await import("@/server/rails/card-desk.server");
    return cardDesk(sb, partner.id, data.page);
  });

/** Opens an account to pay into, to add money to the float. Only a live business can. */
export const quarterCardFloatAdd = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ amount: z.number().int().min(1_000).max(50_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner, refusal } = await manage(context.userId, data.partner, true);
    if (!partner) return refusal ?? NOT_YOURS;
    const { cardDeskAdd } = await import("@/server/rails/card-desk.server");
    return cardDeskAdd(partner.id, data.amount);
  });

/** Whether a transfer to the float has arrived. */
export const quarterCardFloatCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ transfer: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { cardDeskCheck } = await import("@/server/rails/card-desk.server");
    return cardDeskCheck(partner.id, data.transfer);
  });

/** Platform owner only: the account behind every card payment, and crypto sales waiting for naira. */
export const quarterOwnerTreasury = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerTreasury } = await import("@/server/rails/router.server");
    return { ok: true as const, ...(await ownerTreasury()) };
  });

/** Platform owner only: switches the crypto autopilot, or says what happened to one of its moves that never got a clear answer. */
export const quarterOwnerAutopilot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.union([z.object({ on: z.boolean() }), z.object({ move: z.string().uuid(), happened: z.boolean() })]).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerAutopilot } = await import("@/server/rails/router.server");
    const r = await ownerAutopilot(data, context.userId);
    if (r.ok) { try { await supabaseAdmin.from("quarter_owner_actions").insert({ actor_user_id: context.userId, action: "on" in data ? `crypto_autopilot_${data.on ? "on" : "off"}` : `crypto_move_${data.happened ? "happened" : "did_not_happen"}`, detail: "on" in data ? {} : { move: data.move } }); } catch { /* the change itself stands */ } }
    return r.ok ? { ok: true as const } : { ok: false as const, message: "That no longer applies. Refresh to see where it is." };
  });

/** Platform owner only: settles a crypto sale the bank or the crypto account never answered clearly, or pays the waiting ones now. */
export const quarterOwnerSale = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sale: z.string().uuid().optional(), action: z.enum(["taken", "not_taken", "paid", "retry", "settle"]) }).refine((v) => v.action === "settle" || Boolean(v.sale), "choose a sale").parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerSaleAction } = await import("@/server/rails/router.server");
    const { trustedAppOrigin } = await import("@/server/public-origin");
    const { getRequest } = await import("@tanstack/react-start/server");
    const r = await ownerSaleAction(data.sale ?? null, data.action, trustedAppOrigin(getRequest().url));
    // Every owner change is kept under the person who made it.
    if (r.ok && data.action !== "settle") { try { await supabaseAdmin.from("quarter_owner_actions").insert({ actor_user_id: context.userId, action: `crypto_sale_${data.action}`, detail: { sale: data.sale } }); } catch { /* the change itself stands */ } }
    return r.ok ? { ok: true as const } : { ok: false as const, message: r.error === "not_allowed_now" || /does not apply/.test(r.error ?? "") ? "That no longer applies to this sale. Refresh to see where it is." : "That could not be done. Try again." };
  });

/** Platform owner only: the signature saved for Quarter's side of every agreement. */
export const quarterOwnerSignature = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerSignature } = await import("@/server/rails/agreement.server");
    return ownerSignature(supabaseAdmin);
  });

/** Platform owner only: saves the signature drawn for Quarter's side. Signed agreements keep the one they had. */
export const quarterOwnerSignatureSave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ signature: z.unknown() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { saveOwnerSignature } = await import("@/server/rails/agreement.server");
    return saveOwnerSignature(supabaseAdmin, context.userId, data.signature);
  });

/** Platform owner only: any signed agreement as a PDF. */
export const quarterOwnerAgreementFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ agreement: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { ownerAgreementFile } = await import("@/server/rails/agreement.server");
    return ownerAgreementFile(supabaseAdmin, data.agreement);
  });

/** The owner tells Quarter that something is wrong. Quarter's owner is emailed straight away. */
export const quarterTellQuarter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ message: z.string().trim().min(1).max(1200) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { data: me } = await sb.auth.admin.getUserById(context.userId);
    const { reportProblem } = await import("@/server/rails/problem.server");
    return reportProblem(sb, partner, me?.user?.email ?? null, data.message);
  });


/** Payment links and Quarter Connect on one screen: the business's balance, its links, sellers, payments and payouts. */
export const quarterConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const };
    const { asPartner } = await import("@/server/rails/console.server");
    const get = (path: string) => asPartner(partner.id, "GET", path);
    const [settings, balance, links, accounts, payments, payouts] = await Promise.all([
      get("/connect/settings"), get("/connect/balance"), get("/links?limit=50"), get("/connect/accounts?limit=100"), get("/connect/payments?limit=30"), get("/connect/payouts?limit=20"),
    ]);
    const rows = (r: { status: number; data: any }) => (r.status === 200 && Array.isArray(r.data?.data) ? (r.data.data as any[]) : []);
    return {
      ok: true as const, live: partner.status === "active",
      settings: settings.status === 200 ? {
        hold_hours: Number(settings.data.hold_hours), manual_release: settings.data.manual_release === true,
        price: { percent: Number(settings.data.fees?.payment?.percent ?? 0), min: String(settings.data.fees?.payment?.min ?? "0"), cap: String(settings.data.fees?.payment?.cap ?? "0") },
      } : null,
      balance: balance.status === 200 ? balance.data : null,
      links: rows(links), accounts: rows(accounts), payments: rows(payments), payouts: rows(payouts),
    };
  });

const CONNECT_ACTIONS = {
  link_create: ["POST", "/links", false], link_update: ["PATCH", "/links/:id", false], settings: ["PUT", "/connect/settings", false],
  seller_create: ["POST", "/connect/accounts", true], seller_update: ["PATCH", "/connect/accounts/:id", true],
  release: ["POST", "/connect/payments/:id/release", true], dispute: ["POST", "/connect/payments/:id/dispute", true], dispute_close: ["POST", "/connect/payments/:id/dispute/close", true],
  refund: ["POST", "/connect/payments/:id/refunds", true], payout: ["POST", "/connect/payouts", true], payout_batch: ["POST", "/connect/payouts/batch", true],
} as const;
/** One change on the Connect screen, made through the business's own routes, where every rule is checked again. Owner only. */
export const quarterConnectDo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({
    action: z.enum(Object.keys(CONNECT_ACTIONS) as [keyof typeof CONNECT_ACTIONS, ...(keyof typeof CONNECT_ACTIONS)[]]),
    id: z.string().uuid().optional(), body: z.record(z.string(), z.unknown()).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const [method, path, bank] = CONNECT_ACTIONS[data.action];
    const { partner, refusal } = await manage(context.userId, data.partner, bank);
    if (!partner) return { ok: false as const, status: 403, pending: false, message: refusal?.message ?? NOT_YOURS.message };
    if (path.includes(":id") && !data.id) return { ok: false as const, status: 422, pending: false, message: "Something was missing. Nothing was changed." };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, method, path.replace(":id", data.id ?? ""), data.body ?? {});
    const ok = r.status >= 200 && r.status < 300;
    const issue = Array.isArray(r.data?.issues) && typeof r.data.issues[0]?.message === "string" ? String(r.data.issues[0].message) : null;
    // 202 means the bank has not answered yet: the payout or refund is being processed and will settle by itself.
    return { ok, status: r.status, pending: r.status === 202, message: ok ? "" : String(r.data?.message ?? issue ?? "That could not be done. Nothing was changed.") };
  });

/** Platform owner only: a deliberate decision on a website held by its design review. */
export const quarterOwnerProductReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ partner: z.string().uuid(), action: z.enum(["deliver", "repair", "rebuild"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { consoleAccess } = await import("@/server/rails/console.server");
    if (!(await consoleAccess(supabaseAdmin, context.userId)).admin) return NOT_YOURS;
    const { reviewProduct, rebuildProduct } = await import("@/server/rails/product.server");
    // Built again from nothing, as the kind of product the business now is; the website online stays up meanwhile.
    if (data.action === "rebuild") return rebuildProduct(supabaseAdmin, context.userId, data.partner, await dashboardOrigin());
    return reviewProduct(supabaseAdmin, context.userId, data.partner, data.action, await dashboardOrigin());
  });

/** Owner-only view of this business's approved venture brief. */
export const quarterProductBrief = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return { ok: false as const, message: "This business is not available." };
    const { readProductBrief } = await import("@/server/rails/custard-api.server");
    try { return { ok: true as const, ...await readProductBrief(sb, partner.id) }; }
    catch { return { ok: false as const, message: "Your brief could not be checked. Try again." }; }
  });

/** A business's rewards on one screen: its pool, its rules, what was added and what its customers earned. Owner only. */
export const quarterRewards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { partner } = await open(context.userId, data.partner);
    if (!partner) return { ok: false as const };
    const { asPartner } = await import("@/server/rails/console.server");
    const [desk, activity] = await Promise.all([asPartner(partner.id, "GET", "/rewards"), asPartner(partner.id, "GET", "/rewards/activity?limit=15")]);
    if (desk.status !== 200 || !desk.data?.program) return { ok: false as const };
    return {
      ok: true as const, desk: desk.data as RewardsDesk,
      activity: (activity.status === 200 && Array.isArray(activity.data?.data) ? activity.data.data : []) as RewardActivity[],
      activity_total: activity.status === 200 && typeof activity.data?.total === "number" ? (activity.data.total as number) : null,
    };
  });

const REWARD_ACTIONS = { save: ["PUT", "/rewards/program", false], switch: ["PUT", "/rewards/switches", false], promo: ["POST", "/rewards/promos", false], promo_off: ["POST", "/rewards/promos/:id/off", false], fund: ["POST", "/rewards/fundings", true], check: ["GET", "/rewards/fundings/:id", true], dismiss: ["POST", "/rewards/fundings/:id/dismiss", true] } as const;
/** One change on the Rewards screen, made through the business's own routes, where every rule is checked again. Owner only. */
export const quarterRewardsDo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({
    action: z.enum(Object.keys(REWARD_ACTIONS) as [keyof typeof REWARD_ACTIONS, ...(keyof typeof REWARD_ACTIONS)[]]),
    id: z.string().uuid().optional(), body: z.record(z.string(), z.unknown()).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const [method, path, bank] = REWARD_ACTIONS[data.action];
    const { partner, refusal } = await manage(context.userId, data.partner, bank);
    if (!partner) return { ok: false as const, message: refusal?.message ?? NOT_YOURS.message, funding: null, program: null, promo: null };
    if (path.includes(":id") && !data.id) return { ok: false as const, message: "Something was missing. Nothing was changed.", funding: null, program: null, promo: null };
    const { asPartner } = await import("@/server/rails/console.server");
    const r = await asPartner(partner.id, method, path.replace(":id", data.id ?? ""), method === "GET" ? undefined : data.body ?? {});
    const ok = r.status >= 200 && r.status < 300;
    const issue = Array.isArray(r.data?.issues) && typeof r.data.issues[0]?.message === "string" ? String(r.data.issues[0].message) : null;
    return {
      ok, message: ok ? "" : String(r.data?.message ?? issue ?? "That could not be done. Nothing was changed."),
      funding: (ok && r.data?.funding ? r.data.funding : null) as PublicFunding | null,
      program: (ok && r.data?.program ? r.data.program : null) as Program | null,
      promo: (ok && r.data?.promo ? r.data.promo : null) as PublicPromo | null,
    };
  });

/** What going live costs this business for the services switched on now, what a live one must pay to add, and its custom app quote. */
export const quarterPricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner } = await open(context.userId, data.partner);
    if (!partner) return NOT_YOURS;
    const { pricingOf } = await import("@/server/rails/launch-price.server");
    return pricingOf(sb, partner.id);
  });

/** A live business adds services it did not launch with: opens their invoice. Nothing is switched on until it is paid. Owner only. */
export const quarterAddServices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.extend({ modules: z.array(z.enum(["cards", "dollars", "crypto", "rewards"])).min(1).max(4) }).parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { addServices } = await import("@/server/rails/launch-price.server");
    return addServices(sb, partner.id, data.modules);
  });

/** Opens the invoice for a custom app at its quote. Nothing is built until it is paid. Owner only. */
export const quarterCustomApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Partner.parse(d))
  .handler(async ({ data, context }) => {
    const { sb, partner, refusal } = await manage(context.userId, data.partner);
    if (!partner) return refusal ?? NOT_YOURS;
    const { askCustomApp } = await import("@/server/rails/launch-price.server");
    return askCustomApp(sb, partner.id);
  });
