/**
 * What a business still in test mode may try with its key before Quarter approves it: test customers and the
 * hosted page. Pure rules and shapes; `sandbox.server.ts` answers the calls. Nothing here reaches a bank, a card
 * maker, an identity check or money, and a test customer is kept apart from real ones.
 */
export const MAX_TEST_CUSTOMERS = 50;

/** How many test cards, payment requests and payments one business may keep. */
export const MAX_TEST_OBJECTS = 200;
export const MAX_TEST_CARDS_PER_CUSTOMER = 5;

export type SandboxCall = "create_customer" | "list_customers" | "read_customer" | "open_session"
  | "cardholder" | "create_card" | "list_cards" | "read_card" | "set_card" | "activate_crypto"
  | "create_checkout" | "read_checkout" | "create_payment" | "read_payment" | "test_pay";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * The calls test mode answers with test data. Anything else keeps its own test-mode rule: moving money, bank
 * accounts, identity checks, card details, loading a card, sellers, payouts and refunds all wait for approval.
 */
export function sandboxCall(method: string, seg: readonly string[]): SandboxCall | null {
  const [a, b, c, d] = seg, n = seg.length, get = method === "GET", post = method === "POST";
  if (a === "customers") {
    if (n === 1) return post ? "create_customer" : get ? "list_customers" : null;
    if (n === 2) return get ? "read_customer" : null;
    if (n === 3 && c === "cardholder") return post ? "cardholder" : null;
    if (n === 3 && c === "cards") return post ? "create_card" : get ? "list_cards" : null;
    if (n === 4 && c === "crypto" && d === "activate") return post ? "activate_crypto" : null;
    return null;
  }
  if (a === "sessions" && n === 1) return post ? "open_session" : null;
  if (a === "cards" && n === 2 && ID.test(b ?? "")) return get ? "read_card" : method === "PATCH" ? "set_card" : null;
  if (a === "crypto" && b === "checkouts") return n === 2 && post ? "create_checkout" : n === 3 && get ? "read_checkout" : null;
  if (a === "connect" && b === "payments") return n === 2 && post ? "create_payment" : n === 3 && get && ID.test(c ?? "") ? "read_payment" : null;
  if (a === "test" && b === "pay" && n === 2) return post ? "test_pay" : null;
  return null;
}

export type TestObjectRow = { id: string; customer_id: string | null; kind: string; data: Record<string, any>; created_at: string };
/** A test card as a stored card row: no number that could be mistaken for a real one, and nothing to spend. */
export function testCardRow(o: TestObjectRow) {
  return { id: o.id, customer_id: o.customer_id, card_name: null, brand: o.data["brand"] ?? "Verve", masked_pan: "000000******0000", expiry_month: "12", expiry_year: "2099", status: o.data["status"] === "inactive" ? "inactive" : "active", frozen_reason: null, currency: "NGN", type: "virtual", funding: o.data["funding"] === "float" ? "float" : "account", created_at: o.created_at };
}
/** A test crypto payment request as a stored one: it never has an address, because a real address could take real coins. */
export function testCheckoutRow(o: TestObjectRow) {
  return { ...o.data, id: o.id, customer_id: o.customer_id, address: null, destination_tag: null, sale_id: null, created_at: o.created_at };
}
/** A test payment as a stored one: it never has a bank account to pay into. */
export function testPaymentRow(o: TestObjectRow) {
  return { ...o.data, id: o.id, link_id: null, fee: "0", refunded: "0", account_number: null, payer: null, created_at: o.created_at };
}
/** The signed alert sent when a test payment is marked as paid: the real event's name and fields, marked as a test. */
export function testPaidAlert(v: { id: string; reference: string | null; amount: string; fee: string; net: string; status: string; paid_at: string | null }) {
  return { type: "connect.payment.paid", test: true, data: { id: v.id, reference: v.reference, amount: v.amount, fee: v.fee, net: v.net, currency: "ngn", status: v.status, paid_at: v.paid_at } };
}

export type TestCustomerRow = { id: string; external_ref: string; first_name: string; last_name: string; email: string; phone: string; country: string | null; created_at: string };
/** A test customer in the same shape as a real one, marked `test`, with no account anywhere. */
export function testCustomer(c: TestCustomerRow) {
  return {
    id: c.id, external_ref: c.external_ref, account_type: "individual", funding: "account", business: null,
    first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, country: c.country ?? "NG", status: "active", on_hold: false,
    bank_account: null, crypto_account: false, setup_issues: {}, created_at: c.created_at,
    banking: { status: "unactivated", account_number: null }, crypto: { status: "unactivated" },
    identity: { status: "unverified", verified_at: null }, level: 0, test: true,
  };
}

/** The signed alert sent when a test crypto payment request is marked as paid: a deposit alert with its `checkout` block, marked as a test. */
export function testDepositAlert(v: { id: string; customer_id: string | null; coin: string; network: string; amount: string | null; received: string; reference: string | null; metadata: Record<string, unknown>; status: string }) {
  return { type: "deposit.successful", test: true, data: { id: `test_${v.id}`, customer_id: v.customer_id, kind: "crypto_deposit", amount: v.received, currency: v.coin, fee: "0", status: "successful", coin: v.coin, network: v.network, txid: null, checkout: { id: v.id, reference: v.reference, metadata: v.metadata, amount: v.amount, received: v.received, status: v.status } } };
}

/** What every test answer says beside its data, so nobody mistakes it for a real customer or real money. */
export const TEST_NOTE = "Test mode: this is a test customer. No bank, card, identity check or money is involved until Quarter approves this business.";

/** The hosted page a test session opens: the business's own service link, which runs with practice money while it is testing. */
export function testSession(input: { id: string; url: string; capabilities: string[]; return_url: string | null; minutes: number; now: number; frame_origins: string[] }) {
  return {
    id: input.id, capabilities: input.capabilities, return_url: input.return_url,
    expires_at: new Date(input.now + input.minutes * 60_000).toISOString(), created_at: new Date(input.now).toISOString(),
    url: input.url, level: 2, frame_origins: input.frame_origins, test: true,
  };
}

/** What a test-mode business is told when it asks for something that waits for approval. */
export const TEST_REFUSAL = "This business is in test mode. Test customers, the hosted page, test cards, test crypto payment requests, test payments, payment links and reward rules work now. Bank accounts, card details, moving money, sellers, payouts and refunds open once Quarter approves it.";

/** The alert a business sends itself to prove its server hears Quarter and checks the signature. */
export function testAlert(now: number) {
  return { event: "test.ping", test: true, message: "A test alert from Quarter. Nothing happened to any customer or payment.", created_at: new Date(now).toISOString() };
}
