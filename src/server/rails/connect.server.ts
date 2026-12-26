/**
 * Quarter Connect and payment links (rules in connect.ts). Money is collected into the platform's own bank account
 * and tracked only by the Connect records: a payment counts once the bank's own record proves it, a payout or a
 * refund is written down before the bank is asked, and an unclear answer is looked up, never sent again.
 */
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hmacHex, safeEqual, safeHaven, safeHavenBaseUrl } from "./providers.server";
import { computeFee, fromUnits, ruleFor, toUnits, type FeeSchedule } from "./economics";
import { withPricing } from "./pricing.server";
import { verifiedPayment } from "./collections.server";
import {
  AccountInput, AccountPatch, BatchInput, LinkInput, LinkPatch, NoteInput, PAY_WINDOW_MINUTES, PayerNote, PaymentInput, PayoutInput, RefundInput, SLUG, SettingsInput,
  accountView, holdOf, linkOpen, linkView, payAmount, payerOf, paymentView, payoutView, publicLinkView, publicPaymentView, refundDestination, refundView,
  sameName, sentState, slugFrom, splitShares, type Split, DEFAULT_HOLD_HOURS,
} from "./connect";

type P = { id: string; name: string; status: string; fee_schedule?: FeeSchedule | null };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const no = (status: number, code: string, message?: string) => reply({ error: code, ...(message ? { message } : {}) }, status);
const sb = (): any => supabaseAdmin;
const UUID = z.string().uuid();
const origin = () => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
const kobo = (u: bigint) => toUnits(fromUnits(u, 2));
const SETTINGS = "id, name, status, brand_color, connect_hold_hours, connect_manual_release, settlement_bank_code, settlement_account_number, settlement_account_name";
/** How many unpaid accounts one link may have open at once. */
const MAX_OPEN_PER_LINK = 25;
const MAIN = () => process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "";

