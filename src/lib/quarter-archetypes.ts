/**
 * The kinds of financial product a business can build on Quarter, and what each one is made of. Pure.
 *
 * A product is named by what it does, never by one service it switched on: a thrift app that also gives its
 * members cards is a thrift app. Every kind stands on the same foundation; cards, crypto, dollars and rewards
 * are add-ons the owner chooses, and the business intelligence asks which ones the customers need.
 */
import type { Part } from "./quarter-plan";

/** What every product has, whatever its kind. Never switched off and never left out of a customer's home screen. */
export const FOUNDATION = ["Sign in", "identity checks", "accounts", "transfers", "bills", "payment links", "customer support"] as const;
/** What an owner adds on top, by choice. */
export const ADD_ONS = ["cards", "crypto", "dollars", "rewards"] as const;

export type ArchetypeKey = "thrift" | "akawo" | "remittance" | "crypto" | "wallet" | "marketplace" | "cooperative" | "savings" | "payroll" | "rewards";
export type Archetype = {
  key: ArchetypeKey;
  /** As an owner reads it. */
  name: string;
  /** As the business intelligence hears it, kept short. */
  short: string;
  /** What makes this kind its own product, beyond the foundation. */
  core: string;
  /** What must be known before it can be built well. */
  ask: string;
  /** Add-ons that usually belong with it. A suggestion to raise in conversation, never switched on by itself. */
  suggests: readonly Part[];
  /** Whether its own signed-in screens exist today. The others open the ready-made app until theirs are built. */
  built: boolean;
  words: RegExp;
};

/** In the order they are matched: the more specific kinds first, a general wallet last. */
export const ARCHETYPES: readonly Archetype[] = [
  { key: "thrift", name: "Thrift and rotating savings", short: "Thrift", core: "Groups, turns, who pays whom each round and who is behind.", ask: "amount, schedule, size, fee", suggests: ["cards"], built: true,
    words: /\b(thrift|ajo|adashe|esusu|susu|osusu|rotating savings?|contribution (club|group|circle)s?|savings? (club|circle|group)s?)\b/i },
  { key: "akawo", name: "Akawo daily savings", short: "Akawo", core: "A card with a box for each day: the saver marks a set amount daily, it is paid back at the end, and the business keeps one day's amount.", ask: "daily amounts, who saves", suggests: [], built: true,
    words: /\b(akawo|daily (savings?|contributions?|thrift) (collect\w*|cards?)|daily collect\w+|savings? collectors?)\b/i },
  { key: "cooperative", name: "Cooperative society", short: "Cooperative", core: "Members, dues, shares and payouts the society approves.", ask: "dues, shares, approval", suggests: [], built: false,
    words: /\b(co-?operatives?|co-?op|credit union|society dues|members?' dues)\b/i },
  { key: "remittance", name: "Remittances and diaspora payouts", short: "Remittance", core: "A link someone abroad pays in digital dollars, by card, bank or wallet, paid out in naira to a bank account at home.", ask: "who sends, margin", suggests: ["crypto"], built: true,
    words: /\b(remit\w*|diaspora|send money home|cross.?border|from abroad|international (transfer|payment)s?)\b/i },
  { key: "marketplace", name: "Marketplace and escrow", short: "Marketplace/escrow", core: "Payments shared between sellers, held until the work is done, and refunded when it is not.", ask: "split, hold, refunds", suggests: [], built: false,
    words: /\b(marketplace|escrow|milestones?|multi.?vendor|sellers?|vendors?|creators?)\b/i },
  { key: "payroll", name: "Payroll and mass payouts", short: "Payroll", core: "Many people paid at once, on a schedule, with approval.", ask: "payees, schedule", suggests: [], built: false,
    words: /\b(payroll|salar(y|ies)|mass pay(out|ment)s?|bulk pay(out|ment)s?|disbursements?|stipends?)\b/i },
  { key: "savings", name: "Target savings", short: "Savings", core: "Goals a customer saves towards, with a rhythm and the day each one opens; the money stays set aside in their own account until then.", ask: "goals, rhythm", suggests: [], built: true,
    words: /\b(target savings?|savings? goals?|lock ?box|piggy ?bank|save towards|vaults?)\b/i },
  { key: "rewards", name: "Rewards and loyalty", short: "Rewards", core: "Cashback, invites, streaks and promo codes paid from the business's own pool.", ask: "what earns, pool funding", suggests: [], built: false,
    words: /\b(loyalty|cashback|rewards? (app|program|programme|platform)|points)\b/i },
  { key: "crypto", name: "Crypto exchange and checkout", short: "Crypto", core: "A wallet that opens on what the coins are worth, with buying, selling, receiving and automatic cash-out to naira.", ask: "coins, fee", suggests: ["crypto"], built: true,
    words: /\b(crypto\w*|stablecoins?|usdt|usdc|bitcoin|exchange|on.?ramp|off.?ramp)\b/i },
  { key: "wallet", name: "Digital bank or wallet", short: "Digital bank", core: "Everyday banking under the business's own name, with saved recipients and monthly spending insights.", ask: "audience, cards, fees", suggests: ["cards"], built: true,
    words: /\b(neo\s?bank|digital bank|wallet|banking app|financial app|super\s?app)\b/i },
];

export const archetype = (key: unknown): Archetype | null => ARCHETYPES.find((a) => a.key === key) ?? null;
/** The kind someone's own words describe, or null when they name none: then it is asked, never guessed. */
export const archetypeOf = (text: string): Archetype | null => ARCHETYPES.find((a) => a.words.test(text)) ?? null;

/** What the business intelligence is told to find out, one short clause per kind. Rewards and a general bank are covered by its other notes. */
export const ARCHETYPE_ASKS = ARCHETYPES.filter((a) => a.key !== "rewards" && a.key !== "wallet" && a.key !== "akawo").map((a) => `${a.short}: ${a.ask}`).join("; ") + ".";

/** The line an owner reads under "What customers get": the foundation, plus what its own kind adds. */
export function includedLine(b: { thrift?: boolean; akawo?: boolean; product_type?: string | null }): string {
  const all: string[] = [...FOUNDATION];
  if (b.thrift) all.splice(all.indexOf("bills") + 1, 0, "thrift groups");
  if (b.akawo) all.splice(all.indexOf("bills") + 1, 0, "daily savings cards");
  if (b.product_type === "remittance") all.splice(all.indexOf("bills") + 1, 0, "money from abroad");
  if (b.product_type === "crypto") all.splice(all.indexOf("bills") + 1, 0, "crypto wallet", "buying and selling crypto");
  if (b.product_type === "wallet") all.splice(all.indexOf("bills") + 1, 0, "saved recipients", "spending summary");
  return `${all.slice(0, -1).join(", ")} and ${all[all.length - 1] ?? ""}.`;
}
