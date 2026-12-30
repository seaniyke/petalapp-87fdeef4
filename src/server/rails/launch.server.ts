/**
 * Going live with I/O: whether a business's launch is paid, and the figures the studio shows beside it. The
 * price itself is paid through an invoice by bank transfer (golive.server.ts), never from here.
 *
 * The domain's own price is never folded in: it is paid where the domain is bought, separately.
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
    /** Whether the built web app is finished and ready for the owner to view. */
    product_ready: launch.product?.state === "ready",
    customers,
    slots_left: launch.product && !launch.paid ? Math.max(0, 10 - customers) : previewSlots(partner.status, customers),
  };
}
