/**
 * Money from abroad, with I/O (rules in src/lib/quarter-remit.ts).
 *
 * A request is a crypto payment request (USDC on Polygon, settled to naira) carrying the mark `remit`, opened
 * through the same route a business uses for its own checkouts. So one address belongs to one request, a
 * deposit is booked once, one sale is made for it, and the naira goes only to the asker's own bank account.
 * This file adds who may ask, what the asker sees, and the sender's public page, which shows the address and
 * nothing about the asker beyond a short name.
 */
import { REMIT_COIN, REMIT_DAYS, REMIT_NETWORK, REMIT_NETWORK_NAME, REMIT_REFERENCE, RemitCreateInput, cardLink, deskIn, deskOut, deskSummary, payeeName, remitLink, remitRef, remitState, remitView, sendView, type DeskRow, type SenderPage } from "@/lib/quarter-remit";
import { pageLimit } from "@/lib/paging";
import { publicCheckout, publicSale } from "./crypto-ramp";
import type { RampDeps } from "./crypto-ramp.server";

type Partner = { id: string; name: string; fee_schedule?: import("./economics").FeeSchedule };
const origin = () => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How many requests one customer may have waiting, so a wallet is not asked for addresses without end. */
export const MAX_WAITING = 5;

const salesOf = async (sb: any, ids: string[]) => {
  if (!ids.length) return new Map<string, any>();
  const { data } = await sb.from("rails_transactions").select("*").in("id", ids);
  return new Map<string, any>((data ?? []).map((t: any) => [String(t.id), publicSale(t)]));
};
/**
 * What this business's links are for: money from abroad (a remittance product, which may also send abroad) or
 * getting paid in digital dollars (a crypto exchange's merchants). Null for every other product. Read here because
 * the router's own partner row does not carry it.
 */
async function linksFor(sb: any, partnerId: string): Promise<"remit" | "pay" | null> {
  const { data } = await sb.from("rails_partners").select("product_type").eq("id", partnerId).maybeSingle();
  return data?.product_type === "remittance" ? "remit" : data?.product_type === "crypto" ? "pay" : null;
}
const offered = async (sb: any, partnerId: string): Promise<boolean> => (await linksFor(sb, partnerId)) === "remit";

/**
 * The customer routes: `GET /customers/:id/remit` (their requests and their sends abroad), `POST /customers/:id/remit`
 * (a new request), and `POST /customers/:id/remit/sends[/quote]` (sending abroad, in remit-send.server.ts).
 */
