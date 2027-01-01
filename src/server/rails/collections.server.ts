/** Private, partner-scoped checkout collections. Safe Haven is the payment authority. */
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { safeHaven, safeHavenBaseUrl, hmacHex, safeEqual, sha256Hex } from "./providers.server";
import { toUnits, fromUnits, computeFee } from "./economics";
import { platformSchedule } from "./pricing.server";
import { fundingOf } from "./wallet";
import { payerOf } from "./connect";
import { isRetryableStatus, nextRetryDelayMs } from "../webhook-outbox";

const Input = z
  .object({
    customer_id: z.string().uuid(),
    amount: z
      .string()
      .regex(/^\d+(\.0{1,2})?$/, 'Whole naira only; e.g. "5000.00"')
      .refine((v) => Number(v) >= 1 && Number(v) <= 2147483647),
    external_reference: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9_.:-]+$/),
    idempotency_key: z
      .string()
      .min(8)
      .max(100)
      .regex(/^[A-Za-z0-9_.:-]+$/),
    validity_minutes: z.number().int().min(5).max(1440).default(30),
  })
  .strict();
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (status: number, code: string) => reply({ error: code }, status);
async function db(): Promise<any> {
  return supabaseAdmin;
}

export function collectionView(c: any, now = Date.now()) {
  return {
    id: c.id,
    customer_id: c.customer_id,
    external_reference: c.external_reference,
    amount: fromUnits(toUnits(String(c.amount)), 2),
    fee: fromUnits(toUnits(String(c.fee ?? "0")), 2),
    credited_amount: fromUnits(toUnits(String(c.amount)) - toUnits(String(c.fee ?? "0")), 2),
    funding: c.wallet ? "wallet" : "account",
    currency: "ngn",
    status:
      c.status === "pending" && Date.parse(c.expires_at) <= now
        ? "expired"
        : c.status === "provisioning" && Date.parse(c.created_at) < now - 120000
          ? "unknown"
          : c.status,
    account_number: c.account_number,
    account_name: c.account_name,
    bank: "Safe Haven MFB",
    expires_at: c.expires_at,
    paid_at: c.paid_at,
    settlement_account: c.settlement_account,
  };
}

