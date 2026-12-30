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

/** Programs are views of the existing saved parts, never a second permissions store. */
export const PROGRAMS = ["bank", "cards", "wallet"] as const;
export type Program = (typeof PROGRAMS)[number];
export const PROGRAM_WORDS: Record<Program, { name: string; does: string; idea: string }> = {
  bank: { name: "Financial app", does: "Accounts, cards, payments and more under your brand.", idea: "Build a financial app with accounts, transfers, cards and customer support under my brand." },
  cards: { name: "Cards only", does: "Offer naira cards inside the app you already have.", idea: "Add naira card services to my existing app. Cards are the service I need." },
  wallet: { name: "Stablecoin wallet & checkout", does: "Receive stablecoins, collect payments and cash out to naira.", idea: "Add a stablecoin wallet and checkout to my existing app, with payment requests and cash-out to naira." },
};
/** What "Get paid" on the front page says for the visitor: payments first, on the bank every business has. It names no added part on purpose. */
export const COLLECT_IDEA = "Help me plan payment links and QR codes for my business, with seller splits and bank payouts. I want to discuss how they fit before choosing my setup.";
export function programParts(program: Program): Part[] | null {
  return program === "bank" ? null : program === "cards" ? ["cards"] : ["crypto"];
}
export function programOf(parts: Part[] | null): Program | null {
  if (parts === null || parts.length === 0) return "bank";
  if (parts.length === 1 && parts[0] === "cards") return "cards";
  if (parts.length === 1 && parts[0] === "crypto") return "wallet";
  return null;
}
/**
 * A business that built its own product, or whose customers' app leads with a product of its own (thrift), is
 * that product. It is never called "Cards only" or a wallet program, and its links never open on one service,
 * whatever single service it has switched on.
 */
export const ownProduct = (b: { path?: unknown; product_type?: unknown } | null | undefined): boolean => b?.path === "build" || (typeof b?.product_type === "string" && b.product_type.length > 0);
/** The one service a business came for, when that is all it is: cards or a wallet inside an app it already has. */
export function standaloneOf(parts: Part[] | null, own = false): "cards" | "wallet" | null {
  const program = own ? null : programOf(parts);
  return program === "cards" || program === "wallet" ? program : null;
}
export function programFromBrief(text: string): Program {
  const plan = planFromBrief(text);
  return programOf(cleanParts(plan.parts)) ?? "bank";
}
export function programGuide(parts: Part[] | null, float = false, own = false): string {
  const program = standaloneOf(parts, own);
  if (program === "cards") return float
    ? "Your card program uses a company float. Fund it, then load and manage your customers’ cards. Keep your existing app."
    : "Your card program is ready to connect to your app. Customer identity and funding are still required. If you bank elsewhere, Quarter reviews company float funding before switching it on.";
  if (program === "wallet") return "Connect stablecoin receiving and checkout to your app. Customers complete identity checks before sending or cashing out. Payments being processed keep their original reference.";
  return "Connect the services you chose to your app, or use your ready made app. Add more whenever you need them.";
}
/** One safe link into the same signed-in bank, focused on the selected service. */
export function serviceAddress(bank: string, parts: Part[] | null, own = false): string {
  const program = standaloneOf(parts, own);
  if (!program) return bank;
  const url = new URL(bank);
  // Own-domain roots redirect to /bank without query parameters; link there directly.
  if (url.pathname === "/") url.pathname = "/bank";
  url.searchParams.set("view", program);
  return url.toString();
}
/** Customer security and payment approval are dependencies, not extra products. */
export function serviceCapabilities(parts: Part[] | null, support = false): string[] {
  return ["identity", "account", "payments", ...(shows(parts, "cards") ? ["cards"] : []), ...(shows(parts, "crypto") ? ["crypto"] : []), ...(shows(parts, "dollars") ? ["usd"] : []), ...(support ? ["support"] : [])];
}

const WHOLE = /neo\s?bank|digital bank|full bank|financial app|whole bank|everything|super\s?app|all in one/i;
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