async function parse<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<z.output<S> | Response> {
  let raw: unknown;
  try { raw = await req.json(); } catch { return no(400, "invalid_json"); }
  const r = schema.safeParse(raw);
  return r.success ? r.data : reply({ error: "invalid_request", issues: r.error.issues }, 422);
}
const page = (u: URL) => { const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit")) || 25)), at = Math.max(0, Number(u.searchParams.get("offset")) || 0); return { limit, at }; };

/** The business's own account: where its part of every payment goes, paid out to its registered payout account. */
async function businessAccount(partnerId: string, name: string): Promise<any | null> {
  const db = sb();
  const { data: have } = await db.from("rails_connect_accounts").select("*").eq("partner_id", partnerId).eq("is_business", true).maybeSingle();
  if (have) return have;
  const { data: made } = await db.from("rails_connect_accounts").insert({ partner_id: partnerId, is_business: true, name }).select("*").maybeSingle();
  return made ?? (await db.from("rails_connect_accounts").select("*").eq("partner_id", partnerId).eq("is_business", true).maybeSingle()).data ?? null;
}
async function balances(partnerId: string): Promise<Map<string, any> | null> {
  const { data, error } = await sb().rpc("rails_connect_balances", { p_partner: partnerId });
  return error ? null : new Map((Array.isArray(data) ? data : []).map((b: any) => [b.account_id, b]));
}
/** Every seller named in a split is this business's own and switched on; the business itself is never named. */
async function splitsOk(partnerId: string, splits: readonly Split[]): Promise<boolean> {
  if (!splits.length) return true;
  const { data } = await sb().from("rails_connect_accounts").select("id").eq("partner_id", partnerId).eq("is_business", false).eq("status", "active").in("id", splits.map((s) => s.account_id));
  return (data?.length ?? 0) === splits.length;
}

// ───────────────────────────── taking a payment ─────────────────────────────

type Start = { amount: string; key: string; reference?: string | undefined; splits: readonly Split[]; link?: any; metadata?: Record<string, unknown>; payerNote?: Record<string, unknown>; hold?: { hold_hours?: number | undefined; manual_release?: boolean | undefined } };
/** Opens the account a payer sends the money to. Reserved under the key first; an unclear answer is never asked again. */
async function startPayment(p: P, s: Start): Promise<{ payment: any; status: number } | Response> {
  const db = sb();
  const { data: old, error: readError } = await db.from("rails_connect_payments").select("*").eq("partner_id", p.id).eq("idempotency_key", s.key).maybeSingle();
  if (readError) return no(503, "payment_store_unavailable");
  if (old) return { payment: old, status: old.status === "provisioning" || old.status === "unknown" ? 202 : 200 };
  const main = MAIN(), secret = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  if (!/^\d{10}$/.test(main) || secret.length < 16) return no(503, "payments_not_configured");
  const { data: settings } = await db.from("rails_partners").select(SETTINGS).eq("id", p.id).maybeSingle();
  const biz = await businessAccount(p.id, p.name);
  if (!settings || !biz) return no(503, "payment_store_unavailable");
  if (!(await splitsOk(p.id, s.splits))) return no(422, "seller_not_found", "A seller in this split does not exist or is paused.");
  const amount = fromUnits(toUnits(s.amount), 2);
  const fee = kobo(computeFee(amount, ruleFor("connect_payment", p.fee_schedule)));
  if (fee >= toUnits(amount)) return no(422, "amount_below_fee", "This amount is smaller than the fee on it.");
  const shares = splitShares(amount, fee, s.splits, biz.id);
  if (!shares) return no(422, "split_exceeds_amount", "The fixed shares add up to more than the payment after the fee.");
  const hold = holdOf(s.link ?? null, settings, s.hold);
  const { data: pay, error: reserved } = await db.from("rails_connect_payments").insert({
    partner_id: p.id, link_id: s.link?.id ?? null, idempotency_key: s.key, reference: s.reference ?? s.link?.reference ?? null, amount, fee: fromUnits(fee, 2), shares,
    hold_hours: hold.hold_hours, manual_release: hold.manual_release, metadata: s.metadata ?? {}, payer_note: s.payerNote ?? {},
  }).select("*").single();
  if (reserved) {
    if (reserved.code !== "23505") return no(503, "payment_store_unavailable");
    const { data: again } = await db.from("rails_connect_payments").select("*").eq("partner_id", p.id).eq("idempotency_key", s.key).maybeSingle();
    return again ? { payment: again, status: 200 } : no(409, "idempotency_conflict");
  }
  const token = await hmacHex(secret, `connect:${pay.id}`);
  let r;
  try {
    r = await safeHaven("POST", "/virtual-accounts", {
      validFor: PAY_WINDOW_MINUTES * 60, amountControl: "Fixed", amount: Number(amount), externalReference: pay.id,
      // Fixed server-controlled callback and settlement account; a caller never chooses either.
      callbackUrl: `https://api.custardai.dev/api/public/rails/webhooks/connect?id=${pay.id}&token=${encodeURIComponent(token)}`,
      settlementAccount: { bankCode: safeHavenBaseUrl().includes("sandbox") ? "999240" : "090286", accountNumber: main },
    });
  } catch {
    await db.from("rails_connect_payments").update({ status: "unknown" }).eq("id", pay.id);
    return { payment: { ...pay, status: "unknown" }, status: 202 };
  }
  const v = r.data?.data;
  const valid = r.ok && (!r.data?.statusCode || r.data.statusCode === 200) && typeof v?._id === "string" && /^\d{10}$/.test(v?.accountNumber ?? "") && Number.isFinite(Date.parse(v?.expiryDate));
  if (!valid) {
    const status = r.ok || r.status >= 500 || r.status === 408 ? "unknown" : "failed";
    await db.from("rails_connect_payments").update({ status }).eq("id", pay.id);
    return { payment: { ...pay, status }, status: status === "unknown" ? 202 : 502 };
  }
  const { data: saved, error: saveError } = await db.from("rails_connect_payments").update({ status: "awaiting", provider_account_id: v._id, account_number: v.accountNumber, account_name: String(v.accountName ?? ""), expires_at: v.expiryDate, updated_at: new Date().toISOString() }).eq("id", pay.id).select("*").single();
  return saveError ? { payment: { ...pay, status: "unknown" }, status: 202 } : { payment: saved, status: 201 };
}

/** Reads the bank's own record of the account a payer was shown and books what it proves. Null when nothing is proven yet. */
async function confirmPayment(pay: any): Promise<any | null> {
  if (!pay.provider_account_id) return null;
  const db = sb();
  let r;
  try { r = await safeHaven("GET", `/virtual-accounts/${encodeURIComponent(pay.provider_account_id)}/transaction`); } catch { r = null; }
  await db.from("rails_connect_payments").update({ checked_at: new Date().toISOString() }).eq("id", pay.id);
  if (!r?.ok) return null;
  const d = r.data?.data, proof = verifiedPayment(pay, d);
  if (!proof) return null;
  const { data, error } = await db.rpc("rails_connect_confirm", { p_payment: pay.id, p_session: proof.session, p_amount: proof.amount, p_paid_at: proof.paidAt, p_payer: payerOf(d) });
  if (error || !data?.payment) return null;
  if (data.outcome === "paid") { try { await (await import("./wallet.server")).drainWalletEvents(2, pay.partner_id); } catch { /* kept */ } }
  return data.payment;
}

/** The bank's alert that money reached a payer's account: it only prompts a read of the bank's own record. */
export async function handleConnectWebhook(req: Request): Promise<Response> {
  const url = new URL(req.url), id = url.searchParams.get("id") ?? "", secret = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  if (!UUID.safeParse(id).success || secret.length < 16 || !safeEqual(url.searchParams.get("token") ?? "", await hmacHex(secret, `connect:${id}`))) return no(401, "bad_token");
  const { data: pay, error } = await sb().from("rails_connect_payments").select("*").eq("id", id).maybeSingle();
  if (error) return no(503, "payment_store_unavailable");
  if (!pay) return no(404, "payment_not_found");
  if (!pay.provider_account_id) return no(503, "payment_not_provisioned");
  // Not proven yet: answer with an error so the bank tells us again.
  return (await confirmPayment(pay)) ? reply({ ok: true }) : no(503, "payment_not_confirmed");
}

// ───────────────────────────── sending money out ─────────────────────────────

type Out = { table: "rails_connect_payouts" | "rails_connect_refunds"; close: "rails_connect_close_payout" | "rails_connect_close_refund"; arg: "p_payout" | "p_refund"; ref: (id: string) => string; narration: string };
const PAYOUT: Out = { table: "rails_connect_payouts", close: "rails_connect_close_payout", arg: "p_payout", ref: (id) => `connect-payout-${id}`, narration: "Payout" };
const REFUND: Out = { table: "rails_connect_refunds", close: "rails_connect_close_refund", arg: "p_refund", ref: (id) => `connect-refund-${id}`, narration: "Refund" };

async function closeOut(k: Out, id: string, status: "successful" | "failed", partnerId: string): Promise<any | null> {
  const { data, error } = await sb().rpc(k.close, { [k.arg]: id, p_status: status, p_ref: k.ref(id) });
  if (error) return null;
  try { await (await import("./wallet.server")).drainWalletEvents(2, partnerId); } catch { /* kept */ }
  return data;
}

/**
 * Sends one reserved payout or refund, once. It is claimed before the bank is asked; a bank that cannot be reached
 * for the name check sends nothing and leaves it queued; a clear refusal gives the money back; anything unclear
 * stays "being processed" and is only ever looked up afterwards.
 */
async function sendOut(k: Out, row: any): Promise<any> {
  const db = sb(), main = MAIN();
  if (row.status !== "pending" || row.send !== "queued" || !/^\d{10}$/.test(main)) return row;
  const { data: mine } = await db.from(k.table).update({ send: "claimed", checked_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending").eq("send", "queued").select("*").maybeSingle();
  if (!mine) return (await db.from(k.table).select("*").eq("id", row.id).maybeSingle()).data ?? row;
  const bank = await import("./router.server");
  let found: Awaited<ReturnType<typeof bank.resolveBankAccount>> | undefined;
  try { found = await bank.resolveBankAccount(mine.bank_code, mine.account_number); } catch { found = undefined; }
  if (!found) {
    // Only a name check was tried: nothing was sent, so it goes back in the queue.
    const { data: back } = await db.from(k.table).update({ send: "queued" }).eq("id", mine.id).eq("send", "claimed").eq("status", "pending").select("*").maybeSingle();
    return back ?? mine;
  }
  // The account must still carry the name it was registered or proven with.
  if (!sameName(mine.account_name, found.name)) return (await closeOut(k, mine.id, "failed", mine.partner_id)) ?? mine;
  let outcome: "confirmed" | "failed" | "uncertain";
  try { outcome = await bank.sendBankOutcome(main, found.session, mine.bank_code, mine.account_number, toUnits(String(mine.amount)), k.ref(mine.id), k.narration); } catch { outcome = "uncertain"; }
  if (outcome === "uncertain") return mine;
  return (await closeOut(k, mine.id, outcome === "confirmed" ? "successful" : "failed", mine.partner_id)) ?? mine;
}

/** Looks up a payout or refund whose answer was unclear, under our own reference. Nothing is sent from here. */
async function lookUp(k: Out, row: any): Promise<any> {
  if (row.status !== "pending" || row.send !== "claimed") return row;
  const db = sb();
  let r;
  try { r = await safeHaven("POST", "/transfers/status", { paymentReference: k.ref(row.id) }); } catch { r = null; }
  await db.from(k.table).update({ checked_at: new Date().toISOString() }).eq("id", row.id);
  // "Not found" is not proof that a cut-off payment did not happen: it keeps waiting.
  if (!r?.ok || Number(r.data?.statusCode ?? 200) !== 200 || !r.data?.data) return row;
  const state = sentState(r.data.data);
  if (state === "unclear") return row;
  return (await closeOut(k, row.id, state === "done" ? "successful" : "failed", row.partner_id)) ?? row;
}

async function payoutFor(p: P, a: any, amount: string | undefined, key: string, batch: string | null, note: string | undefined): Promise<any | Response> {
  const db = sb();
  let dest: { bank_code: string; account_number: string; account_name: string | null };
  if (a.is_business) {
    const { data: s } = await db.from("rails_partners").select(SETTINGS).eq("id", p.id).maybeSingle();
    if (!s?.settlement_account_number || !s.settlement_bank_code) return no(409, "settlement_account_not_set", "Register the business's payout bank account first.");
    dest = { bank_code: s.settlement_bank_code, account_number: s.settlement_account_number, account_name: s.settlement_account_name };
  } else {
    if (!a.account_number || !a.bank_code) return no(409, "seller_has_no_payout_account");
    dest = { bank_code: a.bank_code, account_number: a.account_number, account_name: a.account_name };
  }
  const rule = ruleFor("connect_payout", p.fee_schedule);
  let fee: bigint;
  if (amount) fee = kobo(computeFee(amount, rule));
  else {
    const have = (await balances(p.id))?.get(a.id)?.available;
    if (have === undefined || Number(have) <= 0) return no(422, "insufficient_balance", "There is nothing available to pay out yet.");
    fee = kobo(computeFee(String(have), rule));
  }
  const { data, error } = await db.rpc("rails_connect_reserve_payout", {
    p_partner: p.id, p_account: a.id, p_amount: amount ?? null, p_fee: fromUnits(fee, 2), p_key: key, p_batch: batch,
    p_bank_code: dest.bank_code, p_account_number: dest.account_number, p_account_name: dest.account_name, p_note: note ?? null,
  });
  if (error) {
    const m = String(error.message ?? "");
    if (m.includes("insufficient_balance")) return no(422, "insufficient_balance", "This is more than is available to pay out.");
    if (m.includes("covering_sellers")) return no(422, "balance_covering_refund", "Part of this balance is standing behind a seller who owes a refund. It frees up as that seller earns again.");
    if (m.includes("account_not_found")) return no(404, "account_not_found");
    return no(503, "payout_store_unavailable");
  }
  return data;
}

// ───────────────────────────── a business's routes ─────────────────────────────

export async function handleConnect(req: Request, m: string, seg: string[], p: P): Promise<Response> {
  const db = sb(), u = new URL(req.url);
  const at = (...parts: string[]) => parts.length === seg.length && parts.every((x, i) => x === "*" || x === seg[i]);
  const idOk = (i: number) => UUID.safeParse(seg[i]).success;

  // ── links ──
  if (seg[0] === "links") {
    if (m === "POST" && at("links")) {
      const b = await parse(req, LinkInput);
      if (b instanceof Response) return b;
      if (!(await splitsOk(p.id, b.splits))) return no(422, "seller_not_found", "A seller in this split does not exist or is paused.");
      if (!(await businessAccount(p.id, p.name))) return no(503, "link_store_unavailable");
      for (let i = 0; i < 3; i++) {
        const slug = slugFrom(crypto.getRandomValues(new Uint8Array(12)));
        const { data, error } = await db.from("rails_pay_links").insert({
          partner_id: p.id, slug, title: b.title, note: b.note ?? null, amount: b.amount ?? null, min_amount: b.min_amount ?? null, max_amount: b.max_amount ?? null,
          reference: b.reference ?? null, reusable: b.reusable, max_payments: b.max_payments ?? null, splits: b.splits, hold_hours: b.hold_hours ?? null,
          manual_release: b.manual_release ?? null, expires_at: b.expires_at ?? null, redirect_url: b.redirect_url ?? null, metadata: b.metadata,
        }).select("*").maybeSingle();
        if (data) return reply({ link: linkView(data, origin()) }, 201);
        if (error?.code !== "23505") return no(503, "link_store_unavailable");
        if (b.reference) {
          const { data: same } = await db.from("rails_pay_links").select("*").eq("partner_id", p.id).eq("reference", b.reference).maybeSingle();
          if (same) return reply({ link: linkView(same, origin()), replayed: true });
        }
      }
      return no(503, "link_store_unavailable");
    }
    if (m === "GET" && at("links")) {
      const { limit, at: from } = page(u);
      const { data, error, count } = await db.from("rails_pay_links").select("*", { count: "exact" }).eq("partner_id", p.id).order("created_at", { ascending: false }).order("id").range(from, from + limit - 1);
      return error ? no(503, "link_store_unavailable") : reply({ data: (data ?? []).map((l: any) => linkView(l, origin())), pagination: { offset: from, limit, total: count ?? 0 } });
    }
    if (at("links", "*") && idOk(1)) {
      if (m === "PATCH") {
        const b = await parse(req, LinkPatch);
        if (b instanceof Response) return b;
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        for (const k of ["title", "note", "status", "expires_at"] as const) if (b[k] !== undefined) patch[k] = b[k];
        // A closed link stays closed: its address must never start taking money again.
        const { data, error } = await db.from("rails_pay_links").update(patch).eq("partner_id", p.id).eq("id", seg[1]).neq("status", "closed").select("*").maybeSingle();
        if (error) return no(503, "link_store_unavailable");
        return data ? reply({ link: linkView(data, origin()) }) : no(409, "link_closed_or_missing");
      }
      if (m === "GET") {
        const { data } = await db.from("rails_pay_links").select("*").eq("partner_id", p.id).eq("id", seg[1]).maybeSingle();
        return data ? reply({ link: linkView(data, origin()) }) : no(404, "link_not_found");
      }
    }
    return no(404, "not_found");
  }

  // ── settings and the business's own balance ──
  if (at("connect", "settings")) {
    if (m === "PUT") {
      const b = await parse(req, SettingsInput);
      if (b instanceof Response) return b;
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (b.hold_hours !== undefined) patch["connect_hold_hours"] = b.hold_hours;
      if (b.manual_release !== undefined) patch["connect_manual_release"] = b.manual_release;
      const { error } = await db.from("rails_partners").update(patch).eq("id", p.id);
      if (error) return no(503, "settings_unavailable");
    } else if (m !== "GET") return no(404, "not_found");
    const { data: s } = await db.from("rails_partners").select(SETTINGS).eq("id", p.id).maybeSingle();
    if (!s) return no(503, "settings_unavailable");
    return reply({ hold_hours: s.connect_hold_hours ?? DEFAULT_HOLD_HOURS, manual_release: s.connect_manual_release === true, default_hold_hours: DEFAULT_HOLD_HOURS,
      fees: { payment: ruleFor("connect_payment", p.fee_schedule), payout: ruleFor("connect_payout", p.fee_schedule) } });
  }
  if (m === "GET" && at("connect", "balance")) {
    const biz = await businessAccount(p.id, p.name), all = await balances(p.id);
    if (!biz || !all) return no(503, "balance_unavailable");
    let held = 0n, available = 0n;
    for (const [id, b] of all) if (id !== biz.id) { held += toUnits(String(b.held)); available += toUnits(String(b.available)); }
    return reply({ business: accountView(biz, all.get(biz.id)), sellers: { currency: "ngn", held: fromUnits(held, 2), available: fromUnits(available, 2) } });
  }

  // ── sellers ──
  if (seg[1] === "accounts") {
    if (m === "POST" && at("connect", "accounts")) {
      const b = await parse(req, AccountInput);
      if (b instanceof Response) return b;
      let bank = b.bank_code, number = b.account_number;
      if (b.customer_id) {
        const { data: c } = await db.from("rails_customers").select("id, safehaven_account_number, pooled").eq("partner_id", p.id).eq("id", b.customer_id).maybeSingle();
        if (!c) return no(404, "customer_not_found");
        if (c.pooled === true || !/^\d{10}$/.test(c.safehaven_account_number ?? "")) return no(409, "customer_has_no_bank_account");
        bank = "090286"; number = c.safehaven_account_number;
      }
      const found = await (await import("./router.server")).resolveBankAccount(bank!, number!).catch(() => null);
      if (!found?.name) return no(422, "payout_account_not_found", "The bank could not find this account. Check the bank and the number.");
      const { data, error } = await db.from("rails_connect_accounts").insert({
        partner_id: p.id, name: b.name, email: b.email ?? null, reference: b.reference ?? null, customer_id: b.customer_id ?? null,
        bank_code: bank, account_number: number, account_name: found.name, auto_payout: b.auto_payout === true,
      }).select("*").maybeSingle();
      if (error?.code === "23505" && b.reference) {
        const { data: same } = await db.from("rails_connect_accounts").select("*").eq("partner_id", p.id).eq("reference", b.reference).maybeSingle();
        if (same) return reply({ account: accountView(same, (await balances(p.id))?.get(same.id)), replayed: true });
      }
      return data ? reply({ account: accountView(data) }, 201) : no(503, "account_store_unavailable");
    }
    if (m === "GET" && at("connect", "accounts")) {
      const { limit, at: from } = page(u);
      const [{ data, error, count }, all] = await Promise.all([
        db.from("rails_connect_accounts").select("*", { count: "exact" }).eq("partner_id", p.id).eq("is_business", false).order("created_at", { ascending: false }).order("id").range(from, from + limit - 1),
        balances(p.id),
      ]);
      return error || !all ? no(503, "account_store_unavailable") : reply({ data: (data ?? []).map((a: any) => accountView(a, all.get(a.id))), pagination: { offset: from, limit, total: count ?? 0 } });
    }
    if (at("connect", "accounts", "*") && idOk(2)) {
      const { data: a } = await db.from("rails_connect_accounts").select("*").eq("partner_id", p.id).eq("id", seg[2]).eq("is_business", false).maybeSingle();
      if (!a) return no(404, "account_not_found");
      if (m === "GET") return reply({ account: accountView(a, (await balances(p.id))?.get(a.id)) });
      if (m === "PATCH") {
        const b = await parse(req, AccountPatch);
        if (b instanceof Response) return b;
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        for (const k of ["name", "email", "status", "auto_payout"] as const) if (b[k] !== undefined) patch[k] = b[k];
        if (b.bank_code && b.account_number) {
          if (a.customer_id) return no(409, "payout_account_is_customers", "This seller is paid into their own account with you.");
          const found = await (await import("./router.server")).resolveBankAccount(b.bank_code, b.account_number).catch(() => null);
          if (!found?.name) return no(422, "payout_account_not_found", "The bank could not find this account. Check the bank and the number.");
          Object.assign(patch, { bank_code: b.bank_code, account_number: b.account_number, account_name: found.name });
        }
        const { data, error } = await db.from("rails_connect_accounts").update(patch).eq("id", a.id).eq("partner_id", p.id).select("*").maybeSingle();
        return error || !data ? no(503, "account_store_unavailable") : reply({ account: accountView(data, (await balances(p.id))?.get(a.id)) });
      }
    }
    return no(404, "not_found");
  }

  // ── payments ──
  if (seg[1] === "payments") {
    if (m === "POST" && at("connect", "payments")) {
      const b = await parse(req, PaymentInput);
      if (b instanceof Response) return b;
      const out = await startPayment(p, { amount: b.amount, key: b.idempotency_key, reference: b.reference, splits: b.splits, metadata: b.metadata, hold: { hold_hours: b.hold_hours, manual_release: b.manual_release } });
      return out instanceof Response ? out : reply({ payment: paymentView(out.payment) }, out.status);
    }
    if (m === "GET" && at("connect", "payments")) {
      const { limit, at: from } = page(u);
      let q = db.from("rails_connect_payments").select("*", { count: "exact" }).eq("partner_id", p.id);
      const status = u.searchParams.get("status"), link = u.searchParams.get("link_id");
      // Payments that never arrived are left out unless asked for: a business cares about money that came in.
      if (status && /^[a-z]{3,12}$/.test(status)) q = q.eq("status", status); else q = q.in("status", ["held", "released", "disputed", "refunded"]);
      if (link && UUID.safeParse(link).success) q = q.eq("link_id", link);
      const { data, error, count } = await q.order("created_at", { ascending: false }).order("id").range(from, from + limit - 1);
      return error ? no(503, "payment_store_unavailable") : reply({ data: (data ?? []).map((x: any) => paymentView(x)), pagination: { offset: from, limit, total: count ?? 0 } });
    }
    if (seg.length >= 3 && idOk(2)) {
      const read = async () => (await db.from("rails_connect_payments").select("*").eq("partner_id", p.id).eq("id", seg[2]).maybeSingle()).data;
      let pay = await read();
      if (!pay) return no(404, "payment_not_found");
      if (m === "GET" && seg.length === 3) return reply({ payment: paymentView(pay) });
      if (m === "POST" && at("connect", "payments", "*", "reconcile")) {
        if (["awaiting", "unknown"].includes(pay.status)) pay = (await confirmPayment(pay)) ?? pay;
        return reply({ payment: paymentView(pay) });
      }
      if (m === "POST" && at("connect", "payments", "*", "release")) {
        if (pay.status !== "held") return no(409, "payment_not_held");
        const { error } = await db.rpc("rails_connect_release", { p_partner: p.id, p_payment: pay.id });
        if (error) return no(503, "payment_store_unavailable");
        try { await (await import("./wallet.server")).drainWalletEvents(2, p.id); } catch { /* kept */ }
        return reply({ payment: paymentView(await read()) });
      }
      if (m === "POST" && (at("connect", "payments", "*", "dispute") || at("connect", "payments", "*", "dispute", "close"))) {
        const b = await parse(req, NoteInput);
        if (b instanceof Response) return b;
        const { data, error } = await db.rpc("rails_connect_dispute", { p_partner: p.id, p_payment: pay.id, p_open: seg.length === 4, p_note: b.note ?? null });
        if (error) return /not_disput/.test(String(error.message)) ? no(409, seg.length === 4 ? "payment_not_disputable" : "payment_not_disputed") : no(503, "payment_store_unavailable");
        try { await (await import("./wallet.server")).drainWalletEvents(2, p.id); } catch { /* kept */ }
        return reply({ payment: paymentView(data) });
      }
      if (at("connect", "payments", "*", "refunds")) {
        if (m === "GET") {
          const { data, error } = await db.from("rails_connect_refunds").select("*").eq("partner_id", p.id).eq("payment_id", pay.id).order("created_at", { ascending: false });
          return error ? no(503, "refund_store_unavailable") : reply({ data: (data ?? []).map(refundView) });
        }
        if (m === "POST") {
          const b = await parse(req, RefundInput);
          if (b instanceof Response) return b;
          const { data: prior } = await db.from("rails_connect_refunds").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
          let r = prior;
          if (!r) {
            if (!["held", "released", "disputed"].includes(pay.status)) return no(409, "payment_not_refundable");
            let lookedUp: string | null = null;
            if (b.bank_code && b.account_number) lookedUp = (await (await import("./router.server")).resolveBankAccount(b.bank_code, b.account_number).catch(() => null))?.name ?? null;
            const dest = refundDestination(pay.payer ?? null, b, lookedUp);
            if (!dest.ok) return no(dest.code === "refund_account_needed" ? 422 : 409, dest.code, dest.code === "refund_account_needed" ? "Give the payer's own bank account; it must be in the name the payment came from." : dest.code === "refund_account_not_payer" ? "A refund can only go back to the person who paid." : "The bank's record does not say who paid, so Quarter has to send this refund by hand.");
            const { data, error } = await db.rpc("rails_connect_reserve_refund", { p_partner: p.id, p_payment: pay.id, p_amount: b.amount ?? null, p_key: b.idempotency_key, p_reason: b.reason ?? null, p_bank_code: dest.bank_code, p_account_number: dest.account_number, p_account_name: pay.payer?.account_name ?? lookedUp });
            if (error) return /refund_too_large/.test(String(error.message)) ? no(422, "refund_too_large", "This is more than is left of the payment.") : /refund_not_covered/.test(String(error.message)) ? no(422, "refund_not_covered", "Your Connect balance does not cover this refund. Part of this payment has already been paid out, so the refund can go once new payments come in.") : /not_refundable/.test(String(error.message)) ? no(409, "payment_not_refundable") : no(503, "refund_store_unavailable");
            r = data;
          }
          r = await sendOut(REFUND, r);
          return reply({ refund: refundView(r), payment: paymentView(await read()) }, r.status === "successful" ? 201 : r.status === "failed" ? 422 : 202);
        }
      }
    }
    return no(404, "not_found");
  }
  if (m === "GET" && at("connect", "refunds", "*") && idOk(2)) {
    const { data } = await db.from("rails_connect_refunds").select("*").eq("partner_id", p.id).eq("id", seg[2]).maybeSingle();
    return data ? reply({ refund: refundView(await lookUp(REFUND, data)) }) : no(404, "refund_not_found");
  }

  // ── payouts ──
  if (seg[1] === "payouts") {
    if (m === "POST" && at("connect", "payouts")) {
      const b = await parse(req, PayoutInput);
      if (b instanceof Response) return b;
      const { data: a } = await db.from("rails_connect_accounts").select("*").eq("partner_id", p.id).eq("id", b.account_id).maybeSingle();
      if (!a) return no(404, "account_not_found");
      const o = await payoutFor(p, a, b.amount, b.idempotency_key, null, b.note);
      if (o instanceof Response) return o;
      const sent = await sendOut(PAYOUT, o);
      return reply({ payout: payoutView(sent) }, sent.status === "successful" ? 201 : sent.status === "failed" ? 422 : 202);
    }
    if (m === "POST" && at("connect", "payouts", "batch")) {
      const b = await parse(req, BatchInput);
      if (b instanceof Response) return b;
      const { data: accounts } = await db.from("rails_connect_accounts").select("*").eq("partner_id", p.id).in("id", b.payouts.map((x) => x.account_id));
      const byId = new Map((accounts ?? []).map((a: any) => [a.id, a]));
      // One id for the whole batch, the same on a repeat of the request.
      const batch = await batchId(p.id, b.idempotency_key);
      const results: unknown[] = [];
      for (const x of b.payouts) {
        const a = byId.get(x.account_id);
        if (!a) { results.push({ account_id: x.account_id, error: "account_not_found" }); continue; }
        // Each is reserved now and sent by the background pass, so a long batch never times out half-sent.
        const o = await payoutFor(p, a, x.amount, `${b.idempotency_key}:${x.account_id}`, batch, x.note);
        results.push(o instanceof Response ? { account_id: x.account_id, ...(await o.json()) } : { account_id: x.account_id, payout: payoutView(o) });
      }
      return reply({ batch_id: batch, data: results }, 202);
    }
    if (m === "GET" && at("connect", "payouts")) {
      const { limit, at: from } = page(u);
      let q = db.from("rails_connect_payouts").select("*", { count: "exact" }).eq("partner_id", p.id);
      for (const k of ["account_id", "batch_id"] as const) { const v = u.searchParams.get(k); if (v && UUID.safeParse(v).success) q = q.eq(k, v); }
      const { data, error, count } = await q.order("created_at", { ascending: false }).order("id").range(from, from + limit - 1);
      return error ? no(503, "payout_store_unavailable") : reply({ data: (data ?? []).map(payoutView), pagination: { offset: from, limit, total: count ?? 0 } });
    }
    if (m === "GET" && at("connect", "payouts", "*") && idOk(2)) {
      const { data } = await db.from("rails_connect_payouts").select("*").eq("partner_id", p.id).eq("id", seg[2]).maybeSingle();
      return data ? reply({ payout: payoutView(await lookUp(PAYOUT, data)) }) : no(404, "payout_not_found");
    }
  }
  return no(404, "not_found");
}

async function batchId(partnerId: string, key: string): Promise<string> {
  const h = await hmacHex(partnerId, `connect-batch:${key}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ───────────────────────────── the pay page ─────────────────────────────

async function linkBySlug(slug: string): Promise<{ link: any; partner: any } | null> {
  if (!SLUG.test(slug)) return null;
  const db = sb();
  const { data: link } = await db.from("rails_pay_links").select("*").eq("slug", slug).maybeSingle();
  if (!link) return null;
  const { data: partner } = await db.from("rails_partners").select("id, name, status, brand_color, logo_url, revenue_share_pct, fee_schedule, markups").eq("id", link.partner_id).maybeSingle();
  return partner ? { link, partner } : null;
}
/** What the pay page shows for a link. Null when there is no such link. */
export async function payPage(slug: string) {
  const found = await linkBySlug(slug);
  return found ? publicLinkView(found.link, { name: found.partner.name, live: found.partner.status === "active", color: found.partner.brand_color, logo: found.partner.logo_url }) : null;
}
/** A payer asks where to send the money. `attempt` is made by the page once per visit, so a double tap opens one account. */
export async function payStart(slug: string, input: { amount?: unknown; attempt: string; payer?: unknown }) {
  const found = await linkBySlug(slug);
  if (!found) return { error: "This link does not exist." };
  if (found.partner.status !== "active") return { error: "This business is still testing. Payments open when it goes live." };
  const state = linkOpen(found.link);
  if (!state.open) return { error: state.why };
  const amount = payAmount(found.link, input.amount);
  if (!amount) return { error: "Enter a whole amount in naira that this link accepts." };
  if (!/^[A-Za-z0-9-]{16,64}$/.test(input.attempt)) return { error: "Please reload this page and try again." };
  // A public page must not be able to open bank accounts without end: a link takes a handful of payers at a time.
  const { count: openNow } = await sb().from("rails_connect_payments").select("id", { count: "exact", head: true }).eq("link_id", found.link.id)
    .in("status", ["provisioning", "awaiting", "unknown"]).gte("created_at", new Date(Date.now() - PAY_WINDOW_MINUTES * 60_000).toISOString());
  if ((openNow ?? 0) >= MAX_OPEN_PER_LINK) return { error: "Many people are paying this link right now. Please try again in a few minutes." };
  const note = PayerNote.safeParse(input.payer ?? {});
  const partner = (await withPricing(sb(), found.partner)) as P;
  const out = await startPayment(partner, { amount, key: `link:${found.link.id}:${input.attempt}`, splits: Array.isArray(found.link.splits) ? found.link.splits : [], link: found.link, metadata: found.link.metadata ?? {}, payerNote: note.success ? note.data : {} });
  if (out instanceof Response) return { error: "We could not open a payment just now. Nothing was taken. Please try again in a moment." };
  return { payment: publicPaymentView(out.payment) };
}
/** The pay page asks whether the money has arrived; a payment still waiting is checked at the bank, at most every 10 seconds. */
export async function payStatus(slug: string, paymentId: string) {
  const found = await linkBySlug(slug);
  if (!found || !UUID.safeParse(paymentId).success) return null;
  const { data: pay } = await sb().from("rails_connect_payments").select("*").eq("id", paymentId).eq("link_id", found.link.id).maybeSingle();
  if (!pay) return null;
  let now = pay;
  if (pay.status === "awaiting" && Date.now() - Date.parse(pay.checked_at) > 10_000) now = (await confirmPayment(pay)) ?? pay;
  return { payment: publicPaymentView(now), redirect_url: found.link.redirect_url ?? null };
}

// ───────────────────────────── background pass and the owner ─────────────────────────────

/** The watchdog's pass: releases holds that ran out, sends queued payouts, looks up unclear ones, and checks waiting payments. */
export async function sweepConnect(limit = 15) {
  const db = sb(), now = Date.now(), out = { released: 0, sent: 0, looked: 0, confirmed: 0, auto: 0 };
  const { data: released } = await db.rpc("rails_connect_release", { p_partner: null, p_payment: null });
  out.released = Number(released ?? 0);
  for (const k of [PAYOUT, REFUND]) {
    const { data: rows } = await db.from(k.table).select("*").eq("status", "pending").order("checked_at", { ascending: true }).limit(limit);
    for (const row of rows ?? []) {
      try {
        if (row.send === "queued") { await sendOut(k, row); out.sent += 1; }
        // An unclear answer is looked up once it is a minute old, so the request that sent it has finished.
        else if (row.send === "claimed" && now - Date.parse(row.updated_at) > 60_000) { await lookUp(k, row); out.looked += 1; }
      } catch { /* looked at again on the next pass */ }
    }
  }
  // Payments whose alert never came: the bank's record is read while the account is open and for a day after.
  const { data: waiting } = await db.from("rails_connect_payments").select("*").in("status", ["awaiting", "unknown"]).not("provider_account_id", "is", null)
    .gte("created_at", new Date(now - 86_400_000 - PAY_WINDOW_MINUTES * 60_000).toISOString()).lte("checked_at", new Date(now - 120_000).toISOString()).order("checked_at", { ascending: true }).limit(limit);
  for (const pay of waiting ?? []) { try { if (await confirmPayment(pay)) out.confirmed += 1; } catch { /* next pass */ } }
  // Sellers paid as soon as their money is free.
  const { data: autos } = await db.from("rails_connect_accounts").select("*").eq("auto_payout", true).eq("status", "active").eq("is_business", false).limit(200);
  const partners = new Map<string, P | null>();
  for (const a of autos ?? []) {
    try {
      const have = (await balances(a.partner_id))?.get(a.id)?.available;
      if (have === undefined || Number(have) < 100) continue;
      if (!partners.has(a.partner_id)) {
        const { data: row } = await db.from("rails_partners").select("id, name, status, revenue_share_pct, fee_schedule, markups").eq("id", a.partner_id).maybeSingle();
        partners.set(a.partner_id, row?.status === "active" ? ((await withPricing(db, row)) as P) : null);
      }
      const p = partners.get(a.partner_id);
      if (!p) continue;
      // One automatic payout per seller per hour at most, keyed by the hour so a repeated pass makes no second one.
      const o = await payoutFor(p, a, undefined, `auto:${a.id}:${new Date(now).toISOString().slice(0, 13)}`, null, "Automatic payout");
      if (!(o instanceof Response)) { await sendOut(PAYOUT, o); out.auto += 1; }
    } catch { /* next pass */ }
  }
  try { await (await import("./wallet.server")).drainWalletEvents(); } catch { /* kept */ }
  return out;
}

/** The platform owner's view of what waits on a person: payouts and refunds whose answer never became clear, and payments held for review. */
export async function adminConnect(req: Request, m: string, seg: string[]): Promise<Response> {
  const db = sb();
  if (m === "GET" && seg.length === 2) {
    const old = new Date(Date.now() - 30 * 60_000).toISOString();
    const [payouts, refunds, reviews] = await Promise.all([
      db.from("rails_connect_payouts").select("*").eq("status", "pending").eq("send", "claimed").lte("updated_at", old).order("created_at").limit(100),
      db.from("rails_connect_refunds").select("*").eq("status", "pending").eq("send", "claimed").lte("updated_at", old).order("created_at").limit(100),
      db.from("rails_connect_reviews").select("*").is("settled_at", null).order("created_at").limit(100),
    ]);
    if (payouts.error || refunds.error || reviews.error) return no(503, "connect_unavailable");
    return reply({ payouts: (payouts.data ?? []).map((o: any) => ({ ...payoutView(o), partner_id: o.partner_id })), refunds: (refunds.data ?? []).map((r: any) => ({ ...refundView(r), partner_id: r.partner_id })), reviews: reviews.data ?? [] });
  }
  // The owner's only hand decision on an unclear payout or refund: what the bank's own screen shows.
  if (m === "PATCH" && seg.length === 4 && (seg[2] === "payouts" || seg[2] === "refunds") && UUID.safeParse(seg[3]).success) {
    const b = await parse(req, z.object({ status: z.enum(["successful", "failed"]) }).strict());
    if (b instanceof Response) return b;
    const k = seg[2] === "payouts" ? PAYOUT : REFUND;
    const { data: row } = await db.from(k.table).select("*").eq("id", seg[3]).maybeSingle();
    if (!row) return no(404, "not_found");
    if (row.status !== "pending" || row.send !== "claimed") return no(409, "not_waiting");
    const done = await closeOut(k, row.id, b.status, row.partner_id);
    return done ? reply({ [seg[2] === "payouts" ? "payout" : "refund"]: seg[2] === "payouts" ? payoutView(done) : refundView(done) }) : no(503, "connect_unavailable");
  }
  if (m === "PATCH" && seg.length === 4 && seg[2] === "reviews" && UUID.safeParse(seg[3]).success) {
    const { data } = await db.from("rails_connect_reviews").update({ settled_at: new Date().toISOString() }).eq("id", seg[3]).is("settled_at", null).select("*").maybeSingle();
    return data ? reply({ review: data }) : no(409, "not_waiting");
  }
  return no(404, "not_found");
}
