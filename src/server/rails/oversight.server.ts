/**
 * Quarter's owner looking across every business at once: any customer, any payment, and what each business's
 * customer helper has been doing. Reading only, a page at a time (changes are in owner-actions.server.ts), and only ever called for the platform owner
 * (the server function checks that before coming here).
 */
import { helperActivity } from "./custard";
import { OVERSIGHT_PAGE, customerFilter, pageOf, paymentFilter } from "./oversight";

async function names(sb: any, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return out;
  const { data } = await sb.from("rails_partners").select("id, name").in("id", unique);
  for (const p of data ?? []) out.set(String(p.id), String(p.name));
  return out;
}

export async function overseeCustomers(sb: any, input: { q?: string | undefined; page?: number | undefined }) {
  const page = pageOf(input.page), from = (page - 1) * OVERSIGHT_PAGE, filter = customerFilter(input.q);
  let query = sb.from("rails_customers").select("id, partner_id, first_name, last_name, company_name, account_type, email, phone, kyc_level, status, held_at, pooled, created_at", { count: "exact" });
  if (filter) query = query.or(filter);
  const { data, count, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + OVERSIGHT_PAGE - 1);
  if (error) return { ok: false as const, rows: [], total: 0, page };
  const business = await names(sb, (data ?? []).map((r: any) => String(r.partner_id)));
  return {
    ok: true as const, page, total: typeof count === "number" ? count : 0,
    rows: (data ?? []).map((r: any) => ({
      id: String(r.id), partner_id: String(r.partner_id), business: business.get(String(r.partner_id)) ?? "Unknown business",
      name: r.account_type === "business" && r.company_name ? String(r.company_name) : [r.first_name, r.last_name].filter(Boolean).join(" ") || "No name",
      email: typeof r.email === "string" ? r.email : null, phone: typeof r.phone === "string" ? r.phone : null,
      level: Number(r.kyc_level ?? 0), status: String(r.status ?? ""), held: Boolean(r.held_at), holdable: r.pooled !== true, created_at: String(r.created_at),
    })),
  };
}

export async function overseePayments(sb: any, input: { q?: string | undefined; page?: number | undefined }) {
  const page = pageOf(input.page), from = (page - 1) * OVERSIGHT_PAGE, filter = paymentFilter(input.q);
  let query = sb.from("rails_transactions").select("id, partner_id, customer_id, kind, currency, amount, fee, platform_share, partner_share, status, created_at", { count: "exact" });
  if (filter) query = query.or(filter);
  const { data, count, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + OVERSIGHT_PAGE - 1);
  if (error) return { ok: false as const, rows: [], total: 0, page };
  const business = await names(sb, (data ?? []).map((r: any) => String(r.partner_id)));
  return {
    ok: true as const, page, total: typeof count === "number" ? count : 0,
    rows: (data ?? []).map((r: any) => ({
      id: String(r.id), partner_id: String(r.partner_id), business: business.get(String(r.partner_id)) ?? "Unknown business", customer_id: r.customer_id ? String(r.customer_id) : null,
      kind: String(r.kind), currency: String(r.currency ?? "ngn").toLowerCase(), amount: String(r.amount ?? "0"), fee: String(r.fee ?? "0"),
      quarter_share: String(r.platform_share ?? "0"), business_share: String(r.partner_share ?? "0"), status: String(r.status), created_at: String(r.created_at),
    })),
  };
}

/** Each business's customer helper lately, and each built product, from the list Custard AI keeps for Quarter. */
export async function overseeService(sb: any, list: unknown) {
  const [{ data: partners }, { data: products }] = await Promise.all([
    sb.from("rails_partners").select("id, name, custard_workspace_id").not("custard_workspace_id", "is", null).order("name", { ascending: true }).limit(500),
    sb.from("quarter_products").select("partner_id, state, url, price_usd, note, created_at").order("created_at", { ascending: false }).limit(200),
  ]);
  const business = await names(sb, (products ?? []).map((r: any) => String(r.partner_id)));
  const reserve = (list as { platform?: { reserve_balance_cents?: unknown } } | null)?.platform?.reserve_balance_cents;
  return {
    reserve_usd: typeof reserve === "number" && Number.isFinite(reserve) ? (reserve / 100).toFixed(2) : null,
    helpers: (partners ?? []).map((p: any) => ({ partner_id: String(p.id), business: String(p.name), activity: helperActivity(list, String(p.custard_workspace_id)) })),
    products: (products ?? []).map((r: any) => ({ partner_id: String(r.partner_id), business: business.get(String(r.partner_id)) ?? "Unknown business", state: String(r.state), url: typeof r.url === "string" ? r.url : null, price_usd: typeof r.price_usd === "string" ? r.price_usd : null, note: typeof r.note === "string" ? r.note.replace(/_/g, " ") : null, created_at: String(r.created_at) })),
  };
}
