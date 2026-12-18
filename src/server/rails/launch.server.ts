/**
 * Going live with I/O: paying the launch fee from a business's credit, and the figures the studio shows beside
 * it. The charge is one per business, ever, named by `launchRef`, so a double tap or a retry never takes twice.
 *
 * The domain's own price is never folded in here: it is paid where the domain is bought, separately.
 */
import { LAUNCH_FEE_USD, launchPaid, launchRef, previewSlots } from "./launch";
import { creditBalance } from "./partner-credit.server";

/** What the studio shows about going live: the fee, whether it is paid, and how many accounts a preview may still open. */
export async function launchFacts(sb: any, partner: { id: string; status: string; launch_paid_at?: string | null }) {
  const { count } = await sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", partner.id).neq("account_type", "business");
  const customers = typeof count === "number" ? count : 0;
  return {
    fee_usd: LAUNCH_FEE_USD,
    paid: launchPaid(partner),
    paid_at: typeof partner.launch_paid_at === "string" ? partner.launch_paid_at : null,
    customers,
    slots_left: previewSlots(partner.status, customers),
  };
}

/**
 * Takes the launch fee from a business's credit once, and marks its bank allowed on its own address. A business
 * that already paid is told so without another charge; one whose credit cannot cover the fee is refused and
 * nothing is marked.
 */
export async function payLaunch(sb: any, partner: { id: string; launch_paid_at?: string | null }) {
  if (launchPaid(partner)) return { ok: true as const, already: true, paid_at: String(partner.launch_paid_at) };
  const balance = await creditBalance(sb, partner.id);
  const have = balance ? Number(balance.balance) : null;
  if (have !== null && have < Number(LAUNCH_FEE_USD)) {
    return { ok: false as const, code: "insufficient_credit", message: `Going live costs $${LAUNCH_FEE_USD} in credit and you have $${balance?.balance ?? "0.00"}. Add credit and try again.` };
  }
  const { chargeCreditOnce } = await import("./partner-credit.server");
  const made = await chargeCreditOnce(sb, partner.id, "launch", LAUNCH_FEE_USD, launchRef(partner.id), { fee_usd: LAUNCH_FEE_USD });
  if (made === "nothing" || made === "failed") return { ok: false as const, code: "not_charged", message: "The fee could not be taken from your credit just now. Nothing was changed. Try again." };
  const { data, error } = await sb.from("rails_partners")
    .update({ launch_paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", partner.id).is("launch_paid_at", null).select("launch_paid_at").maybeSingle();
  if (error || !data) {
    // The charge landed but the mark did not: put the credit back so a business is never left paying for nothing.
    await sb.from("rails_partner_credits").insert({ partner_id: partner.id, amount_usd: LAUNCH_FEE_USD, kind: "adjustment", ref: `${launchRef(partner.id)}-undo`, details: { note: "Launch fee returned: the address could not be marked." } });
    return { ok: false as const, code: "not_saved", message: "Your credit was returned. The address could not be marked; try again." };
  }
  return { ok: true as const, already: false, paid_at: String(data.launch_paid_at) };
}
