/**
 * The earnings example on Quarter's front page: plain arithmetic over Quarter's own price rules.
 * Every figure below is kept equal to the rules in `src/server/rails/economics.ts` by test,
 * because a page may not import values from the server.
 */

/** How many payments the example can show, smallest first. */
export const VOLUMES = [100, 1_000, 10_000, 100_000, 200_000, 500_000, 1_000_000] as const;
export const START_VOLUME = 4;

/** What the provider gives back on airtime, as seen on every recorded purchase, and the business's half of it. */
export const AIRTIME_RETURN_PCT = 3;
export const COMMISSION_SHARE_PCT = 50;

/** A business's part of each bank transfer, by the size of the transfer. */
export const TRANSFER_SHARES = [
  { amount: 2_000, share: 5 },
  { amount: 10_000, share: 10 },
  { amount: 50_000, share: 20 },
  { amount: 2_000_000, share: 50 },
] as const;

export type Money = "ngn" | "usd" | "usdt";
export type StreamId = "airtime" | "data" | "bills" | "transfers" | "inapp" | "cards" | "crypto" | "usd_accounts" | "usd_cards";
export type Stream = {
  id: StreamId;
  name: string;
  /** What is being counted, as it reads after the number. */
  unit: string;
  /** The money the business is paid in. */
  money: Money;
  /** The one thing a visitor can change besides the number of payments. */
  knob: { label: string; values: readonly number[]; start: number; money: Money };
  /** What the business makes on one payment at this setting. */
  each: (knob: number) => number;
  soon?: true;
};

const commission = (amount: number) => amount * AIRTIME_RETURN_PCT / 100 * COMMISSION_SHARE_PCT / 100;
const own = (fee: number) => fee;

export const STREAMS: readonly Stream[] = [
  { id: "airtime", name: "Airtime", unit: "airtime top ups", money: "ngn", knob: { label: "Average top up", values: [100, 200, 500, 1_000, 2_000, 5_000], start: 3, money: "ngn" }, each: commission },
  { id: "data", name: "Data", unit: "data purchases", money: "ngn", knob: { label: "Average data plan", values: [500, 1_000, 2_000, 3_000, 5_000, 10_000], start: 2, money: "ngn" }, each: commission },
  { id: "bills", name: "Bills", unit: "bills paid", money: "ngn", knob: { label: "Your fee on each bill", values: [20, 50, 100, 200, 500, 1_000], start: 2, money: "ngn" }, each: own },
  { id: "transfers", name: "Transfers", unit: "bank transfers", money: "ngn", knob: { label: "Average transfer", values: TRANSFER_SHARES.map(t => t.amount), start: 2, money: "ngn" }, each: amount => TRANSFER_SHARES.find(t => t.amount === amount)?.share ?? 0 },
  { id: "inapp", name: "In app", unit: "transfers between your customers", money: "ngn", knob: { label: "Your fee on each transfer", values: [5, 10, 20, 50, 100], start: 1, money: "ngn" }, each: own },
  { id: "cards", name: "Cards", unit: "cards created", money: "ngn", knob: { label: "Your fee on each card", values: [100, 200, 500, 1_000, 2_000], start: 2, money: "ngn" }, each: own },
  { id: "crypto", name: "Crypto", unit: "crypto swaps", money: "usdt", knob: { label: "Your fee on each swap", values: [0.5, 1, 2, 3, 5], start: 1, money: "usdt" }, each: own },
  { id: "usd_accounts", name: "Dollar accounts", unit: "dollar payments received", money: "usd", knob: { label: "Your fee on each payment", values: [0.5, 1, 2, 5, 10], start: 1, money: "usd" }, each: own },
  { id: "usd_cards", name: "Dollar cards", unit: "dollar cards created", money: "usd", knob: { label: "Your fee on each card", values: [1, 2, 3, 5, 10], start: 1, money: "usd" }, each: own, soon: true },
];

/** What the business makes in all: whole units of its money, since the example never shows kobo or cents in a total. */
export function earned(stream: Stream, volume: number, knob: number): number {
  return Math.round(stream.each(knob) * volume);
}

const WHOLE = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 });
const PART = new Intl.NumberFormat("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const count = (n: number) => WHOLE.format(n);
/** An amount as a person writes it: no decimals on a whole amount. */
export function money(n: number, kind: Money): string {
  const text = Number.isInteger(n) ? WHOLE.format(n) : PART.format(n);
  return kind === "ngn" ? `₦${text}` : kind === "usd" ? `$${text}` : `${text} USDT`;
}
/** A short mark under the slider: 1K, 200K, 1M. */
export const short = (n: number) => n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1_000 ? `${n / 1_000}K` : String(n);