/**
 * The way a business chose to start. It decides which steps its dashboard shows, never what it may do: the
 * services its customers get are still the saved parts.
 */
export const START_PATHS = ["launch", "build", "embed"] as const;
export type StartPath = (typeof START_PATHS)[number];
export const isStartPath = (v: unknown): v is StartPath => typeof v === "string" && (START_PATHS as readonly string[]).includes(v);
export const PATH_WORDS: Record<StartPath, { name: string; short: string; does: string; idea: string }> = {
  launch: { name: "Launch a ready-made app", short: "Launch", does: "Launch a complete financial app under your brand, with the services your business needs.", idea: "Launch a ready-made financial app with accounts, transfers, bills, cards, and customer support under my brand." },
  build: { name: "Build a custom financial product", short: "Build", does: "Develop a financial product around your business model and customer experience.", idea: "Build a new financial product with a website and financial services shaped around my idea." },
  embed: { name: "Embed services into your existing product", short: "Embed", does: "Add financial services to your existing product without rebuilding it.", idea: "Add financial services such as accounts, cards, payments, or crypto to my existing app." },
};
/** What a business said it is building, in its own words. A path's stock sentence is not an idea. */
export function ownWords(brief: unknown): string | null {
  const said = typeof brief === "string" ? brief.trim() : "";
  return !said || START_PATHS.some((p) => PATH_WORDS[p].idea === said) ? null : said;
}
/**
 * The path a business is on: the one it chose, else worked out from what it already has. A business with one
 * service, a connected product or words about its own product is adding Quarter to it; one that described an
 * idea is building; anything else launched the ready-made app.
 */
export function startPathOf(b: { saved: unknown; brief: string | null; parts: Part[] | null; connected: boolean }): StartPath {
  if (isStartPath(b.saved)) return b.saved;
  const program = programOf(b.parts);
  if (program === "cards" || program === "wallet" || b.connected) return "embed";
  const brief = b.brief?.trim() ?? "";
  if (!brief || brief === PROGRAM_WORDS.bank.idea || brief === PATH_WORDS.launch.idea) return "launch";
  return planFromBrief(brief).kind === "existing" ? "embed" : "build";
}
/** A path is switched freely while a business is testing; a live product keeps the one it launched on. */
export const maySwitchPath = (status: string): boolean => status === "testing";

/**
 * How far a business adding Quarter to its own product has got: nothing yet, a working key made, or connected
 * (a key was used, or its server or website is set). Only what really happened counts.
 */
export type Connection = "none" | "key" | "connected";
export function connectionOf(b: { keys: { revoked: boolean; last_used_at: string | null }[]; webhook_url: string | null; embed_origins: string[] }): Connection {
  if (b.keys.some((k) => k.last_used_at) || b.webhook_url || b.embed_origins.length > 0) return "connected";
  return b.keys.some((k) => !k.revoked) ? "key" : "none";
}
/** What a business's customers get, in one short line. */
export function servicesLine(parts: Part[] | null): string {
  const on = PARTS.filter((p) => shows(parts, p)).map((p) => PART_WORDS[p].name.toLowerCase());
  if (on.length === PARTS.length) return "Everything is on";
  return on.length === 0 ? "Accounts, transfers and bills" : `Accounts, transfers, bills, ${on.join(", ")}`;
}

/**
 * Which dashboard menus a business owner sees. Operational menus (Inbox, Customers, Money, Set up) stay out of the
 * way for a new business until its system is ready:
 *  - Live businesses always see the full menu.
 *  - Build businesses in test mode see only Home until their web app is built and ready.
 *  - Launch businesses in test mode see only Home (their setup steps live right there) until live.
 *  - Embed businesses in test mode see Home and Connect so they can integrate right away.
 */
export function dashboardMenusFor(b: { status: string; path: StartPath; productReady: boolean }): "full" | "embed_setup" | "home_only" {
  if (b.status === "active") return "full";
  if (b.path === "build") return b.productReady ? "full" : "home_only";
  if (b.path === "embed") return "embed_setup";
  return "home_only";
}