export async function handleRemit(req: Request, m: string, seg: string[], p: Partner, d: RampDeps): Promise<Response> {
  const sends = seg[3] === "sends";
  if ((!sends && seg.length !== 3) || (m !== "GET" && m !== "POST")) return d.err(404, "not_found");
  const sb = await d.db();
  const links = await linksFor(sb, p.id);
  // Sending abroad belongs to a remittance product only; a crypto exchange's customers make links to be paid.
  if (!links || (sends && links !== "remit")) return d.err(403, "remit_off", "Money from abroad is not part of this business's product.");
  const c = await d.customerOf(p, seg[1]!);
  if (!c) return d.err(404, "not_found");
  if (sends) return (await import("./remit-send.server")).handleRemitSends(req, m, seg, p, c, d);
  const mine = () => sb.from("rails_crypto_checkouts").select("*").eq("partner_id", p.id).eq("customer_id", c.id).eq("reference", REMIT_REFERENCE);

  if (m === "GET") {
    const { data, error } = await mine().order("created_at", { ascending: false }).limit(40);
    if (error) return d.err(503, "remit_unavailable");
    let rows: any[] = data ?? [];
    // The newest waiting request is asked about again, so money that arrived shows without waiting for the background pass.
    const waiting = rows.find((k) => k.status === "pending" && Date.parse(k.expires_at) > Date.now() && Date.now() - Date.parse(k.checked_at ?? k.created_at) > 20_000);
    if (waiting) {
      await sb.from("rails_crypto_checkouts").update({ checked_at: new Date().toISOString() }).eq("id", waiting.id);
      const { handleCryptoCheckouts } = await import("./crypto-ramp.server");
      await handleCryptoCheckouts(new Request(req.url), "GET", ["crypto", "checkouts", waiting.id], p as any, d).catch(() => undefined);
      rows = (await mine().order("created_at", { ascending: false }).limit(40)).data ?? rows;
    }
    const sales = await salesOf(sb, rows.map((k) => k.sale_id).filter(Boolean));
    const out = links === "remit" ? await (await import("./remit-send.server")).listSends(sb, p, c.id).catch(() => []) : [];
    return d.json({ requests: rows.map((k) => remitView(publicCheckout(k), k.sale_id ? sales.get(String(k.sale_id)) ?? null : null, origin())), sends: out });
  }

  const b = await d.body(req, RemitCreateInput);
  if (b instanceof Response) return b;
  if (c.held_at) return d.err(403, "customer_on_hold");
  if (c.pooled) return d.err(403, "not_allowed");
  // The naira is paid into the asker's own account here, so there must be one before anyone is asked to send money.
  if (!/^\d{10}$/.test(String(c.safehaven_account_number ?? ""))) return d.err(409, "verify_first", "Open your bank account first, so there is somewhere to pay the money into.");
  if (!c.quidax_user_id) return d.err(409, "customer_has_no_crypto_account");
  const { count } = await sb.from("rails_crypto_checkouts").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("customer_id", c.id).eq("reference", REMIT_REFERENCE).eq("status", "pending").gt("expires_at", new Date().toISOString());
  if ((count ?? 0) >= MAX_WAITING) return d.err(429, "too_many_waiting", "Wait for one of your open requests to be paid or to end before making another.");
  const { handleCryptoCheckouts } = await import("./crypto-ramp.server");
  const made = await handleCryptoCheckouts(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
    customer_id: c.id, coin: REMIT_COIN, network: REMIT_NETWORK, ...(b.amount ? { amount: b.amount } : {}), reference: REMIT_REFERENCE,
    metadata: { ...(b.from ? { from: b.from } : {}), ...(b.note ? { note: b.note } : {}) }, settle: "ngn", expires_in_minutes: REMIT_DAYS * 1440, idempotency_key: `remit-${c.id}-${b.key}`,
  }) }), "POST", ["crypto", "checkouts"], p as any, d);
  const out = await made.json().catch(() => null);
  if ((made.status !== 201 && made.status !== 200) || !out?.checkout?.id) return d.json(out ?? { error: "remit_unavailable" }, made.status >= 400 ? made.status : 503);
  // The sender's page shows about how much naira a dollar becomes. It is asked for here, by the signed-in customer, and kept on the
  // request, so the public page never has to ask the crypto provider for a price each time it is opened.
  if (made.status === 201) {
    const { handleCryptoSales } = await import("./crypto-ramp.server");
    const q = await handleCryptoSales(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ coin: REMIT_COIN, amount: b.amount ?? "100" }) }), "POST", ["customers", c.id, "crypto", "sell", "quote"], p as any, d).then((r) => r.json()).catch(() => null);
    if (Number(q?.rate) > 0) await sb.from("rails_crypto_checkouts").update({ metadata: { ...(out.checkout.metadata ?? {}), rate: String(q.rate) } }).eq("id", out.checkout.id).eq("partner_id", p.id);
  }
  return d.json({ request: remitView(out.checkout, null, origin()) }, made.status);
}

// ───────────────────────── the business's own view ─────────────────────────

/**
 * `GET /remit?side=in|out`: what came in from abroad or went out, a page at a time, with the totals for both.
 * Read only: a request is the customer's own, and nothing here can change or pay one.
 */
export async function handleRemitDesk(req: Request, m: string, seg: string[], p: Partner, d: Pick<RampDeps, "json" | "err" | "db">): Promise<Response> {
  if (m !== "GET" || seg.length !== 1) return d.err(404, "not_found");
  const sb = await d.db();
  if (!(await offered(sb, p.id))) return d.err(403, "remit_off", "Money from abroad is not part of this business's product.");
  const q = new URL(req.url).searchParams, side = q.get("side") === "out" ? "out" : "in";
  const limit = pageLimit(q.get("limit")), offset = Math.max(0, Math.min(1_000_000, Math.trunc(Number(q.get("offset")) || 0)));
  const { data: sums, error: failed } = await sb.rpc("rails_remit_summary", { p_partner: p.id });
  if (failed || !sums) return d.err(503, "remit_unavailable");
  const names = async (ids: string[]) => {
    const { data } = ids.length ? await sb.from("rails_customers").select("id, first_name, last_name").eq("partner_id", p.id).in("id", ids) : { data: [] };
    return new Map<string, any>((data ?? []).map((c: any) => [String(c.id), c]));
  };
  let rows: DeskRow[] = [], total = 0;
  if (side === "in") {
    const { data, count, error } = await sb.from("rails_crypto_checkouts").select("*", { count: "exact" }).eq("partner_id", p.id).eq("reference", REMIT_REFERENCE).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + limit - 1);
    if (error) return d.err(503, "remit_unavailable");
    const list: any[] = data ?? [], who = await names([...new Set(list.map((k) => String(k.customer_id)))]), sales = await salesOf(sb, list.map((k) => k.sale_id).filter(Boolean));
    // The link itself is the customer's to share, so the business is not handed it.
    rows = list.map((k) => deskIn({ ...remitView(publicCheckout(k), k.sale_id ? sales.get(String(k.sale_id)) ?? null : null, origin()), link: null }, k, who.get(String(k.customer_id))));
    total = count ?? rows.length;
  } else {
    const { data, count, error } = await sb.from("rails_remit_sends").select("*", { count: "exact" }).eq("partner_id", p.id).neq("state", "ended").order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + limit - 1);
    if (error) return d.err(503, "remit_unavailable");
    const list: any[] = data ?? [], who = await names([...new Set(list.map((r) => String(r.customer_id)))]);
    rows = list.map((r) => deskOut(sendView(r), r, who.get(String(r.customer_id))));
    total = count ?? rows.length;
  }
  return d.json({ summary: deskSummary(sums), side, rows, total, limit, offset });
}

