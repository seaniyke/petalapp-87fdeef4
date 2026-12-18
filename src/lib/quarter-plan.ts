/**
 * What a business's customers see beyond the parts every bank has. Pure rules, shared by the dashboard and the
 * server. Sign in, identity checks, accounts, transfers and bills are always there and are not listed here.
 */
export const PARTS = ["cards", "crypto", "dollars"] as const;
export type Part = (typeof PARTS)[number];
export const PART_WORDS: Record<Part, { name: string; does: string }> = {
  cards: { name: "Cards", does: "Cards your customers pay with" },
  crypto: { name: "Crypto", does: "Buy, hold and send, with your fee on top" },
  dollars: { name: "Dollars", does: "Receive and hold dollars" },
};
export const BRIEF_MAX = 600;

/** The saved choice as a clean list, or null when the business shows everything. */
export function cleanParts(v: unknown): Part[] | null {
  if (!Array.isArray(v)) return null;
  const on = PARTS.filter((p) => v.includes(p));
  return on.length === PARTS.length ? null : on;
}
export const shows = (parts: Part[] | null, part: Part): boolean => parts === null || parts.includes(part);

const WHOLE = /neo\s?bank|digital bank|full bank|whole bank|everything|super\s?app|all in one/i;
const NAMED: Record<Part, RegExp> = {
  crypto: /crypto|usdt|bitcoin|\bbtc\b|stablecoin|web3|\bcoins?\b/i,
  dollars: /dollar|\busd\b|\$|remit|diaspora|abroad|cross.?border|international|foreign|freelanc|\bexport|\bimport/i,
  cards: /\bcards?\b|spend|pay online|subscription|expense/i,
};
const EXISTING = /\b(my|our) (app|product|platform|website|site|store|shop|clinic|school|company|business|software|marketplace)\b|\bexisting\b|\balready (have|run|built)\b|\badd (it|this|payments|banking|wallets?|accounts?)? ?(to|into|inside)\b|\bembed/i;

/**
 * What someone's own words ask for. `existing` means they already have a product and are adding money to it.
 * Only the parts they name are switched on; a whole bank gets all of them. They can switch any part with one tap.
 */
export function planFromBrief(text: string): { kind: "new" | "existing"; parts: Part[] } {
  const kind = EXISTING.test(text) ? "existing" : "new";
  if (WHOLE.test(text)) return { kind, parts: [...PARTS] };
  return { kind, parts: PARTS.filter((p) => NAMED[p].test(text)) };
}

/**
 * Whether saving these first words may also choose the parts. Only for a business still in test mode that has
 * said nothing and chosen nothing yet: a working bank never loses a screen because its owner typed a sentence.
 */
export function plansItself(b: { status: string; brief: string | null; parts: Part[] | null }): boolean {
  return b.status === "testing" && !b.brief && b.parts === null;
}
