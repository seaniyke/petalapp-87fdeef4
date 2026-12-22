/**
 * Adding credit by bank transfer. A row is reserved in `rails_credit_topups` before the bank is asked for a
 * temporary account, which settles into the platform's own Safe Haven account. Credit is added only by
 * `confirm_rails_credit_topup`, from the bank's own record of the payment (never from what an alert says), once
 * per request. An alert, the dashboard and the background pass all go through `reconcileTopup`.
 */
import { verifiedPayment } from "./collections.server";
import { hmacHex, safeEqual, safeHaven, safeHavenBaseUrl } from "./providers.server";
import { creditBalance } from "./partner-credit.server";
import { InvoiceTopupInput, TOPUP_MAX_PER_HOUR, TOPUP_MINUTES, TopupInput, publicTopup, reusable, topupNaira } from "./credit-topup";
import { usdFx } from "./usd-cards.server";

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_NOW = "Payments can't be taken right now. Try again in a little while.";
const reply = (data: unknown, status: number) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Opens (or gives back) the temporary account a business pays into for `amount_usd` dollars of credit. */
export async function startTopup(sb: any, partnerId: string, input: unknown, invoice?: { id: string }) {
  // A transfer opened to pay an invoice is for exactly what is missing, and is tied to that invoice.
  const parsed = (invoice ? InvoiceTopupInput : TopupInput).safeParse(input);
  if (!parsed.success) return fail("invalid_amount", "Choose an amount first.");
  const b = parsed.data, now = Date.now();
  const settlement = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "", secret = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  if (!/^\d{10}$/.test(settlement) || secret.length < 16) return fail("not_configured", NOT_NOW);

  const { data: recent, error: readError } = await sb.from("rails_credit_topups").select("*").eq("partner_id", partnerId)
    .gte("created_at", new Date(now - 3_600_000).toISOString()).order("created_at", { ascending: false }).limit(20);
  if (readError) return fail("unavailable", NOT_NOW);
  const rows: any[] = recent ?? [];
  const same = rows.find((r) => r.idempotency_key === b.key) ?? rows.find((r) => reusable(r, b.amount_usd, now) && (r.invoice_id ?? null) === (invoice?.id ?? null));
  if (same) {
    // Asking again for an amount whose account the owner cancelled brings that account back.
    if (same.dismissed_at) await sb.from("rails_credit_topups").update({ dismissed_at: null, updated_at: new Date().toISOString() }).eq("id", same.id);
    return { ok: true as const, topup: publicTopup(same, now) };
  }
  if (rows.length >= TOPUP_MAX_PER_HOUR) return fail("too_many", "You have opened several payment accounts in the last hour. Use one of them, or try again later.");

  let rate: string | null = null;
  try { rate = (await usdFx(sb, "buy"))?.base ?? null; } catch { rate = null; }
  const naira = rate ? topupNaira(b.amount_usd, rate) : null;
  if (!rate || !naira) return fail("no_rate", NOT_NOW);

  // Reserved before the bank is asked, so a repeat of the same press can never open a second account.
  const { data: row, error: reserved } = await sb.from("rails_credit_topups")
    .insert({ partner_id: partnerId, idempotency_key: b.key, amount_usd: b.amount_usd, amount_ngn: naira, rate, ...(invoice ? { invoice_id: invoice.id } : {}) }).select("*").single();
  if (reserved || !row) {
    if (reserved?.code !== "23505") return fail("unavailable", NOT_NOW);
    const { data: old } = await sb.from("rails_credit_topups").select("*").eq("partner_id", partnerId).eq("idempotency_key", b.key).maybeSingle();
    return old ? { ok: true as const, topup: publicTopup(old, now) } : fail("unavailable", NOT_NOW);
  }

  const token = await hmacHex(secret, `credit-topup:${row.id}`);
  let result;
  try {
    result = await safeHaven("POST", "/virtual-accounts", {
      validFor: TOPUP_MINUTES * 60, amountControl: "Fixed", amount: Number(naira),
      // Fixed, server-made address and settlement account: nothing here comes from the page.
      callbackUrl: `https://api.custardai.dev/api/public/rails/webhooks/credit-topups?id=${row.id}&token=${encodeURIComponent(token)}`,
      externalReference: row.id,
      settlementAccount: { bankCode: safeHavenBaseUrl().includes("sandbox") ? "999240" : "090286", accountNumber: settlement },
    });
  } catch {
    await sb.from("rails_credit_topups").update({ status: "unknown", updated_at: new Date().toISOString() }).eq("id", row.id);
    return fail("bank_unreachable", "The bank did not answer. Nothing was charged; try again.");
  }
  const v = result.data?.data;
  const valid = result.ok && (!result.data?.statusCode || result.data.statusCode === 200) && typeof v?._id === "string"
    && /^\d{10}$/.test(v?.accountNumber ?? "") && Number.isFinite(Date.parse(v?.expiryDate));
  if (!valid) {
    await sb.from("rails_credit_topups").update({ status: result.ok || result.status >= 500 || result.status === 408 ? "unknown" : "failed", updated_at: new Date().toISOString() }).eq("id", row.id);
    return fail("bank_refused", "The bank could not open a payment account. Nothing was charged; try again.");
  }
  const { data: saved, error: saveError } = await sb.from("rails_credit_topups")
    .update({ status: "pending", provider_account_id: v._id, account_number: v.accountNumber, account_name: String(v.accountName ?? ""), expires_at: v.expiryDate, updated_at: new Date().toISOString() })
    .eq("id", row.id).select("*").single();
  // The account exists but could not be saved: it is never shown, so nobody can pay into it.
  if (saveError || !saved) return fail("unavailable", NOT_NOW);
  return { ok: true as const, topup: publicTopup(saved, Date.now()) };
}

