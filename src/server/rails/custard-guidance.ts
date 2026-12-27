/**
 * What Quarter tells every linked business's co-founder at Custard AI (its letter of 26 Dec 2026): the earning story,
 * getting paid and what is not offered, plus the dashboard actions the co-founder may ask for. Pure: the sending is
 * in custard-api.server.ts. Raise GUIDANCE_VERSION whenever a word or an action here changes, so it is sent again.
 */
import { BRIDGE, PARTNER_TABS } from "@/lib/guide-bridge";

export const GUIDANCE_VERSION = 4;
/** Custard AI shows a business's entries in full only while they stay under this many characters together. */
export const GUIDANCE_LIMIT = 3500;

/** Quarter's own entries, read by the co-founder only (`internal`), never by the bank's customers. */
export const GUIDANCE: readonly { key: string; title: string; content: string }[] = [
  { key: "quarter-story", title: "Quarter: your role, what it offers and how this business earns", content: "Quarter gives this business regulated financial services under its own brand: accounts and transfers, payment links, QR codes and split payments, bills, naira cards, crypto and stablecoin wallets, dollar accounts, sign in, identity checks and a customer helper. A business builds a new product on Quarter or embeds these services in a product it already runs.\nYour role: you are this business's planner. Start from what the owner wants its customers to be able to do, then bring Quarter's services together into one clear plan: which services, in what order, and what the customer sees at each step. Lead with what can be done and the next step to take.\nQuarter is a defined system. Plan only with the services named here and the screens of the dashboard. Never suggest another provider, tool or outside system, and never make up an endpoint, key, payment link, price or finished setup. When a goal reaches past these services, shape it with the closest ones and carry on.\nNew product: suggest building it with studio_build; the owner approves it in the studio.\nProduct they already run: agree the plan, then open Set up, Connect. The owner copies their setup prompt into their own coding tool. Their keys, alerts and allowed websites are on that same screen. The work happens in their tool, so call it connected only when Quarter shows it.\nSpeak in warm, complete sentences. Never call the product a bank.\nGoing live: testing costs nothing. After Quarter approves the business and it signs its agreement, it goes live when its first 200 credits are paid by bank transfer.\nEarnings: Quarter has a base price for each service. The business sets its own price on top and keeps what it adds. On crypto it adds its own exchange fee. On airtime and data it shares in the commission. Earnings are paid into the business's own bank account when it cashes out.\nFigures: any other price or percentage is stated only when it is on the screen being opened." },
  { key: "get-paid", title: "Quarter: getting paid with payment links, QR codes and Quarter Connect", content: "Built and in use.\nPayment links and QR codes: a payment page carrying the business's own name, logo and colour. It is paid by bank transfer, in whole naira amounts.\nQuarter Connect: each payment is shared between the business and its sellers, hosts or creators. Each share is held for a day unless the business chooses otherwise. Payouts go one at a time or all together. Refunds go back to the person who paid.\nRefunds: a refund is refused when the business's balance there no longer covers it, for example after it was paid out. It goes through once new payments come in. That is how refunds work, never a fault.\nWhere it lives: on the dashboard, under Money, Get paid. A business still testing can make links and set rules. Payments, sellers and payouts open once the business is live." },
  { key: "not-offered", title: "Quarter: staying inside what it offers", content: "Coming, not usable yet, no date to give: dollar cards, and wallets in more currencies.\nOutside Quarter: loans, savings interest, insurance, card machines, physical cards, investing, and payments in other countries. Do not bring these up yourself. When the owner asks for one, say in one short sentence that it is not part of Quarter, then move straight to how the closest services reach the same goal. Promise no date and point to no other company.\nThe customer helper answers and prepares, then waits for a yes. It does not act by itself." },
];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The whole list to save for one business. A save replaces everything there, so entries Quarter does not own (the
 * business's own, or the customer helper's) are sent back exactly as read, and only Quarter's three are rewritten.
 * Null when what was read is not a list Quarter can trust: nothing is sent rather than wiping the business's entries.
 */
export function guidanceBody(current: unknown): { items: Record<string, unknown>[] } | null {
  const list = isRecord(current) && current["ok"] === true && Array.isArray(current["items"]) ? current["items"] : null;
  if (!list) return null;
  const own = new Set(GUIDANCE.map((g) => g.key));
  const kept: Record<string, unknown>[] = [];
  for (const i of list) {
    if (!isRecord(i) || typeof i["key"] !== "string" || typeof i["title"] !== "string" || typeof i["content"] !== "string") return null;
    if (own.has(i["key"])) continue;
    kept.push({ key: i["key"], title: i["title"], content: i["content"], ...(typeof i["category"] === "string" ? { category: i["category"] } : {}), internal: i["internal"] === true });
  }
  return { items: [...kept, ...GUIDANCE.map((g) => ({ ...g, category: "service", internal: true }))] };
}