export async function handleCollections(
  req: Request,
  path: string[],
  partnerId: string,
): Promise<Response> {
  const sb = await db();
  if (req.method === "POST" && path.length === 1) {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return error(400, "invalid_json");
    }
    const parsed = Input.safeParse(raw);
    if (!parsed.success)
      return reply({ error: "invalid_request", issues: parsed.error.issues }, 422);
    const b = parsed.data;
    const { data: customer, error: customerError } = await sb
      .from("rails_customers")
      .select("id,safehaven_account_number,pooled,account_type")
      .eq("partner_id", partnerId)
      .eq("id", b.customer_id)
      .maybeSingle();
    if (customerError) return error(503, "collection_store_unavailable");
    if (!customer) return error(404, "customer_not_found");
    const wallet = fundingOf(customer) === "wallet";
    const fee = wallet ? computeFee(b.amount, (await platformSchedule(sb)).wallet_funding ?? { flat: "100" }) : 0n;
    if (wallet && toUnits(b.amount) <= fee) return error(422, "invalid_wallet_deposit_amount");
    if (wallet) {
      // What this wallet may hold is the database's figure (a starter's hard limit, or the verified wallet's own); the same figure guards the reservation below.
      const { data: most, error: capError } = await sb.rpc("rails_wallet_cap", { p_customer: customer.id });
      if (capError) return error(503, "collection_store_unavailable");
      if (most !== null && most !== undefined && toUnits(b.amount) > toUnits(String(most))) return error(422, "invalid_wallet_deposit_amount");
    }
    if (wallet) await releaseExpiredCollections(sb, partnerId, customer.id);
    // A pooled customer's payments settle into the platform's own account, taken from server settings:
    // its record carries no account number, so no other route can ever debit that account through it.
    const settlementAccount: string =
      customer.pooled === true || wallet
        ? (process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "")
        : (customer.safehaven_account_number ?? "");
    if (!/^\d{10}$/.test(settlementAccount)) return error(409, "customer_has_no_bank_account");
    const secret = process.env["RAILS_WEBHOOK_TOKEN"];
    if (!secret || secret.length < 16) return error(503, "collection_callback_not_configured");
    const amount = fromUnits(toUnits(b.amount), 2);
    const requestHash = await sha256Hex(
      JSON.stringify({
        customer_id: b.customer_id,
        amount,
        validity_minutes: b.validity_minutes,
        external_reference: b.external_reference,
      }),
    );
    // Replay before reservation/cap validation: a full wallet must still retrieve its first request.
    const { data: previous, error: priorError } = await sb.from("rails_collections").select("*").eq("partner_id", partnerId).eq("idempotency_key", b.idempotency_key).maybeSingle();
    if (priorError) return error(503, "collection_store_unavailable");
    if (previous) return previous.request_hash !== requestHash ? error(409, "idempotency_conflict") : reply({ collection: collectionView(previous), replayed: true }, previous.status === "provisioning" || previous.status === "unknown" ? 202 : 200);
    // Reserve before calling the provider. A crashed/uncertain call is never blindly reissued.
    const { data: c, error: reserved } = await sb
      .from("rails_collections")
      .insert({
        partner_id: partnerId,
        customer_id: b.customer_id,
        amount,
        validity_minutes: b.validity_minutes,
        external_reference: b.external_reference,
        idempotency_key: b.idempotency_key,
        request_hash: requestHash,
        settlement_account: settlementAccount,
        wallet,
        fee: fromUnits(fee, 2),
      })
      .select("*")
      .single();
    if (reserved) {
      if (String(reserved.message ?? "").includes("wallet_limit_exceeded")) return error(422, "wallet_limit_exceeded");
      if (reserved.code !== "23505") return error(503, "collection_store_unavailable");
      const { data: old, error: lookupError } = await sb
        .from("rails_collections")
        .select("*")
        .eq("partner_id", partnerId)
        .eq("idempotency_key", b.idempotency_key)
        .maybeSingle();
      if (lookupError) return error(503, "collection_store_unavailable");
      if (!old || old.request_hash !== requestHash) return error(409, "idempotency_conflict");
      return reply(
        { collection: collectionView(old), replayed: true },
        old.status === "provisioning" || old.status === "unknown" ? 202 : 200,
      );
    }
    const token = await hmacHex(secret, `collection:${c.id}`);
    // Fixed server-controlled callback; never accept caller-supplied origins or settlement accounts.
    const callbackUrl = `https://api.custardai.dev/api/public/rails/webhooks/collections?id=${c.id}&token=${encodeURIComponent(token)}`;
    let result;
    try {
      result = await safeHaven("POST", "/virtual-accounts", {
        validFor: b.validity_minutes * 60,
        amountControl: "Fixed",
        amount: Number(amount),
        callbackUrl,
        externalReference: c.id,
        settlementAccount: {
          bankCode: safeHavenBaseUrl().includes("sandbox") ? "999240" : "090286",
          accountNumber: settlementAccount,
        },
      });
    } catch {
      await sb.from("rails_collections").update({ status: "unknown" }).eq("id", c.id);
      return reply(
        {
          error: "collection_creation_unknown",
          collection: collectionView({ ...c, status: "unknown" }),
        },
        202,
      );
    }
    const v = result.data?.data;
    const valid =
      result.ok &&
      (!result.data?.statusCode || result.data.statusCode === 200) &&
      typeof v?._id === "string" &&
      /^\d{10}$/.test(v?.accountNumber ?? "") &&
      Number.isFinite(Date.parse(v?.expiryDate));
    if (!valid) {
      const status =
        result.ok || result.status >= 500 || result.status === 408 ? "unknown" : "failed";
      const { error: updateError } = await sb
        .from("rails_collections")
        .update({ status })
        .eq("id", c.id);
      if (updateError) return error(503, "collection_store_unavailable");
      return reply(
        {
          error:
            status === "unknown" ? "collection_creation_unknown" : "collection_creation_failed",
          collection: collectionView({ ...c, status }),
        },
        status === "unknown" ? 202 : 502,
      );
    }
    const { data: saved, error: saveError } = await sb
      .from("rails_collections")
      .update({
        status: "pending",
        provider_account_id: v._id,
        account_number: v.accountNumber,
        account_name: String(v.accountName ?? ""),
        expires_at: v.expiryDate,
      })
      .eq("id", c.id)
      .select("*")
      .single();
    if (saveError) return reply({ error: "collection_creation_unknown", collection_id: c.id }, 202);
    return reply({ collection: collectionView(saved) }, 201);
  }
  if (
    path.length >= 2 &&
    z.string().uuid().safeParse(path[1]).success &&
    ((req.method === "GET" && path.length === 2) ||
      (req.method === "POST" &&
        path.length === 3 &&
        (path[2] === "reconcile" || path[2] === "retry-notifications")))
  ) {
    const { data: c, error: lookupError } = await sb
      .from("rails_collections")
      .select("*")
      .eq("partner_id", partnerId)
      .eq("id", path[1])
      .maybeSingle();
    if (lookupError) return error(503, "collection_store_unavailable");
    if (!c) return error(404, "collection_not_found");
    if (req.method === "POST" && path[2] === "retry-notifications") {
      const { data: receipts, error: readError } = await sb
        .from("rails_collection_receipts")
        .select("*")
        .eq("collection_id", c.id)
        .is("delivered_at", null)
        .limit(20);
      if (readError) return error(503, "collection_delivery_store_unavailable");
      for (const receipt of receipts ?? [])
        await deliverCollectionReceipt({ ...receipt, delivery_attempts: 0 }, c);
    }
    if (req.method === "POST" && path[2] === "reconcile") {
      if (!c.provider_account_id) return error(409, "collection_not_provisioned");
      const outcome = await reconcileCollection(c);
      if (outcome instanceof Response) return outcome;
    }
    const { data: latest, error: latestError } = await sb
      .from("rails_collections")
      .select("*")
      .eq("id", c.id)
      .eq("partner_id", partnerId)
      .single();
    if (latestError) return error(503, "collection_store_unavailable");
    return reply({ collection: collectionView(latest) });
  }
  return error(404, "not_found");
}

