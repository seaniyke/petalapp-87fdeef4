/** Exchange Open API only, never Ramp purchase limits or spot-order minima.
 * Withdrawal baseline: https://support.quidax.io/hc/en-us/articles/27688981284508-Minimum-Withdrawal-Amount
 * Read 24 Dec 2026. USDT is absent: do not invent its minimum or use a swap minimum for a send.
 * Swap limits are obtained from an actual, non-executing quotation every time.
 */
export type CryptoLimitRefusal = { status: number; code: string; message: string; minimum?: string; currency?: string };
import { decimalsFor } from "./economics";
export const PUBLISHED_SEND_MIN: Record<string, string> = {
  aave: "1", ada: "1", algo: "1", bch: "0.001", bnb: "0.0035", bonk: "1", btc: "0.00015",
  cake: "1", cfx: "1", dash: "0.05", doge: "1", dot: "1", eth: "0.001", fartcoin: "1", floki: "1",
  hype: "1", link: "1", lsk: "1", ltc: "0.001", near: "1", nos: "1", pepe: "1", pol: "1", qdx: "1",
  shib: "1", slp: "1", sol: "0.005", strk: "1", sui: "1", ton: "1", trx: "0.01", usdc: "1",
  wif: "1", xlm: "1", xrp: "1", xyo: "1", xaut: "0.0006", usat: "0.0006", axcnh: "0.0006",
};
const decimal = (v: unknown): string | null => typeof v === "string" || typeof v === "number" ? (/^\d+(\.\d+)?$/.test(String(v)) ? String(v) : null) : null;
/** Decimal comparison without rounding very small coins or long provider minima down. */
export function compareCoins(a: string, b: string): number {
  const [ai = "0", af = ""] = a.split("."), [bi = "0", bf = ""] = b.split(".");
  const places = Math.max(af.length, bf.length), x = BigInt(ai + af.padEnd(places, "0")), y = BigInt(bi + bf.padEnd(places, "0"));
  return x < y ? -1 : x > y ? 1 : 0;
}
/** A minimum rounded UP to a representable eight-decimal amount, never below the provider's limit. */
export function usableMinimum(value: string, precision = 8): string {
  const [whole = "0", frac = ""] = value.split(".");
  const scale = 10n ** BigInt(precision), units = BigInt(whole + frac.slice(0, precision).padEnd(precision, "0")) + (/[1-9]/.test(frac.slice(precision)) ? 1n : 0n);
  return `${units / scale}.${String(units % scale).padStart(precision, "0")}`.replace(/\.?0+$/, "");
}
/** Allow-listed facts from provider refusals; raw responses never leave the server. */
export function cryptoLimitRefusal(body: any): CryptoLimitRefusal | null {
  const text = String(body?.data?.message ?? body?.message ?? "");
  const hit = text.match(/minimum swap amount is\s+(\d+(?:\.\d+)?)\s+([a-z0-9]+)/i)
    ?? text.match(/Minimum\s+([a-z0-9]+)\s+value should be above\s+(\d+(?:\.\d+)?)/i)?.map((s, i, all) => i === 1 ? all[2]! : i === 2 ? all[1]! : s)
    ?? text.match(/minimum allowed amount of\s+([a-z0-9]+)\s+(\d+(?:\.\d+)?)/i)?.map((s, i, all) => i === 1 ? all[2]! : i === 2 ? all[1]! : s);
  if (hit?.[1] && hit[2] && /^[a-z0-9]{2,10}$/i.test(hit[2])) {
    const currency = hit[2].toLowerCase(), minimum = usableMinimum(hit[1], decimalsFor(currency));
    return { status: 422, code: "crypto_below_minimum", message: `Use at least ${minimum} ${currency.toUpperCase()}. Smaller amounts stay in your wallet.`, minimum, currency };
  }
  if (/below.*minimum|lower than.*minimum|too small|input greater.*value/i.test(text)) return { status: 422, code: "crypto_below_minimum", message: "This amount is below the current minimum. Your crypto stays in your wallet." };
  if (/precision/i.test(text)) return { status: 422, code: "crypto_amount_precision", message: "Use fewer decimal places for this amount. Nothing has been started." };
  return null;
}
export function sendMinimum(coin: string, network: any): string | null {
  return decimal(network?.minimum_withdrawal_amount) ?? decimal(network?.min_withdrawal_amount) ?? PUBLISHED_SEND_MIN[coin] ?? null;
}