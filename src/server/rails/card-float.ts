/**
 * Float cards: naira cards of a business whose customers hold no bank account with us. The business keeps a
 * company float (its pooled customer), loads each card from it, and every payment is approved against that
 * card's own balance when the card provider asks. Pure rules: what the provider asks, and what it is told.
 */
import { fromUnits, toUnits } from "./economics";
import { isCardRefund } from "./card-events";

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const idOf = (v: any): string | null => str(v) ?? str(v?._id);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

export type GatewayRequest =
  | { kind: "balance"; sudoCardId: string }
  | { kind: "authorize"; sudoCardId: string; authId: string; amount: number; currency: string; details: Record<string, unknown> };

/**
 * What the card provider is asking: a card's balance, or leave to take a payment. The amount is the provider's
 * whole charge (purchase plus its own fees), as the provider states it; Quarter's margin is added separately.
 */
export function gatewayRequest(payload: any): GatewayRequest | null {
  const o = payload?.data?.object;
  if (!o || typeof o !== "object") return null;
  if (payload.type === "card.balance") {
    const sudoCardId = idOf(o._id);
    return sudoCardId ? { kind: "balance", sudoCardId } : null;
  }
  if (payload.type !== "authorization.request") return null;
  const sudoCardId = idOf(o.card), authId = idOf(o._id);
  if (!sudoCardId || !authId) return null;
  const asked = num(o.pendingRequest?.amount);
  const purchase = Math.abs(num(o.pendingRequest?.merchantAmount ?? o.merchantAmount) ?? 0);
  const providerFee = Math.abs(num(o.pendingRequest?.fee ?? o.fee) ?? 0), providerVat = Math.abs(num(o.pendingRequest?.vat ?? o.vat) ?? 0);
  const amount = asked !== null && asked > 0 ? asked : purchase + providerFee + providerVat;
  const currency = (str(o.pendingRequest?.currency) ?? str(o.currency) ?? "").toUpperCase();
  const m = o.merchant && typeof o.merchant === "object" ? o.merchant : {};
  return {
    kind: "authorize", sudoCardId, authId, amount, currency,
    details: { merchant: str(m.name), category: str(m.category), channel: str(o.transactionMetadata?.channel), purchase, provider_fee: providerFee, provider_vat: providerVat },
  };
}

/**
 * Quarter's part of the total card-processing fee. The provider's charge and VAT come first; the customer's
 * total fee is the configured target, or the provider's cost if that alone is already higher.
 */
export function cardPurchaseFee(target: bigint, providerFee: number, providerVat: number): { quarterFee: string; totalFee: string; providerCost: string } {
  const kobo = toUnits("0.01");
  const cost = BigInt(Math.max(0, Math.ceil((Math.abs(providerFee) + Math.abs(providerVat)) * 100 - 1e-9))) * kobo;
  const quarter = target > cost ? target - cost : 0n;
  return { quarterFee: fromUnits(quarter, 2), totalFee: fromUnits(cost + quarter, 2), providerCost: fromUnits(cost, 2) };
}

/** Whether a request may be put to the balance at all: naira only, a positive amount. */
export const payable = (r: { amount: number; currency: string }): boolean => r.currency === "NGN" && r.amount > 0;

type Answer = { status: number; body: Record<string, unknown> };

/** ISO 8583 answers: 00 approved, 51 not enough money, 05 refused, 96 could not decide. */
export function declineCode(reason: string | null | undefined): "51" | "05" | "96" {
  return reason === "insufficient_funds" ? "51" : reason === "unavailable" ? "96" : "05";
}

/** The answer to a payment request. Only an explicit approval approves; anything unclear is a refusal. */
export function gatewayAnswer(result: { approved?: unknown; reason?: unknown } | null | undefined): Answer {
  if (result?.approved === true) return { status: 200, body: { statusCode: 200, responseCode: "00", data: { responseCode: "00" } } };
  const code = declineCode(result ? (typeof result.reason === "string" ? result.reason : null) : "unavailable");
  return { status: 400, body: { statusCode: 400, responseCode: code, data: { responseCode: code } } };
}

/** The answer to a balance enquiry; a card that is not ours to answer for is refused. */
export function balanceAnswer(balance: unknown): Answer {
  const b = num(balance);
  if (b === null) return { status: 400, body: { statusCode: 400, responseCode: "05", data: { responseCode: "05" } } };
  return { status: 200, body: { statusCode: 200, responseCode: "00", data: { responseCode: "00", balance: Math.max(0, b) } } };
}

export type FloatSettlement = { event: "capture" | "refund" | "release"; auth: string | null; tx: string | null; amount: number; providerFee: number; providerVat: number };

/** What a later card alert means for the card's balance: a completed payment, a refund, or a hold that never completed. */
export function floatSettlement(payload: any): FloatSettlement | null {
  const o = payload?.data?.object;
  if (!o || typeof o !== "object") return null;
  const amount = Math.abs(num(o.amount) ?? 0), providerFee = Math.abs(num(o.fee) ?? 0), providerVat = Math.abs(num(o.vat) ?? 0);
  if (payload.type === "transaction.created") return { event: isCardRefund(o) ? "refund" : "capture", auth: idOf(o.authorization), tx: idOf(o._id), amount, providerFee, providerVat };
  if (payload.type === "transaction.refund") return { event: "refund", auth: idOf(o.authorization), tx: idOf(o._id), amount, providerFee, providerVat };
  if (payload.type === "authorization.declined") { const auth = idOf(o._id); return auth ? { event: "release", auth, tx: null, amount: 0, providerFee: 0, providerVat: 0 } : null; }
  return null;
}

/** The funding source the provider attached to a new card, as its id. */
export const attachedSource = (card: any): string | null => idOf(card?.fundingSource);

/**
 * Money taken off a card: the fee comes out of the amount, and what is left goes back to the float.
 * Null when the fee would take all of it.
 */
export function withdrawalParts(amount: bigint, fee: bigint): { taken: string; fee: string; returned: string } | null {
  if (amount <= 0n || fee < 0n || amount <= fee) return null;
  return { taken: fromUnits(amount, 2), fee: fromUnits(fee, 2), returned: fromUnits(amount - fee, 2) };
}

/** A withdrawal as the business sees it: the ledger row without Quarter's own split. */
export function publicWithdrawal(row: any) {
  const { platform_share: _platform, provider: _provider, card_return_state: _state, card_return_from: _from, card_return_to: _to, card_return_checked_at: _checked, ...safe } = row ?? {};
  return safe;
}