/** Uses only the authenticated provider read, never webhook money/status/metadata. */
export function verifiedPayment(
  c: any,
  d: any,
): { session: string; amount: string; paidAt: string } | null {
  const va = typeof d?.virtualAccount === "string" ? d.virtualAccount : d?.virtualAccount?._id;
  if (
    va !== c.provider_account_id ||
    d?.creditAccountNumber !== c.account_number ||
    d?.status !== "Completed" ||
    d?.isReversed !== false ||
    d?.responseCode !== "00"
  )
    return null;
  if (typeof d?.sessionId !== "string" || !/^[A-Za-z0-9_.:-]{1,100}$/.test(d.sessionId))
    return null;
  const amount = String(d?.amount ?? "");
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || toUnits(amount) <= 0n) return null;
  const paidAt = d?.approvedAt ?? d?.createdAt;
  if (typeof paidAt !== "string" || !Number.isFinite(Date.parse(paidAt))) return null;
  return { session: d.sessionId, amount, paidAt };
}

async function reconcileCollection(c: any): Promise<Response | null> {
  let result;
  try {
    result = await safeHaven(
      "GET",
      `/virtual-accounts/${encodeURIComponent(c.provider_account_id)}/transaction`,
    );
  } catch {
    return error(503, "collection_verification_unavailable");
  }
  if (!result.ok) return error(503, "collection_verification_unavailable");
  const payment = verifiedPayment(c, result.data?.data);
  if (!payment) return error(409, "collection_payment_not_confirmed");
  const sb = await db();
  const { data: receipt, error: saveError } = await sb.rpc("confirm_rails_collection", {
    p_collection: c.id,
    p_session: payment.session,
    p_amount: payment.amount,
    p_paid_at: payment.paidAt,
  });
  if (saveError || !receipt) return error(503, "collection_confirmation_unavailable");
  // Where the money came from, as the bank recorded it: kept so the owner's own account can be offered when they take money out.
  try {
    const payer = payerOf(result.data?.data);
    if (payer && receipt.id) await sb.from("rails_collection_receipts").update({ payer }).eq("id", receipt.id).is("payer", null);
  } catch { /* a courtesy; the deposit is already booked */ }
  if (!receipt.delivered_at && Date.parse(receipt.next_delivery_at) <= Date.now())
    await deliverCollectionReceipt(receipt, c);
  return null;
}

/** Only the provider's expired account AND an empty successful transaction read release the reservation. */
export async function releaseExpiredCollections(sb: any, partnerId: string, customerId: string) {
  const { data: rows, error: readError } = await sb.from("rails_collections").select("*").eq("partner_id", partnerId).eq("customer_id", customerId).eq("wallet", true).eq("status", "pending").is("capacity_released_at", null).lte("expires_at", new Date().toISOString()).order("expires_at").limit(10);
  if (readError) return;
  for (const c of rows ?? []) {
    if (!c.provider_account_id) continue;
    try {
      const account = await safeHaven("GET", `/virtual-accounts/${encodeURIComponent(c.provider_account_id)}`);
      if (!account.ok || account.data?.data?._id !== c.provider_account_id || String(account.data?.data?.status).toLowerCase() !== "expired") continue;
      const transaction = await safeHaven("GET", `/virtual-accounts/${encodeURIComponent(c.provider_account_id)}/transaction`);
      if (!transaction.ok || Number(transaction.data?.statusCode ?? 200) >= 400) continue;
      if (transaction.data?.data === null) {
        await sb.from("rails_collections").update({ capacity_released_at: new Date().toISOString() }).eq("id", c.id).eq("partner_id", partnerId).eq("status", "pending").is("capacity_released_at", null);
      } else if (verifiedPayment(c, transaction.data?.data)) await reconcileCollection(c);
    } catch { /* uncertainty keeps the capacity held */ }
  }
}

