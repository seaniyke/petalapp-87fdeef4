/**
 * Charges live businesses for the days their app was used. The database lists each business and day that had a
 * customer sign in or a money movement and has no charge yet (`quarter_cloud_days_due`); each is then written
 * through the credit ledger once, at that business's own `cloud_day` rule. Run from the watchdog tick.
 */
import { ruleFor } from "./economics";
import { cloudCharge, cloudRef, cloudWindow } from "./cloud-day";
import { chargeCreditOnce } from "./partner-credit.server";
import { withPricing } from "./pricing.server";

export async function sweepCloudDays(sb: any, now = new Date()): Promise<{ due: number; charged: number } | null> {
  const { from, to } = cloudWindow(now);
  const { data, error } = await sb.rpc("quarter_cloud_days_due", { p_from: from, p_to: to });
  if (error || !Array.isArray(data)) return null;
  if (data.length === 0) return { due: 0, charged: 0 };
  const ids = [...new Set(data.map((r: any) => String(r.partner_id)))];
  const { data: partners, error: failed } = await sb.from("rails_partners").select("id, revenue_share_pct, fee_schedule, markups").in("id", ids);
  if (failed || !Array.isArray(partners)) return null;
  const price = new Map<string, string>();
  for (const p of partners) price.set(String(p.id), cloudCharge(ruleFor("cloud_day", (await withPricing(sb, p)).fee_schedule)));
  let charged = 0;
  for (const row of data) {
    const id = String(row.partner_id), usd = price.get(id), ref = cloudRef(typeof row.day === "string" ? row.day.slice(0, 10) : null);
    if (!usd || !ref) continue;
    if ((await chargeCreditOnce(sb, id, "cloud", usd, ref, { day: ref.slice(6) })) === "charged") charged += 1;
  }
  return { due: data.length, charged };
}