/**
 * Asks the bank whether this request was paid and, when it was, adds the credit (once, in the database).
 * "waiting" = no payment seen; "unavailable" = the bank or the database could not be read just now.
 */
export async function reconcileTopup(sb: any, row: any): Promise<{ outcome: "settled" | "waiting" | "unavailable"; row: any }> {
  // A receipt that could not be sent when the payment was confirmed is tried again while the top-up is a day old or less.
  if (row?.status === "paid" && typeof row.paid_at === "string" && Date.now() - Date.parse(row.paid_at) < 86_400_000) {
    try { await (await import("./credit-email.server")).emailCreditReceipt(sb, row); } catch { /* the receipt is best effort */ }
  }
  if (!row?.provider_account_id || row.status !== "pending") return { outcome: row?.status === "paid" || row?.status === "review" ? "settled" : "waiting", row };
  let result;
  try { result = await safeHaven("GET", `/virtual-accounts/${encodeURIComponent(row.provider_account_id)}/transaction`); } catch { return { outcome: "unavailable", row }; }
  if (!result.ok) return { outcome: result.status === 404 ? "waiting" : "unavailable", row };
  const payment = verifiedPayment(row, result.data?.data);
  if (!payment) return { outcome: "waiting", row };
  const { data: settled, error } = await sb.rpc("confirm_rails_credit_topup", { p_topup: row.id, p_session: payment.session, p_amount: payment.amount, p_paid_at: payment.paidAt });
  if (error || !settled) { console.error("credit top-up not confirmed", error?.code ?? "unknown"); return { outcome: "unavailable", row }; }
  // The receipt goes out once per paid top-up, whichever path saw the payment first; it never fails the top-up.
  if (settled.status === "paid") { try { await (await import("./credit-email.server")).emailCreditReceipt(sb, settled); } catch { /* the receipt is best effort */ } }
  // Money sent for an invoice pays that invoice, whichever path saw the payment first. A miss here is tried again when the owner looks.
  if (settled.status === "paid" && settled.invoice_id) { try { await (await import("./golive.server")).settleFromTopup(sb, settled); } catch { /* settled on the next look */ } }
  return { outcome: "settled", row: settled };
}