export async function handleCollectionWebhook(req: Request): Promise<Response> {
  const url = new URL(req.url),
    id = url.searchParams.get("id") ?? "",
    secret = process.env["RAILS_WEBHOOK_TOKEN"];
  if (
    !z.string().uuid().safeParse(id).success ||
    !secret ||
    secret.length < 16 ||
    !safeEqual(url.searchParams.get("token") ?? "", await hmacHex(secret, `collection:${id}`))
  )
    return error(401, "bad_token");
  let payload;
  try {
    payload = await req.json();
  } catch {
    return error(400, "invalid_json");
  }
  if (payload?.type !== "virtualAccount.transfer") return error(422, "invalid_collection_event");
  const sb = await db();
  const { data: c, error: lookupError } = await sb
    .from("rails_collections")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) return error(503, "collection_store_unavailable");
  if (!c) return error(404, "collection_not_found");
  if (!c.provider_account_id) return error(503, "collection_not_provisioned");
  const outcome = await reconcileCollection(c);
  return outcome?.status === 409
    ? error(503, "collection_payment_not_confirmed")
    : (outcome ?? reply({ ok: true }));
}

export function receiptEvent(r: any, c: any) {
  return {
    id: r.id,
    type: r.status === "succeeded" ? "collection.succeeded" : "collection.review",
    data: {
      collection_id: c.id,
      customer_id: c.customer_id,
      external_reference: c.external_reference,
      amount: fromUnits(toUnits(String(r.amount)), 2),
      fee: fromUnits(toUnits(String(c.fee ?? "0")), 2),
      credited_amount: fromUnits(toUnits(String(r.amount)) - toUnits(String(c.fee ?? "0")), 2),
      funding: c.wallet ? "wallet" : "account",
      currency: "ngn",
      status: r.status,
      reason: r.reason,
      transaction_id: r.transaction_id,
      paid_at: r.paid_at,
    },
  };
}
async function deliverCollectionReceipt(r: any, c: any): Promise<void> {
  const sb = await db();
  const { data: p } = await sb
    .from("rails_partners")
    .select("webhook_url,webhook_secret")
    .eq("id", c.partner_id)
    .maybeSingle();
  let status: number | null = null;
  if (p?.webhook_url && p?.webhook_secret) {
    const body = JSON.stringify(receiptEvent(r, c)),
      t = String(Math.floor(Date.now() / 1000));
    try {
      const response = await fetch(p.webhook_url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        headers: {
          "Content-Type": "application/json",
          "X-Rails-Delivery": r.id,
          "X-Rails-Signature": `t=${t},s=${await hmacHex(p.webhook_secret, `${t}.${body}`)}`,
        },
        body,
      });
      status = response.status;
    } catch {
      /* persisted receipt is retried */
    }
  }
  const attempts = r.delivery_attempts + 1;
  const delivered = status !== null && status >= 200 && status < 300;
  const delay = nextRetryDelayMs(attempts - 1);
  const terminal = !delivered && (delay == null || !isRetryableStatus(status));
  const { error: saveError } = await sb
    .from("rails_collection_receipts")
    .update({
      delivery_attempts: attempts,
      ...(delivered ? { delivered_at: new Date().toISOString() } : {}),
      next_delivery_at:
        terminal || delivered
          ? "9999-12-31T00:00:00.000Z"
          : new Date(Date.now() + (delay ?? 0)).toISOString(),
    })
    .eq("id", r.id)
    .is("delivered_at", null);
  if (saveError) throw new Error("collection_delivery_store_unavailable");
}

/** Same authenticated watchdog tick as other notifications; no extra polling schedule. */
export async function drainCollectionReceipts(limit = 20): Promise<number> {
  const sb = await db();
  const { data: rows, error: readError } = await sb
    .from("rails_collection_receipts")
    .select("*")
    .is("delivered_at", null)
    .lte("next_delivery_at", new Date().toISOString())
    .order("next_delivery_at")
    .limit(limit);
  if (readError) throw new Error("collection_delivery_store_unavailable");
  for (const r of rows ?? []) {
    const { data: c, error: collectionError } = await sb
      .from("rails_collections")
      .select("*")
      .eq("id", r.collection_id)
      .single();
    if (collectionError) throw new Error("collection_store_unavailable");
    if (c) await deliverCollectionReceipt(r, c);
  }
  return rows?.length ?? 0;
}
