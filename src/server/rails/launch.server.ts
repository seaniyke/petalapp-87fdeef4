/**
 * Going live with I/O: paying the launch fee from a business's credit, and the figures the studio shows beside
 * it. The charge is one per business, ever, and the database settles it in one call, so a double tap, a retry or
 * two people paying at the same instant can never take the fee twice, take it without marking the business, or
 * hand back credit for a fee that was actually paid.
 *
 * The domain's own price is never folded in here: it is paid where the domain is bought, separately.
 */
import { LAUNCH_FEE_USD, launchFeeFor, launchPaid, previewSlots } from "./launch";

/**
 * The fee this business pays: its built product's price step when it has one ready, else the own-address fee.
 * Null when the product could not be read: a built product must never slip through at the smaller fee.
 */
async function feeOf(sb: any, partnerId: string): Promise<string | null> {
  const { data, error } = await sb.from("quarter_products").select("state, price_usd").eq("partner_id", partnerId).maybeSingle();
  return error ? null : launchFeeFor(data);
}

/** What the studio shows about going live: the fee, whether it is paid, and how many accounts a preview may still open. */
export async function launchFacts(sb: any, partner: { id: string; status: string; launch_paid_at?: string | null }) {
  const fee = await feeOf(sb, partner.id);
  const { count } = await sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", partner.id).neq("account_type", "business");
  const customers = typeof count === "number" ? count : 0;
  return {
    fee_usd: fee ?? LAUNCH_FEE_USD,
    paid: launchPaid(partner),
    paid_at: typeof partner.launch_paid_at === "string" ? partner.launch_paid_at : null,
    customers,
    slots_left: previewSlots(partner.status, customers),
  };
}

/** The ledger balance the database answered with, shown to two decimals whatever shape it arrives in. */
const dollars = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n.toFixed(2) : "0.00";
};

/**
 * Takes the launch fee from a business's credit once, and marks its bank allowed on its own address. A business
 * that already paid is told so without another charge; one whose credit cannot cover the fee is refused and
 * nothing is written.
 */
export async function payLaunch(sb: any, partner: { id: string; launch_paid_at?: string | null }) {
  if (launchPaid(partner)) return { ok: true as const, already: true, paid_at: String(partner.launch_paid_at) };
  const fee = await feeOf(sb, partner.id);
  if (fee === null) return { ok: false as const, code: "not_charged", message: "The fee could not be taken from your credit just now. Nothing was changed. Try again." };
  const { data, error } = await sb.rpc("settle_quarter_launch", { p_partner: partner.id, p_fee: fee });
  if (error || !data || typeof data !== "object") {
    return { ok: false as const, code: "not_charged", message: "The fee could not be taken from your credit just now. Nothing was changed. Try again." };
  }
  const settled = data as { status?: unknown; balance?: unknown; paid_at?: unknown };
  if (settled.status === "paid") return { ok: true as const, already: false, paid_at: String(settled.paid_at ?? new Date().toISOString()) };
  if (settled.status === "already") return { ok: true as const, already: true, paid_at: String(settled.paid_at ?? "") };
  if (settled.status === "insufficient") {
    return { ok: false as const, code: "insufficient_credit", message: `Going live costs $${fee} in credit and you have $${dollars(settled.balance)}. Add credit and try again.` };
  }
  return { ok: false as const, code: "not_found", message: "Your business could not be found. Nothing was changed." };
}
