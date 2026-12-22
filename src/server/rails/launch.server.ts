/**
 * Going live with I/O: paying the launch fee from a business's credit, and the figures the studio shows beside
 * it. Each bank address and built product has its own once-only charge, and the database settles it in one call, so a double tap, a retry or
 * two people paying at the same instant can never take the fee twice, take it without marking the business, or
 * hand back credit for a fee that was actually paid.
 *
 * The domain's own price is never folded in here: it is paid where the domain is bought, separately.
 */
import { launchFeeFor, previewSlots } from "./launch";

/**
 * The fee this business pays: its built product's price step when it has one ready, else the own-address fee.
 * Null when the product could not be read: a built product must never slip through at the smaller fee.
 */
async function launchOf(sb: any, partner: { id: string; launch_paid_at?: string | null }) {
  const { data, error } = await sb.from("quarter_products").select("state, price_usd, paid_at, trial_started_at").eq("partner_id", partner.id).maybeSingle();
  const fee = error ? null : launchFeeFor(data);
  const paidAt = error ? null : data ? data.paid_at : partner.launch_paid_at;
  return { fee, paid: typeof paidAt === "string" && paidAt.length > 0, paid_at: typeof paidAt === "string" ? paidAt : null, product: data };
}

/** Whether this business has paid for its launch. Null when it could not be read, so nothing is unlocked on a guess. */
export async function launchPaid(sb: any, partner: { id: string; launch_paid_at?: string | null }): Promise<boolean | null> {
  const launch = await launchOf(sb, partner);
  return launch.fee === null && !launch.product ? null : launch.paid;
}

/** What the studio shows about going live, refusing a payment while the product or price is not ready. */
export async function launchFacts(sb: any, partner: { id: string; status: string; launch_paid_at?: string | null }) {
  const launch = await launchOf(sb, partner);
  const { count } = await sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", partner.id).neq("account_type", "business");
  const customers = typeof count === "number" ? count : 0;
  return {
    fee_usd: launch.fee,
    available: launch.fee !== null,
    paid: launch.paid,
    paid_at: launch.paid_at,
    /** Whether this business has a built product, which is launched from the studio rather than by domain name. */
    built: Boolean(launch.product),
    customers,
    slots_left: launch.product && !launch.paid ? Math.max(0, 10 - customers) : previewSlots(partner.status, customers),
  };
}

/** The ledger balance the database answered with, shown to two decimals whatever shape it arrives in. */
const dollars = (value: unknown) => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n.toFixed(2) : "0.00";
};

/**
 * Takes the launch fee from a business's credit once, and marks its bank allowed on its own address. A bank address
 * payment never substitutes for a later built product payment; one whose credit cannot cover the fee is refused and
 * nothing is written.
 */
export async function payLaunch(sb: any, partner: { id: string; launch_paid_at?: string | null }) {
  const { fee } = await launchOf(sb, partner);
  if (fee === null) return { ok: false as const, code: "not_charged", message: "The fee could not be taken from your credit just now. Nothing was changed. Try again." };
  const { data, error } = await sb.rpc("settle_quarter_launch", { p_partner: partner.id, p_fee: fee });
  if (error || !data || typeof data !== "object") {
    return { ok: false as const, code: "not_charged", message: "The fee could not be taken from your credit just now. Nothing was changed. Try again." };
  }
  const settled = data as { status?: unknown; balance?: unknown; paid_at?: unknown };
  if (settled.status === "paid") return { ok: true as const, already: false, paid_at: String(settled.paid_at ?? new Date().toISOString()) };
  if (settled.status === "already") return { ok: true as const, already: true, paid_at: String(settled.paid_at ?? "") };
  if (settled.status === "not_ready" || settled.status === "fee_changed") return { ok: false as const, code: "not_charged", message: "Your product or its price is not ready yet. Nothing was charged. Try again in a moment." };
  if (settled.status === "insufficient") {
    return { ok: false as const, code: "insufficient_credit", message: `That costs $${fee} in credit and you have $${dollars(settled.balance)}. Add credit and try again.` };
  }
  return { ok: false as const, code: "not_found", message: "Your business could not be found. Nothing was changed." };
}
