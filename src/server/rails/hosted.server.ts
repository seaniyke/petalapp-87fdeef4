/**
 * The hosted wallet page: what a live session link shows its customer, and the level upgrade they can start from
 * it. Everything is read for the session's own customer only. Payments from the page live in bank.server.ts.
 */
import { leadOf, type Lead } from "@/lib/quarter-thrift";
import { cleanDesign, type AppDesign } from "@/lib/quarter-app-design";
import { LIST_PAGE } from "@/lib/paging";
import { publicBalance, publicStatement } from "./banking";
import { publicCard } from "./cards";
import { brandColor, brandLogo, onColor, frameAncestors, hostedAccount, hostedActivity, hostedCards, showsWallet, supportAgent, upgradeState, type UpgradeState } from "./hosted";
import { customerInsights, type Insight } from "./insights";
import { moneyFacts, pinState, type PinState } from "./bank.server";
import { nextStep, publicLadder } from "./levels";
import type { publicLevel } from "./levels";
import { levelRules, levelState, shownLevel } from "./levels.server";
import { safeHaven, sha256Hex } from "./providers.server";
import { beginCheck, hostedSession, latest, liveSession, syncVerification, type HostedView, type VerificationDeps } from "./verification.server";

type Forward = VerificationDeps["forward"];
export type HostedWallet = {
  /** `on_color` is the readable text colour (black or white) for the partner's accent colour. */
  /** `id` and `live` tell the assistant which business this is and whether real money moves here. */
  partner: { id: string; live: boolean; name: string | null; color: string | null; on_color: string | null; logo: string | null; design?: AppDesign | null };
  first_name: string | null;
  /** The name the customer signs in with, when they have chosen one. */
  username: string | null;
  /** Quarter's own number for this customer, told to the business's assistant so it knows who it is talking to. */
  customer_id: string;
  return_url: string | null;
  level: ReturnType<typeof publicLevel>;
  upgrade: { state: UpgradeState; verify_url: string | null };
  /** `undefined` section = this session may not show it; `null` = it could not be loaded just now. */
  account?: ReturnType<typeof hostedAccount>;
  /** Whether the customer has a bank account at all (false = not opened yet, rather than unreachable). */
  has_bank: boolean;
  activity?: ReturnType<typeof hostedActivity> | null;
  cards?: ReturnType<typeof hostedCards>;
  support: { agent: string } | null;
  /** Set when this page may move money: whether the customer has a PIN yet, and where a PIN code would be sent. */
  payments: PinState | null;
  /** Things worth telling the customer now, worked out from their own figures. */
  insights: Insight[];
  /** Whether the built-in assistant is on for this page. */
  assistant: boolean;
  /** Which further screens this page may show. */
  sections: { crypto: boolean; dollars: boolean };
  /** What the business's product is built around: the home screen opens on it. Absent or null = the general app. */
  lead?: Lead | null;
  /** True when the customer signed in themselves on the business's banking address (so they can sign out). */
  signed_in: boolean;
  /** The customer may write to the business's own team here; `unread` is an answer they have not opened. */
  help?: { unread: boolean };
};
export type HostedPage = { kind: "identity"; view: HostedView } | { kind: "wallet"; wallet: HostedWallet };

const has = (s: { capabilities?: unknown }, cap: string) => Array.isArray(s.capabilities) && s.capabilities.includes(cap);

