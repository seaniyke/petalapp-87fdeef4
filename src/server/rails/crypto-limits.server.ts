import { compareCoins, cryptoLimitRefusal, sendMinimum, usableMinimum, type CryptoLimitRefusal } from "./crypto-limits";
import { quidax } from "./providers.server";
import { decimalsFor, fromUnits, toUnits } from "./economics";

const unavailable = (): CryptoLimitRefusal => ({ status: 503, code: "crypto_limits_unavailable", message: "We couldn't check the current crypto limits. Nothing has been started. Please try again later." });
const success = (r: any) => r.ok && r.data?.status !== "error" && !r.data?.data?.code;
/** Quotes only; never confirms or moves funds. The exchange, not a ticker/spot market, decides eligibility. */
export async function checkSwapAmount(from: string, to: string, amount: string, side: "from" | "to" = "from"): Promise<CryptoLimitRefusal | null> {
  const r = await quidax("POST", "/users/me/swap_quotation", { from_currency: from, to_currency: to, [side === "from" ? "from_amount" : "to_amount"]: amount });
  if (!success(r)) return cryptoLimitRefusal(r.data) ?? unavailable();
  const q = r.data?.data;
  return q?.id && String(q.from_currency).toLowerCase() === from && String(q.to_currency).toLowerCase() === to
    && Number(q.from_amount) > 0 && Number(q.to_amount) > 0 ? null : unavailable();
}
/** External sends only: internal sub-account handovers have different rules, no blockchain fee/minimum. */
export async function checkCryptoSend(user: string, coin: string, amount: string, asked?: string, serviceFee = 0n): Promise<CryptoLimitRefusal | null> {
  if (compareCoins(amount, fromUnits(toUnits(amount), decimalsFor(coin))) !== 0) return { status: 422, code: "crypto_amount_precision", message: `Use no more than ${decimalsFor(coin)} decimal places for ${coin.toUpperCase()}. Nothing has been started.` };
  const r = await quidax("GET", `/users/${encodeURIComponent(user)}/wallets/${encodeURIComponent(coin)}`);
  if (!success(r)) return unavailable();
  const wallet = r.data?.data, network = asked?.toLowerCase() || String(wallet?.default_network ?? "").toLowerCase();
  const matches = (Array.isArray(wallet?.networks) ? wallet.networks : []).filter((n: any) => String(n?.id).toLowerCase() === network);
  // Conflicting copies fail closed rather than selecting the first enabled entry.
  if (!network || !matches.length || matches.some((n: any) => n.withdraws_enabled !== true)) return { status: 422, code: "crypto_network_unavailable", message: "Sending on this network is not available. Choose another network; your crypto stays in your wallet." };
  const minimum = sendMinimum(coin, matches[0]);
  if (minimum && compareCoins(amount, minimum) < 0) return { status: 422, code: "crypto_below_minimum", message: `Use at least ${usableMinimum(minimum)} ${coin.toUpperCase()} to send.`, minimum: usableMinimum(minimum), currency: coin };
  const fee = await quidax("GET", `/users/me/fee_rule?currency=${encodeURIComponent(coin)}&amount=${encodeURIComponent(amount)}&network=${encodeURIComponent(network)}`);
  if (!success(fee)) return cryptoLimitRefusal(fee.data) ?? unavailable();
  const value = fee.data?.data?.fee, kind = fee.data?.data?.type;
  // Only the flat shape was verified live. Do not guess how an unfamiliar fee is calculated.
  if (kind !== "flat" || !/^\d+(\.\d+)?$/.test(String(value)) || !/^\d+(\.\d+)?$/.test(String(wallet?.balance))) return unavailable();
  if (toUnits(String(wallet.balance)) < toUnits(amount) + toUnits(String(value)) + serviceFee) return { status: 402, code: "crypto_amount_plus_fee", message: "Keep enough crypto for the amount, network charge and service charge. Reduce the amount to send." };
  return null;
}
/**
 * What the network itself charges to send this much of a coin, as a plain amount of that coin; null when it
 * cannot be read or is not a flat charge. Reads only: nothing is sent.
 */
export async function cryptoSendCharge(coin: string, amount: string, network: string): Promise<string | null> {
  const fee = await quidax("GET", `/users/me/fee_rule?currency=${encodeURIComponent(coin)}&amount=${encodeURIComponent(amount)}&network=${encodeURIComponent(network)}`);
  if (!success(fee)) return null;
  const value = fee.data?.data?.fee, kind = fee.data?.data?.type;
  return kind === "flat" && /^\d+(\.\d+)?$/.test(String(value)) ? String(value) : null;
}