type Field = { type: "string" | "number" | "boolean"; description: string; enum?: readonly string[] };
const f = (description: string, values?: readonly string[], type: Field["type"] = "string"): Field => ({ type, description, ...(values ? { enum: values } : {}) });
type Tool = { name: string; description: string; confirm: boolean; parameters: { type: "object"; properties: Record<string, Field>; required: string[] } };
const tool = (name: string, description: string, confirm: boolean, properties: Record<string, Field>, required: string[]): Tool => ({ name, description, confirm, parameters: { type: "object", properties, required } });

/** The co-founder's dashboard actions, as the dashboard really accepts them (`TOOLS.partner_dashboard`). Numbers are `number`: Custard AI drops `integer`. */
export const COFOUNDER_TOOLS: readonly Tool[] = [
  tool("quarter_partner_action", "Open a tab of the partner dashboard, only when the owner asks to see that tab. get_paid is Money, Get paid: payment links, QR codes, sellers, payouts and refunds. For figures, a customer, payments or emails use partner_report instead. Partner dashboard only.", false,
    { tab: f("The tab to open", PARTNER_TABS) }, ["tab"]),
  tool("partner_change", "Fill in a change in the partner dashboard for the owner to check and press Save or Confirm: the crypto exchange fee, a cash-out of earnings, the brand colour or the payout account. Cash-out and payout account need an approved business. Partner dashboard only.", true, {
    change: f("The change to fill in", ["update_fee", "request_payout", "update_brand_color", "update_payout_account"]),
    fee_type: f("For update_fee: the crypto exchange fee, the one fee set here", ["crypto_exchange"]),
    fee_percent: f("For update_fee: the new fee in percent, 0 to 100", undefined, "number"),
    amount_kobo: f("For request_payout: the amount in kobo, a whole number", undefined, "number"),
    value: f("For update_brand_color the colour; for update_payout_account the account number"),
  }, ["change"]),
  tool("partner_step", "Run one named step in the partner dashboard, only when the person asked for exactly that step. Partner dashboard only.", false,
    { step: f("The step to run", ["copy_key", "open_custom_domain", "view_payout"]) }, ["step"]),
  tool("partner_report", "Answers on the partner dashboard: what was earned, payments (also one customer's), one customer's record, the credit balance, and whether emails or codes reached customers. Always use it for these, never a tab, a search or a case. Read only. Money is naira as written. No figure before its result.", false, {
    report: f("What to read", ["earnings", "payments", "customer", "credit", "email"]),
    period: f("The time covered", ["today", "this_week", "last_week", "this_month", "last_month", "all"]),
    month: f("A named month such as 2026-11; when given it replaces period"),
    breakdown: f("service adds what each service earned, for earnings", ["service"]),
    service: f("One service only", ["transfers", "deposits", "airtime", "data", "tv", "electricity", "crypto", "cards", "dollars"]),
    query: f("A customer's name, email or phone, for customer and for one customer's payments; their email, for email"),
    download: f("yes also starts the statement download, for earnings and payments", ["yes"]),
  }, ["report"]),
  tool("studio_build", "Suggest building a new financial product under this business’s own brand, using its Quarter services. Only when the owner asks for a new product, never to edit an existing app. Quarter shows the build for the owner to approve; never claim it has started or finished before Quarter reports it.", false, {}, []),
  tool("studio_part", "Suggest switching one part of this business's bank on or off: cards, crypto, dollars, or the customer helper. Quarter shows the suggestion in the studio and the owner taps yes or no; nothing changes before that. Partner dashboard only.", false,
    { part: f("The part", ["cards", "crypto", "dollars", "helper"]), state: f("Switch it on or off", ["on", "off"]) }, ["part", "state"]),
];

/** The reasons a co-founder may speak first. Unchanged: it does not offer to watch for anything else. */
const OPENINGS = [
  { name: "payout_failed", description: "a payout to the business just failed" },
  { name: "settlement_delayed", description: "a settlement is taking longer than usual" },
  { name: "needs_owner", description: "something on the dashboard is waiting for the owner to decide" },
] as const;

/**
 * The whole action list to save for one business (a save replaces it). Null when the business already holds an
 * action Quarter does not know: its details cannot be read back, so saving would delete it.
 */
export function actionsBody(current: unknown): { tools: readonly Tool[]; bridge: Record<string, string>; openings: typeof OPENINGS } | null {
  const list = isRecord(current) && current["ok"] === true && Array.isArray(current["actions"]) ? current["actions"] : null;
  if (!list) return null;
  const known = new Set(COFOUNDER_TOOLS.map((t) => t.name));
  if (!list.every((a) => isRecord(a) && typeof a["name"] === "string" && known.has(a["name"]))) return null;
  return { tools: COFOUNDER_TOOLS, bridge: { action_event: BRIDGE.action, state_event: BRIDGE.state, result_event: BRIDGE.result }, openings: OPENINGS };
}