/** One request of this business, checked with the bank first while it is still waiting. */
export async function checkTopup(sb: any, partnerId: string, id: string) {
  if (!UUID.test(id)) return fail("not_found", "That payment could not be found.");
  const { data: row, error } = await sb.from("rails_credit_topups").select("*").eq("partner_id", partnerId).eq("id", id).maybeSingle();
  if (error) return fail("unavailable", NOT_NOW);
  if (!row) return fail("not_found", "That payment could not be found.");
  const { row: latest } = await reconcileTopup(sb, row);
  return { ok: true as const, topup: publicTopup(latest, Date.now()), credit: await creditBalance(sb, partnerId) };
}

/**
 * The owner cancelled a payment account on their screen, so it is not shown again. The bank is asked once more
 * first: a payment that already arrived is shown as paid instead. The request itself stays open with the bank
 * until it closes, so money sent after cancelling is still added as credit.
 */
export async function dismissTopup(sb: any, partnerId: string, id: string) {
  if (!UUID.test(id)) return fail("not_found", "That payment could not be found.");
  const { data: row, error } = await sb.from("rails_credit_topups").select("*").eq("partner_id", partnerId).eq("id", id).maybeSingle();
  if (error) return fail("unavailable", "That could not be cancelled just now. Try again.");
  if (!row) return fail("not_found", "That payment could not be found.");
  const { row: latest } = await reconcileTopup(sb, row);
  if (latest.status === "pending") {
    const { error: saveError } = await sb.from("rails_credit_topups").update({ dismissed_at: new Date().toISOString() }).eq("id", row.id).eq("partner_id", partnerId).eq("status", "pending");
    if (saveError) return fail("unavailable", "That could not be cancelled just now. Try again.");
  }
  return { ok: true as const, cancelled: latest.status === "pending", topup: publicTopup(latest, Date.now()) };
}

/** The bank's alert for one temporary account. Only the address's own secret is trusted; the payment is read from the bank. */
export async function handleTopupWebhook(req: Request, sb: any): Promise<Response> {
  const url = new URL(req.url), id = url.searchParams.get("id") ?? "", secret = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  if (!UUID.test(id) || secret.length < 16 || !safeEqual(url.searchParams.get("token") ?? "", await hmacHex(secret, `credit-topup:${id}`))) return reply({ error: "bad_token" }, 401);
  let payload: any;
  try { payload = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
  if (payload?.type !== "virtualAccount.transfer") return reply({ error: "invalid_event" }, 422);
  const { data: row, error } = await sb.from("rails_credit_topups").select("*").eq("id", id).maybeSingle();
  if (error) return reply({ error: "store_unavailable" }, 503);
  if (!row) return reply({ error: "not_found" }, 404);
  const { outcome } = await reconcileTopup(sb, row);
  // Anything short of settled is answered as a failure, so the bank sends the alert again.
  return outcome === "settled" ? reply({ ok: true }, 200) : reply({ error: "payment_not_confirmed" }, 503);
}

/** Background pass: requests still waiting from the last day are checked with the bank, in case an alert never arrived. */
export async function sweepCreditTopups(sb: any, limit = 10): Promise<number> {
  const { data: rows, error } = await sb.from("rails_credit_topups").select("*").eq("status", "pending")
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString())
    // An account that closed over an hour ago can no longer be paid into; the dashboard still checks it when opened.
    .gte("expires_at", new Date(Date.now() - 3_600_000).toISOString()).order("updated_at", { ascending: true }).limit(limit);
  if (error) throw new Error("credit_topups_unavailable");
  let settled = 0;
  for (const row of rows ?? []) {
    const r = await reconcileTopup(sb, row);
    if (r.outcome === "settled") settled += 1;
    // Moves it to the back of the queue, so a long list is worked through in turn.
    else await sb.from("rails_credit_topups").update({ updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending");
  }
  return settled;
}
