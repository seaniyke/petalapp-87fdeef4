/**
 * Custard AI spending straight from a business's Quarter credit (rules in custard-credit.ts). Every request is
 * signed like Custard AI's notices; nothing is read before the signature checks out. The balance check and the
 * charge are one database step, once per reference, and a charge is refused when the credit does not cover it.
 */
import { verifyCustardSignature } from "./custard";
import { BalanceInput, RefundInput, SpendInput, creditAnswer, isCreditAction, outcome } from "./custard-credit";
import { mayCall } from "./console";
import { ruleFor } from "./economics";
import { supportCharge } from "./partner-credit";

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const MAX_BODY = 8 * 1024;

export async function handleCustardCredit(request: Request, sb: any, action: string): Promise<Response> {
  if (!isCreditAction(action)) return json({ ok: false, error: "not_found" }, 404);
  const secret = process.env["QUARTER_CUSTARD_WEBHOOK_SECRET"];
  if (!secret) return json({ ok: false, error: "not_configured" }, 503);
  const body = await request.text();
  if (body.length > MAX_BODY) return json({ ok: false, error: "too_large" }, 413);
  if (!(await verifyCustardSignature(request.headers.get("x-custard-signature"), body, secret, Math.floor(Date.now() / 1000)))) return json({ ok: false, error: "invalid_signature" }, 401);
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return json({ ok: false, error: "invalid_body" }, 400); }
  const parsed = (action === "spend" ? SpendInput : action === "refund" ? RefundInput : BalanceInput).safeParse(raw);
  if (!parsed.success) return json({ ok: false, error: "invalid_body" }, 400);
  const input = parsed.data as { workspace_id: string; reference?: string; amount_cents?: number; what?: string };

  try {
    const { data: partner, error: partnerError } = await sb.from("rails_partners").select("id, status").eq("custard_workspace_id", input.workspace_id.toLowerCase()).maybeSingle();
    if (partnerError) return json({ ok: false, error: "unavailable" }, 503);
    if (!partner) return json({ ok: false, error: "not_linked" }, 404);
    if (!mayCall(partner.status)) return json({ ok: false, error: "business_not_open" }, 403);
    const { platformSchedule } = await import("./pricing.server");
    const rule = ruleFor("support_resolution", await platformSchedule(sb));

    if (action === "balance") {
      const { data, error } = await sb.rpc("rails_partner_credit_balance", { p_partner: partner.id });
      if (error) return json({ ok: false, error: "unavailable" }, 503);
      return json({ ok: true, ...creditAnswer(data, rule) }, 200);
    }

    const ref = input.reference!, cents = input.amount_cents!;
    if (action === "spend") {
      const usd = supportCharge(cents, "USD", rule);
      if (!usd) return json({ ok: false, error: "invalid_amount" }, 422);
      const { data, error } = await sb.rpc("rails_custard_spend", {
        p_partner: partner.id, p_ref: ref, p_cost_cents: cents, p_charge: usd,
        p_details: { markup_pct: Number(rule.cost_markup_pct ?? 0), ...(input.what ? { what: input.what } : {}) },
      });
      // No answer from the database is not a refusal: the same reference sent again charges once.
      if (error || !data) { console.error("custard direct spend not answered", String(error?.code ?? "unknown")); return json({ ok: false, error: "unavailable" }, 503); }
      const o = outcome(data.state);
      if (data.state === "spent") {
        // The owner hears once per dip that credits are low or used up; this never changes the charge.
        try { await (await import("./credit-email.server")).emailCreditNotice(sb, partner.id); } catch { /* the notice is best effort */ }
      }
      return json({ ok: o.ok, ...(o.error ? { error: o.error } : { state: data.state }), ...(data.balance == null ? {} : creditAnswer(data.balance, rule)) }, o.status);
    }

    const { data, error } = await sb.rpc("rails_custard_refund", { p_partner: partner.id, p_ref: ref, p_cents: cents });
    if (error || !data) { console.error("custard direct return not answered", String(error?.code ?? "unknown")); return json({ ok: false, error: "unavailable" }, 503); }
    const o = outcome(data.state);
    return json({ ok: o.ok, ...(o.error ? { error: o.error } : { state: data.state }), ...(data.balance == null ? {} : creditAnswer(data.balance, rule)) }, o.status);
  } catch (e) {
    console.error("custard direct credit failed", action, e instanceof Error ? e.name : "unknown");
    return json({ ok: false, error: "unavailable" }, 503);
  }
}
