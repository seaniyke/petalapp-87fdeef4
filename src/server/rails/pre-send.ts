/**
 * Payments that are written down before the provider is asked (bills, crypto sent out, swaps).
 * The pending ledger row is the reservation: one request key can reach the provider once, and a retry
 * looks the payment up by our own reference instead of sending it again. Pure rules only.
 */
import { definiteRefusal, findMove } from "./crypto-ramp";
import { findSwap, swapState } from "./crypto-treasury";

export const BILL_KINDS = ["vas_airtime", "vas_data", "vas_cable_tv", "vas_utility"] as const;
/** A reservation younger than this may still be inside the request that made it, so nobody looks it up yet. */
export const RECHECK_SECONDS = 45;
/** A reservation the provider still shows nothing for after this long is put in front of the owner. */
export const OWNER_MINUTES = 30;
/** The watchdog stops looking by itself after this many days; the owner still can. */
export const SWEEP_DAYS = 7;

export type SendAnswer = "sent" | "refused" | "unclear";

/** What the crypto provider's answer to a send means. Only a plain refusal proves nothing happened. */
export function cryptoAnswer(r: { ok: boolean; status: number; data?: any; unsent?: boolean }): SendAnswer {
  if (r.ok) return r.data?.status === "error" || r.data?.data?.code ? "refused" : "sent";
  // The request never left this server.
  if (r.unsent) return "refused";
  return definiteRefusal(r.status) && r.status !== 409 ? "refused" : "unclear";
}

/** The row is still only a reservation: the provider's answer has not been written on it. */
export const isClaimed = (tx: any): boolean => tx?.details?.send === "claimed";
const ageSeconds = (tx: any, now: number): number => { const t = Date.parse(String(tx?.created_at ?? "")); return Number.isFinite(t) ? Math.max(0, (now - t) / 1000) : 0; };
/** Old enough that the request that made it has certainly ended. */
export const mayLookUp = (tx: any, now: number): boolean => ageSeconds(tx, now) >= RECHECK_SECONDS;
/** Not finding a payment proves nothing, so after a while only the owner may say it never happened. */
export const waitingOn = (tx: any, now: number): "confirmation" | "owner" => (ageSeconds(tx, now) >= OWNER_MINUTES * 60 ? "owner" : "confirmation");

/** A retry must be the same payment for the same customer, or the key is refused. */
export function sameRequest(tx: any, kind: string, customerId: string): boolean {
  return tx?.kind === kind && tx?.customer_id === customerId;
}

/** The bank's own record of a bill, matched on our reference; null when the list does not carry it. */
export function billRecord(list: unknown, ref: string): any | null {
  return (Array.isArray(list) ? list.find((t) => t && typeof t === "object" && (t as any).externalReference === ref) : null) ?? null;
}

/** Whether a fee sent under `ref` shows in the provider's list. Not seen means owed, never sent again. */
export function feeSeen(list: unknown, ref: string, fee: bigint): "none" | "collected" | "owed" {
  if (fee <= 0n) return "none";
  const hit = findMove(list, ref);
  return hit !== "unknown" && hit.state !== "failed" ? "collected" : "owed";
}

export { findMove, findSwap, swapState };
