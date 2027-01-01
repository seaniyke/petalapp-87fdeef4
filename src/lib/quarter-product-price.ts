/**
 * What a business pays Quarter to go live, and what a custom app costs. Pure rules, no I/O; the database's
 * `quarter_standard_price` and `quarter_modules_on` are the same sums (owner decisions, 1 Jan 2027, replacing the
 * price that rose with build work).
 *
 * Standard: the ready-made app for the business's kind of product (and the website, when one was built) starts at
 * the floor, with everything that kind needs. Each added service switched on adds its own amount, up to the cap
 * with all of them. A custom app, designed and built for the business alone, is a separate quote paid before any
 * work starts.
 */

/** The added services that are priced. Everything else (accounts, transfers, bills, the product's own kind) is in the floor. */
export const MODULES = ["cards", "dollars", "crypto", "rewards"] as const;
export type Module = (typeof MODULES)[number];
export const isModule = (v: unknown): v is Module => typeof v === "string" && (MODULES as readonly string[]).includes(v);
/** Dollars each added service puts on the launch price. Together with the floor they make the cap. */
export const MODULE_USD: Record<Module, number> = { cards: 150, dollars: 150, crypto: 150, rewards: 50 };
export const MODULE_WORDS: Record<Module, string> = { cards: "Cards", dollars: "Dollars", crypto: "Crypto", rewards: "Rewards" };

/** The starting price: the standard app for one kind of product, own domain name and phone app included. */
export const PRICE_FLOOR = "199.99";
/** The standard app with every added service on. */
export const STANDARD_CAP = "699.99";
/** The least and the most a custom app is quoted at. */
export const CUSTOM_FLOOR = "299.99";
export const PRICE_CAP = "2999.99";

/** The services a kind of product cannot work without: they are part of its floor, never an extra. */
export function includedModules(productType: unknown): Module[] {
  return productType === "crypto" || productType === "remittance" ? ["crypto"] : [];
}

const clean = (v: unknown): Module[] => (Array.isArray(v) ? MODULES.filter((m) => v.includes(m)) : []);

/** The added services a business has switched on. Nothing saved for its parts means every part is on. */
export function modulesOn(b: { parts?: unknown; rewards?: unknown }): Module[] {
  const parts = Array.isArray(b.parts) ? b.parts : null;
  return MODULES.filter((m) => (m === "rewards" ? b.rewards === true : parts === null || parts.includes(m)));
}

/** The services of a scope that are paid for: those on, less what the product's kind already includes. */
export function chargedModules(scope: unknown, productType: unknown): Module[] {
  const free = includedModules(productType);
  return clean(scope).filter((m) => !free.includes(m));
}

const money = (n: number) => n.toFixed(2);

/** The launch price for these services on this kind of product: the floor plus each paid service. */
export function standardPrice(scope: unknown, productType: unknown): string {
  return money(Number(PRICE_FLOOR) + chargedModules(scope, productType).reduce((sum, m) => sum + MODULE_USD[m], 0));
}

/**
 * What adding services costs a business that already paid to go live: only the ones it has not paid for.
 * `paid` is what its launch covered; null means it went live before services were priced, and owes nothing.
 */
export function upgradeModules(paid: unknown, want: unknown, productType: unknown): Module[] {
  if (!Array.isArray(paid)) return [];
  const have = clean(paid);
  return chargedModules(want, productType).filter((m) => !have.includes(m));
}
export const upgradePrice = (modules: Module[]): string => money(modules.reduce((sum, m) => sum + MODULE_USD[m], 0));

/**
 * Whether a live business must pay before a service can be switched on. Never while testing (everything can be
 * tried), never for a business that went live before services were priced, never for what its kind includes.
 */
export function moduleLocked(b: { status?: unknown; launch_scope?: unknown; product_type?: unknown }, m: Module): boolean {
  return b.status === "active" && upgradeModules(b.launch_scope, [m], b.product_type).length > 0;
}

/** Which businesses pay a launch price at all: those on Launch or Build. One adding Quarter to its own product does not. */
export const standardPriced = (path: unknown): boolean => path === "launch" || path === "build";

/** What a business sees about its launch price, as it stands now. */
export type LaunchPricing = { price: string; floor: string; cap: string; on: Module[]; charged: Array<{ module: Module; name: string; usd: string }>; included: Module[]; paid: Module[] | null };
export function launchPricing(b: { parts?: unknown; rewards?: unknown; product_type?: unknown; launch_scope?: unknown }): LaunchPricing {
  const on = modulesOn(b);
  return {
    price: standardPrice(on, b.product_type), floor: PRICE_FLOOR, cap: STANDARD_CAP, on,
    charged: chargedModules(on, b.product_type).map((m) => ({ module: m, name: MODULE_WORDS[m], usd: money(MODULE_USD[m]) })),
    included: includedModules(b.product_type), paid: Array.isArray(b.launch_scope) ? clean(b.launch_scope) : null,
  };
}

// ───── A custom app ─────
/** Screens and actions the starting quote covers, and dollars for each one beyond. */
export const CUSTOM_INCLUDED = 12;
export const CUSTOM_USD_PER_PART = 75;
/**
 * The quote for a custom app, from how much it has to show and do: every kind of detail it reads and every
 * change a customer can ask for counts as one. It starts at the floor, rises a little with each, never passes
 * the cap and always ends in 9.99.
 */
export function customQuote(parts: unknown): string | null {
  const n = typeof parts === "number" ? parts : Number.NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  const tens = Math.min(300, Math.max(30, Math.ceil((300 + Math.max(0, n - CUSTOM_INCLUDED) * CUSTOM_USD_PER_PART) / 10)));
  return money(tens * 10 - 0.01);
}

/** True for a price Quarter can invoice for a launch or a custom app: text ending in 9.99, from the floor to the cap. */
export function isProductPrice(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{2,3}9\.99$/.test(v)) return false;
  const n = Number(v);
  return n >= Number(PRICE_FLOOR) && n <= Number(PRICE_CAP);
}