/** What the page at a session link shows: the wallet when the session may show money, otherwise the identity check alone. */
export async function hostedPage(token: string, sb: any, forward: Forward): Promise<HostedPage> {
  const s = await liveSession(token, sb);
  if (!s || !showsWallet(s.capabilities)) return { kind: "identity", view: await hostedSession(token, sb, forward) };
  return { kind: "wallet", wallet: await hostedWalletOf(s, sb, forward) };
}
/** The wallet view of a session already found: the same allow-listed projection, for the page and for a built app's view-only pass. */
export async function hostedWalletOf(s: any, sb: any, forward: Forward): Promise<HostedWallet> {
  void sb.from("rails_sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", s.id).then(() => undefined, () => undefined);

  const { data: partner } = await sb.from("rails_partners").select("name, status, brand_color, logo_url, support_agent_id, assistant_enabled, thrift, savings, akawo, product_type, app_design").eq("id", s.partner_id).maybeSingle();
  let v = await latest(sb, s.customer_id);
  if (v && (v.status === "pending" || v.status === "in_review")) v = (await syncVerification(sb, v, forward)).row;
  const held = await levelState(sb, s.customer_id);
  const c = held?.customer ?? {};
  const ev = held?.evidence ?? { identity: false, address: false };
  const open = v && (v.status === "pending" || v.status === "in_review") ? v : null;
  const state = upgradeState(nextStep(c, ev), open, v?.status === "declined", has(s, "identity"));
  const design = cleanDesign(partner?.app_design), color = brandColor(partner?.brand_color) ?? brandColor(design?.color);
  const wallet: HostedWallet = {
    partner: { id: String(s.partner_id), live: partner?.status === "active", name: partner?.name ?? null, color, on_color: color ? onColor(color) : null, logo: brandLogo(partner?.logo_url), ...(design ? { design } : {}) },
    first_name: c.first_name ?? null, username: typeof c.username === "string" ? c.username : null, customer_id: String(s.customer_id), return_url: s.return_url ?? null, has_bank: Boolean(c.safehaven_account_id),
    level: held ? await shownLevel(sb, held) : null,
    upgrade: { state, verify_url: state === "in_progress" && typeof open?.provider_url === "string" && open.provider_url.startsWith("https://") ? open.provider_url : null },
    support: has(s, "support") && supportAgent(partner?.support_agent_id) ? { agent: supportAgent(partner?.support_agent_id)! } : null,
    payments: has(s, "payments") && held ? await pinState(sb, c) : null,
    insights: [], sections: { crypto: has(s, "crypto"), dollars: has(s, "usd") }, lead: leadOf(partner), assistant: has(s, "assistant") && partner?.assistant_enabled === true, signed_in: s.opened_by === "customer",
  };

  if (has(s, "account") && held) {
    const { hasUnread } = await import("./support.server");
    wallet.help = { unread: await hasUnread(sb, String(s.partner_id), String(s.customer_id)).catch(() => false) };
  }
  if (has(s, "account")) {
    wallet.account = null; wallet.activity = c.safehaven_account_id ? null : [];
    if (c.safehaven_account_id) {
      const id = encodeURIComponent(c.safehaven_account_id);
      const [bal, st] = await Promise.all([safeHaven("GET", `/accounts/${id}`), safeHaven("GET", `/accounts/${id}/statement?page=0&limit=10`)]);
      if (bal.ok && bal.data?.data) wallet.account = hostedAccount(publicBalance(bal.data.data, c.savings_locked));
      if (st.ok && Array.isArray(st.data?.data)) wallet.activity = hostedActivity(publicStatement(st.data.data, await (await import("./banking.server")).billsForStatement(sb, s.partner_id, s.customer_id, st.data.data)), LIST_PAGE, s.opened_by === "customer");
    }
  }
  let cardRows: any[] = [];
  if (has(s, "cards")) {
    const { data } = await sb.from("rails_cards").select("*").eq("partner_id", s.partner_id).eq("customer_id", s.customer_id).order("created_at", { ascending: false });
    cardRows = data ?? [];
    wallet.cards = hostedCards(cardRows.map(publicCard));
  }
  if (wallet.level && held) {
    const rules = await levelRules(sb);
    const facts = await moneyFacts(sb, s.customer_id).catch(() => null);
    const next = wallet.level.next ? publicLadder(rules).find((r) => r.level === wallet.level!.next!.level) ?? null : null;
    if (facts) wallet.insights = customerInsights({
      balance: wallet.account?.balance ?? null, level: wallet.level, next, canUpgrade: state === "available" || state === "declined",
      sentToday: facts.sentToday, month: facts.month, cards: has(s, "cards") ? (wallet.cards ?? []).map((k, i) => ({ currency: k.currency, status: k.status, frozen_reason: cardRows[i]?.frozen_reason ?? null })) : [],
      payments: wallet.payments !== null, hasPin: wallet.payments?.has_pin ?? false,
    });
  }
  return wallet;
}

export type UpgradeStart = { url: string | null; error: "expired" | "not_allowed" | "nothing_to_do" | "in_review" | "too_many_attempts" | "unavailable" | null };

/**
 * Starts the customer's next level check from the wallet page and returns where to send them. Only a live link
 * the partner opened with identity checks may do this, and the usual daily cap on checks applies.
 */
export async function startHostedUpgrade(token: string, returnUrl: string, sb: any, forward: Forward): Promise<UpgradeStart> {
  return startUpgradeFor(await liveSession(token, sb), returnUrl, sb, forward);
}
/** The same for a session already found (a built app's pass names its session, not the session's secret). */
export async function startUpgradeFor(s: any, returnUrl: string, sb: any, forward: Forward): Promise<UpgradeStart> {
  if (!s) return { url: null, error: "expired" };
  if (!has(s, "identity")) return { url: null, error: "not_allowed" };
  const held = await levelState(sb, s.customer_id);
  const next = held && held.level !== null ? nextStep(held.customer, held.evidence) : null;
  if (!held || !next || next.via !== "hosted_session") return { url: null, error: "nothing_to_do" };
  const target: 2 | 3 = next.level === 3 ? 3 : 2;
  const began = await beginCheck(sb, s.partner_id, held.customer, target, returnUrl, forward);
  if ("error" in began) return { url: null, error: began.error[0] === 429 ? "too_many_attempts" : "unavailable" };
  await sb.from("rails_sessions").update({ target_level: target }).eq("id", s.id);
  const v = began.v;
  if (v?.status === "in_review") return { url: null, error: "in_review" };
  if (v?.status === "pending" && typeof v.provider_url === "string" && v.provider_url.startsWith("https://")) return { url: v.provider_url, error: null };
  return { url: null, error: v?.status === "verified" ? null : "unavailable" };
}

/** The framing rule for the page at this link: only the partner's listed websites may show it inside their own page. */
export async function framePolicyFor(token: string, sb: any): Promise<string> {
  try {
    if (!/^qs_[A-Za-z0-9]{40}$/.test(token)) return frameAncestors([]);
    const { data: s } = await sb.from("rails_sessions").select("partner_id").eq("token_hash", await sha256Hex(token)).maybeSingle();
    if (!s) return frameAncestors([]);
    const { data: p } = await sb.from("rails_partners").select("embed_origins").eq("id", s.partner_id).maybeSingle();
    return frameAncestors(p?.embed_origins);
  } catch { return frameAncestors([]); }
}