// ───────────────────────── the sender's page ─────────────────────────

/**
 * What a sender sees for one link. Nobody signs in: the link's own id is the only thing they hold, and the page
 * tells them where to send dollars and whether they have arrived. A waiting link is asked about again at most
 * every 20 seconds, whoever opens it.
 */
export async function senderPage(id: string, refresh: boolean): Promise<SenderPage | null> {
  if (!UUID.test(id)) return null;
  const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
  const read = async () => (await (sb as any).from("rails_crypto_checkouts").select("*").eq("id", id).eq("reference", REMIT_REFERENCE).maybeSingle()).data;
  let k = await read();
  if (!k) return null;
  const { data: partner } = await (sb as any).from("rails_partners").select("id, name, status, brand_color, logo_url, product_type").eq("id", k.partner_id).maybeSingle();
  if (!partner || partner.status !== "active" || (partner.product_type !== "remittance" && partner.product_type !== "crypto")) return null;
  const { call } = await import("./bank.server");
  const open = k.status === "pending" && Date.parse(k.expires_at) > Date.now();
  // Every question to the crypto provider (has it arrived, what is today's price) happens only for the one caller who
  // wins this claim, at most every 20 seconds per link. Everyone else is answered from what is saved.
  if (refresh && (open || (k.status !== "pending" && !k.sale_id)) && Date.now() - Date.parse(k.checked_at ?? k.created_at) > 20_000) {
    const { data: claimed } = await (sb as any).from("rails_crypto_checkouts").update({ checked_at: new Date().toISOString() }).eq("id", id).eq("checked_at", k.checked_at).select("id").maybeSingle();
    if (claimed) {
      await call(partner.id, origin(), "GET", `/crypto/checkouts/${id}`).catch(() => undefined);
      k = (await read()) ?? k;
      if (k.status === "pending" && Number(k.received) <= 0) {
        const q = await call(partner.id, origin(), "POST", `/customers/${k.customer_id}/crypto/sell/quote`, { coin: REMIT_COIN, amount: k.amount ? String(k.amount) : "100" }).catch(() => null);
        if (q?.status === 200 && Number(q.data?.rate) > 0) {
          const next = { ...(k.metadata && typeof k.metadata === "object" ? k.metadata : {}), rate: String(q.data.rate) };
          await (sb as any).from("rails_crypto_checkouts").update({ metadata: next }).eq("id", id);
          k = { ...k, metadata: next };
        }
      }
    }
  }
  const { data: sale } = k.sale_id ? await (sb as any).from("rails_transactions").select("*").eq("id", k.sale_id).maybeSingle() : { data: null };
  const { data: c } = await (sb as any).from("rails_customers").select("first_name, last_name").eq("id", k.customer_id).maybeSingle();
  const pub = publicCheckout(k), at = remitState(pub, sale ? publicSale(sale) : null), meta = k.metadata && typeof k.metadata === "object" ? k.metadata : {};
  const waiting = at.state === "waiting" && typeof k.address === "string";
  // An idea of the naira only, from the last saved price: the real one is fixed when the dollars arrive, and the page says so.
  const rate = waiting && Number(meta.rate) > 0 ? String(meta.rate) : null;
  const { onColor, brandLogo } = await import("./hosted");
  const color = typeof partner.brand_color === "string" && /^#[0-9a-f]{6}$/i.test(partner.brand_color) ? partner.brand_color : null;
  return {
    business: { name: String(partner.name), color, on_color: color ? onColor(color) : null, logo: brandLogo(partner.logo_url) },
    kind: partner.product_type === "crypto" ? "pay" : "remit",
    payee: payeeName(c?.first_name, c?.last_name), amount: pub.amount && Number(pub.amount) > 0 ? Number(pub.amount).toFixed(2) : null, note: typeof meta.note === "string" && meta.note ? String(meta.note).slice(0, 80) : null,
    ...at, received: Number(pub.received) > 0 ? Number(pub.received).toFixed(2) : null,
    pay: waiting ? { address: String(k.address), coin: "USDC", network: REMIT_NETWORK_NAME, card: cardLink(k.address, pub.amount, `${remitLink(origin(), id)}?paid=1`) } : null,
    rate, expires_at: k.expires_at ?? null,
    naira: at.state === "paid" && sale && Number(sale.amount) > 0 ? Number(sale.amount).toFixed(2) : null, paid_at: at.state === "paid" ? sale?.updated_at ?? null : null, ref: remitRef(id),
  };
}
