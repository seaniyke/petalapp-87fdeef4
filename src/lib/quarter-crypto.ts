/**
 * Crypto exchange product type: what a brief must say to be one, and the figures its first screen shows. Pure.
 * Buying, selling, receiving and auto-convert stay with the crypto wallet's own rules; nothing here moves money.
 */
export type Held = { coin: string; balance: string };
export type Price = { coin: string; buy: string; sell: string };

/** Whether someone's own words describe a crypto exchange or wallet. */
export const wantsCrypto = (text: string): boolean =>
  /\b(crypto\w*|stablecoins?|usdt|usdc|bitcoin|btc|ethereum|coin exchange|digital assets?)\b/i.test(text);

export type Holding = { coin: string; balance: number; naira: number | null };
/** Each coin a customer holds with what it would sell for now; a coin with no price is listed without a naira figure. */
export function holdings(held: readonly Held[] | null, prices: readonly Price[]): Holding[] {
  return (held ?? [])
    .filter((w) => w.coin !== "ngn" && Number(w.balance) > 0)
    .map((w) => {
      const sell = Number(prices.find((p) => p.coin === w.coin)?.sell);
      const balance = Number(w.balance);
      return { coin: w.coin, balance, naira: Number.isFinite(sell) && sell > 0 ? Math.round(balance * sell * 100) / 100 : null };
    })
    .sort((a, b) => (b.naira ?? -1) - (a.naira ?? -1));
}
/** What the priced coins would sell for now, in naira. Unpriced coins are left out, never guessed. */
export const cryptoWorth = (list: readonly Holding[]): number => Math.round(list.reduce((a, h) => a + (h.naira ?? 0), 0) * 100) / 100;
