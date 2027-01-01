/**
 * Test mode for a business's own product: answers the first calls an integration makes (a customer, then the
 * hosted page) with test data. It never calls a provider and never writes beside real customers.
 */
import { CustomerInput } from "./identity";
import { SessionInput } from "./verification";
import { frameOrigins, sessionMinutes } from "./hosted";
import { customerSearchTerm } from "./console";
import { CardInput, CardStatusInput, CardholderInput, brandOffered, BRAND_REFUSAL, publicCard, withBalance } from "./cards";
import { CheckoutInput, publicCheckout } from "./crypto-ramp";
import { PaymentInput, paymentView } from "./connect";
import { z } from "zod";
import { MAX_TEST_CARDS_PER_CUSTOMER, MAX_TEST_CUSTOMERS, MAX_TEST_OBJECTS, TEST_NOTE, sandboxCall, testCardRow, testCheckoutRow, testCustomer, testDepositAlert, testPaidAlert, testPaymentRow, testSession, type TestCustomerRow, type TestObjectRow } from "./sandbox";

export type SandboxDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: any) => Promise<T | Response>;
  db: () => Promise<any>;
  origin: (req: Request) => string;
  /** Sends one signed alert to the business's own server; true when accepted or when it has no address saved. */
  forward: (partnerId: string, event: unknown) => Promise<boolean>;
};
const TestPayInput = z.object({ payment_id: z.string().uuid().optional(), checkout_id: z.string().uuid().optional() }).strict().refine((b) => Boolean(b.payment_id) !== Boolean(b.checkout_id), "Send payment_id or checkout_id, one of them");
const OBJ = "id, customer_id, kind, data, created_at";
const NOTHING_REAL = "Test mode: nothing here can take or move real money.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = "id, external_ref, first_name, last_name, email, phone, country, created_at";

