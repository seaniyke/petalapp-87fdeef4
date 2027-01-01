/**
 * Test mode for a business's own product: answers the first calls an integration makes (a customer, then the
 * hosted page) with test data. It never calls a provider and never writes beside real customers.
 */
import { CustomerInput } from "./identity";
import { SessionInput } from "./verification";
import { frameOrigins, sessionMinutes } from "./hosted";
import { customerSearchTerm } from "./console";
import { MAX_TEST_CUSTOMERS, TEST_NOTE, sandboxCall, testCustomer, testSession, type TestCustomerRow } from "./sandbox";

export type SandboxDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: any) => Promise<T | Response>;
  db: () => Promise<any>;
  origin: (req: Request) => string;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = "id, external_ref, first_name, last_name, email, phone, country, created_at";

/** Null when the call is not one test mode answers; the caller then applies the ordinary test-mode rule. */
export async function handleSandbox(req: Request, m: string, seg: readonly string[], p: { id: string }, d: SandboxDeps): Promise<Response | null> {
  const call = sandboxCall(m, seg);
  if (!call) return null;
  const sb = await d.db();
  const table = () => sb.from("rails_test_customers");

  if (call === "list_customers") {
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
    if (!UUID.test(id)) return d.err(404, "not_found");
    const { data, error } = await table().select(COLS).eq("partner_id", p.id).eq("id", id).maybeSingle();
    if (error) return d.err(503, "customer_store_unavailable");
    return data ? d.json({ customer: testCustomer(data as TestCustomerRow), test: true }) : d.err(404, "not_found");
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
