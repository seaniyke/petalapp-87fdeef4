/**
 * What a business still in test mode may try with its key before Quarter approves it: test customers and the
 * hosted page. Pure rules and shapes; `sandbox.server.ts` answers the calls. Nothing here reaches a bank, a card
 * maker, an identity check or money, and a test customer is kept apart from real ones.
 */
export const MAX_TEST_CUSTOMERS = 50;

export type SandboxCall = "create_customer" | "list_customers" | "read_customer" | "open_session";
/** The calls test mode answers with test data. Anything else keeps its own test-mode rule. */
export function sandboxCall(method: string, seg: readonly string[]): SandboxCall | null {
  if (seg[0] === "customers" && seg.length === 1) return method === "POST" ? "create_customer" : method === "GET" ? "list_customers" : null;
  if (seg[0] === "customers" && seg.length === 2) return method === "GET" ? "read_customer" : null;
  if (seg[0] === "sessions" && seg.length === 1) return method === "POST" ? "open_session" : null;
  return null;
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
export const TEST_REFUSAL = "This business is in test mode. Test customers (POST and GET /customers), the hosted page (POST /sessions), payment links and reward rules work now. Bank accounts, cards, crypto and money open once Quarter approves it.";

/** The alert a business sends itself to prove its server hears Quarter and checks the signature. */
export function testAlert(now: number) {
  return { event: "test.ping", test: true, message: "A test alert from Quarter. Nothing happened to any customer or payment.", created_at: new Date(now).toISOString() };
}