/** Null when the call is not one test mode answers; the caller then applies the ordinary test-mode rule. */
export async function handleSandbox(req: Request, m: string, seg: readonly string[], p: { id: string; card_funding?: string | null; webhook_url?: string | null }, d: SandboxDeps): Promise<Response | null> {
  const call = sandboxCall(m, seg);
  if (!call) return null;
  const sb = await d.db();
  const table = () => sb.from("rails_test_customers");

  if (call === "list_customers") {
    // A built product on trial has real customers of its own: its list stays theirs.
    const { count: real, error: realError } = await sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", p.id);
    if (realError) return d.err(503, "customer_store_unavailable");
    if ((real ?? 0) > 0) return null;
    const u = new URL(req.url);
    const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 25) || 25));
    const offset = Math.max(0, Math.floor(Number(u.searchParams.get("offset") ?? 0)) || 0);
    const level = u.searchParams.get("level");
    if (level !== null && level !== "" && !/^[0-3]$/.test(level)) return d.err(422, "invalid_level");
    // Every test customer is at level 0.
    if (level && level !== "0") return d.json({ data: [], total: 0, limit, offset, test: true });
    let q = table().select(COLS, { count: "exact" }).eq("partner_id", p.id).order("created_at", { ascending: false }).order("id", { ascending: true }).range(offset, offset + limit - 1);
    const term = customerSearchTerm(u.searchParams.get("q"));
    if (term) q = q.or(["first_name", "last_name", "email", "phone", "external_ref"].map((c) => `${c}.ilike.%${term}%`).join(","));
    const { data, count, error } = await q;
    if (error) return d.err(503, "customer_store_unavailable");
    return d.json({ data: ((data ?? []) as TestCustomerRow[]).map(testCustomer), total: count ?? null, limit, offset, test: true });
  }

  if (call === "read_customer") {
    const id = seg[1] ?? "";
    if (!UUID.test(id)) return null;
    const { data, error } = await table().select(COLS).eq("partner_id", p.id).eq("id", id).maybeSingle();
    if (error) return d.err(503, "customer_store_unavailable");
    // Not a test customer: the ordinary read answers, so a trial product's own customer still opens.
    return data ? d.json({ customer: testCustomer(data as TestCustomerRow), test: true }) : null;
  }

  if (call === "create_customer") {
    // The same checks as a real customer, so a request that passes here passes once the business is live.
    const b = await d.body<any>(req, CustomerInput);
    if (b instanceof Response) return b;
    if (b.account_type === "business") return d.err(403, "approval_required", "Company accounts open once Quarter approves this business. Test with a person for now.");
    const mine = () => table().select(COLS).eq("partner_id", p.id).eq("external_ref", b.external_ref).maybeSingle();
    const { data: existing, error: readError } = await mine();
    if (readError) return d.err(503, "customer_store_unavailable");
    if (existing) return d.json({ customer: testCustomer(existing as TestCustomerRow), replayed: true, test: true, note: TEST_NOTE });
    const { count, error: countError } = await table().select("id", { count: "exact", head: true }).eq("partner_id", p.id);
    if (countError) return d.err(503, "customer_store_unavailable");
    if ((count ?? 0) >= MAX_TEST_CUSTOMERS) return d.err(403, "test_limit_reached", `Test mode keeps up to ${MAX_TEST_CUSTOMERS} test customers. Reuse one by its external_ref, or apply to go live.`);
    // Identity numbers and codes are never kept or sent anywhere in test mode.
    const { data: made, error } = await table().insert({ partner_id: p.id, external_ref: b.external_ref, first_name: b.first_name, last_name: b.last_name, email: b.email, phone: b.phone, country: b.country }).select(COLS).maybeSingle();
    if (error || !made) {
      // Two requests for the same person at once: the second answers with the first one's customer.
      const { data: again } = await mine();
      if (again) return d.json({ customer: testCustomer(again as TestCustomerRow), replayed: true, test: true, note: TEST_NOTE });
      return d.err(503, "customer_store_unavailable");
    }
    return d.json({ customer: testCustomer(made as TestCustomerRow), test: true, note: TEST_NOTE }, 201);
  }

  const things = () => sb.from("rails_test_objects");
  const person = async (id: string): Promise<TestCustomerRow | null | "unavailable"> => {
    if (!UUID.test(id)) return null;
    const { data, error } = await table().select(COLS).eq("partner_id", p.id).eq("id", id).maybeSingle();
    return error ? "unavailable" : (data as TestCustomerRow | null);
  };
  const thing = async (kind: string, id: string): Promise<TestObjectRow | null | "unavailable"> => {
    if (!UUID.test(id)) return null;
    const { data, error } = await things().select(OBJ).eq("partner_id", p.id).eq("kind", kind).eq("id", id).maybeSingle();
    return error ? "unavailable" : (data as TestObjectRow | null);
  };
  /** Keeps one test thing under its request key: the same key again answers with the first one. */
  const keep = async (kind: string, key: string, customer: string | null, data: Record<string, unknown>): Promise<{ row: TestObjectRow; replayed: boolean } | Response> => {
    const mine = () => things().select(OBJ).eq("partner_id", p.id).eq("kind", kind).eq("idempotency_key", key).maybeSingle();
    const { data: old, error: readError } = await mine();
    if (readError) return d.err(503, "test_store_unavailable");
    if (old) return { row: old as TestObjectRow, replayed: true };
    const { count, error: countError } = await things().select("id", { count: "exact", head: true }).eq("partner_id", p.id);
    if (countError) return d.err(503, "test_store_unavailable");
    if ((count ?? 0) >= MAX_TEST_OBJECTS) return d.err(403, "test_limit_reached", `Test mode keeps up to ${MAX_TEST_OBJECTS} test cards, payment requests and payments. Reuse one, or apply to go live.`);
    const { data: made, error } = await things().insert({ partner_id: p.id, kind, idempotency_key: key, customer_id: customer, data }).select(OBJ).maybeSingle();
    if (made && !error) return { row: made as TestObjectRow, replayed: false };
    const { data: again } = await mine();
    return again ? { row: again as TestObjectRow, replayed: true } : d.err(503, "test_store_unavailable");
  };
  const cardView = (o: TestObjectRow) => withBalance(publicCard(testCardRow(o)), "0.00");
  const checkoutView = (o: TestObjectRow) => ({ ...publicCheckout(testCheckoutRow(o)), address_status: "test_mode", test: true });
  const paymentOf = (o: TestObjectRow) => ({ ...paymentView(testPaymentRow(o)), test: true });

  if (call === "cardholder" || call === "create_card" || call === "list_cards" || call === "activate_crypto") {
    const c = await person(seg[1] ?? "");
    if (c === "unavailable") return d.err(503, "customer_store_unavailable");
    if (!c) return d.err(404, "not_found");
    if (call === "activate_crypto") return d.json({ customer: { ...testCustomer(c), crypto: { status: "test_mode" } }, test: true, note: "Test mode: no crypto account was opened. Once you are live, this call opens the customer's own wallet." });
    if (call === "cardholder") {
      const b = await d.body<any>(req, CardholderInput);
      if (b instanceof Response) return b;
      // The date of birth, address and identity number are checked and then dropped: nothing is kept or sent.
      return d.json({ cardholder_id: `test_${c.id}`, status: "active", test: true }, 201);
    }
    if (call === "list_cards") {
      const { data, error } = await things().select(OBJ).eq("partner_id", p.id).eq("kind", "card").eq("customer_id", c.id).order("created_at", { ascending: false }).limit(50);
      if (error) return d.err(503, "cards_unavailable");
      return d.json({ data: ((data ?? []) as TestObjectRow[]).map(cardView), test: true });
    }
    let peek: any = null;
    try { peek = await req.clone().json(); } catch { /* reported by the schema below */ }
    if (typeof peek?.currency === "string" && peek.currency.toUpperCase() === "USD") return d.err(403, "approval_required", "Dollar cards open once Quarter approves this business. Test with a naira card for now.");
    const b = await d.body<any>(req, CardInput);
    if (b instanceof Response) return b;
    if (!brandOffered(b.brand)) return d.err(422, "card_brand_unavailable", BRAND_REFUSAL);
    const { count, error: countError } = await things().select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("kind", "card").eq("customer_id", c.id);
    if (countError) return d.err(503, "cards_unavailable");
    const kept = await keep("card", b.idempotency_key, c.id, { brand: b.brand ?? "Verve", status: "active", funding: p.card_funding === "float" ? "float" : "account" });
    if (kept instanceof Response) return kept;
    if (!kept.replayed && (count ?? 0) >= MAX_TEST_CARDS_PER_CUSTOMER) {
      await things().delete().eq("partner_id", p.id).eq("id", kept.row.id);
      return d.err(403, "test_limit_reached", `A test customer keeps up to ${MAX_TEST_CARDS_PER_CUSTOMER} test cards.`);
    }
    const card = cardView(kept.row);
    return d.json({ card, balance: card.balance, ...(kept.replayed ? { replayed: true } : { fee: "0.00", fee_collection: "test" }), test: true, note: "Test mode: this card cannot pay anywhere and has no number to show. Card details open once you are live." }, kept.replayed ? 200 : 201);
  }

  if (call === "read_card" || call === "set_card") {
    const o = await thing("card", seg[1] ?? "");
    if (o === "unavailable") return d.err(503, "cards_unavailable");
    if (!o) return d.err(404, "not_found");
    if (call === "read_card") { const card = cardView(o); return d.json({ card, balance: card.balance, live: false, test: true }); }
    const b = await d.body<any>(req, CardStatusInput);
    if (b instanceof Response) return b;
    const data = { ...o.data, status: b.status };
    const { error } = await things().update({ data }).eq("partner_id", p.id).eq("id", o.id);
    if (error) return d.err(503, "cards_unavailable");
    const card = cardView({ ...o, data });
    return d.json({ card, balance: card.balance, test: true });
  }

  if (call === "create_checkout") {
    const b = await d.body<any>(req, CheckoutInput);
    if (b instanceof Response) return b;
    const c = await person(b.customer_id);
    if (c === "unavailable") return d.err(503, "customer_store_unavailable");
    if (!c) return d.err(404, "customer_not_found", "In test mode, use the id of a customer made with POST /customers.");
    const kept = await keep("checkout", b.idempotency_key, c.id, { coin: b.coin, network: b.network, amount: b.amount ?? null, received: "0", status: "pending", settle: b.settle, reference: b.reference ?? null, metadata: b.metadata ?? {}, expires_at: new Date(Date.now() + b.expires_in_minutes * 60_000).toISOString(), paid_at: null });
    if (kept instanceof Response) return kept;
    return d.json({ checkout: checkoutView(kept.row), ...(kept.replayed ? { replayed: true } : {}), test: true, note: "Test mode: there is no address, so no coins can be sent. Mark it as paid with POST /test/pay and checkout_id." }, kept.replayed ? 200 : 201);
  }
  if (call === "read_checkout") {
    const o = await thing("checkout", seg[2] ?? "");
    if (o === "unavailable") return d.err(503, "test_store_unavailable");
    return o ? d.json({ checkout: checkoutView(o), test: true }) : d.err(404, "not_found");
  }

  if (call === "create_payment") {
    const b = await d.body<any>(req, PaymentInput);
    if (b instanceof Response) return b;
    const kept = await keep("payment", b.idempotency_key, null, { amount: String(b.amount), reference: b.reference ?? null, shares: [], hold_hours: b.hold_hours ?? 24, manual_release: b.manual_release === true, metadata: b.metadata ?? {}, status: "awaiting", expires_at: new Date(Date.now() + 30 * 60_000).toISOString(), paid_at: null });
    if (kept instanceof Response) return kept;
    return d.json({ payment: paymentOf(kept.row), ...(kept.replayed ? { replayed: true } : {}), test: true, note: "Test mode: there is no bank account to pay into, your price and seller shares are not worked out, and no money is taken. Mark it as paid with POST /test/pay and payment_id." }, kept.replayed ? 200 : 201);
  }
  if (call === "read_payment") {
    const o = await thing("payment", seg[2] ?? "");
    if (o === "unavailable") return d.err(503, "payment_store_unavailable");
    return o ? d.json({ payment: paymentOf(o), test: true }) : d.err(404, "not_found");
  }

  if (call === "test_pay") {
    const b = await d.body<any>(req, TestPayInput);
    if (b instanceof Response) return b;
    const kind = b.payment_id ? "payment" : "checkout";
    const o = await thing(kind, b.payment_id ?? b.checkout_id);
    if (o === "unavailable") return d.err(503, "test_store_unavailable");
    if (!o) return d.err(404, "not_found");
    const paid = o.data["paid_at"] != null;
    const now = new Date().toISOString();
    const data = paid ? o.data : kind === "payment" ? { ...o.data, status: "held", paid_at: now, release_at: new Date(Date.now() + Number(o.data["hold_hours"] ?? 24) * 3_600_000).toISOString() }
      : { ...o.data, status: "paid", paid_at: now, received: o.data["amount"] ?? "0" };
    if (!paid) {
      const { error } = await things().update({ data }).eq("partner_id", p.id).eq("id", o.id);
      if (error) return d.err(503, "test_store_unavailable");
    }
    const row = { ...o, data };
    // One signed alert, in the real event's shape, the first time only; whether the business's server took it is said plainly.
    const tell = async (event: unknown) => paid ? "not_repeated" : !p.webhook_url ? "no_address_saved" : (await d.forward(p.id, event)) ? "delivered" : "not_accepted";
    if (kind === "checkout") {
      const checkout = checkoutView(row);
      const alert = await tell(testDepositAlert(checkout));
      return d.json({ checkout, ...(paid ? { replayed: true } : {}), alert, test: true, note: NOTHING_REAL });
    }
    const view = paymentOf(row);
    const alert = await tell(testPaidAlert(view));
    return d.json({ payment: view, ...(paid ? { replayed: true } : {}), alert, test: true, note: NOTHING_REAL });
  }

  // open_session
  const b = await d.body<any>(req, SessionInput);
  if (b instanceof Response) return b;
  const [{ data: c, error: ce }, { data: look, error: pe }] = await Promise.all([
    table().select(COLS).eq("partner_id", p.id).eq("id", b.customer_id).maybeSingle(),
    sb.from("rails_partners").select("site_slug, site_host, embed_origins").eq("id", p.id).maybeSingle(),
  ]);
  if (ce || pe) return d.err(503, "session_store_unavailable");
  if (!c) return d.err(404, "customer_not_found", "In test mode, use the id of a customer made with POST /customers.");
  const url = look?.site_host ? `https://${look.site_host}` : look?.site_slug ? `${d.origin(req)}/bank/${look.site_slug}` : null;
  if (!url) return d.err(409, "service_link_missing", "Save your service link in Set up first, then open a session.");
  const session = testSession({ id: crypto.randomUUID(), url, capabilities: b.capabilities, return_url: b.return_url ?? null, minutes: sessionMinutes(b.capabilities, b.expires_in_minutes), now: Date.now(), frame_origins: frameOrigins(look?.embed_origins) });
  return d.json({
    session, customer: { id: c.id, identity: { status: "unverified", verified_at: null }, level: null }, verification: null,
    test: true, note: "Test mode: this link opens your customer pages with practice money. No identity check starts and nobody is signed in as a real customer.",
  }, 201);
}
