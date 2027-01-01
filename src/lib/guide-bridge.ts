/**
 * The contract between Custard AI's assistant and Quarter's pages, as agreed in Custard's handover of 17 Dec 2026.
 *
 * The assistant asks for something by name (`quarter:action`); the page decides whether it may happen, shows the
 * screen or the filled-in form, and answers once (`quarter:action_result`) with what really happened. A request
 * never moves money: the furthest it goes is a form the person approves themselves, with their PIN in the bank.
 * The page also says where the person is (`quarter:state_update`). PINs, codes and identity numbers never travel
 * in either direction.
 */
import { z } from "zod";
import { ASK_MAX, DESK_PARTS } from "./quarter-product-desk";

export const BRIDGE = { action: "quarter:action", result: "quarter:action_result", state: "quarter:state_update" } as const;
export const SURFACES = ["landing", "partner_dashboard", "customer_bank"] as const;
export type Surface = (typeof SURFACES)[number];
/** Quarter's own assistant on Custard AI: the front page and the dashboard. Each bank's assistant is saved with the business. */
export const QUARTER_AGENT = "652c6903-e60f-44ba-9563-a46a166c3758";
/**
 * Quarter's support inside a signed-in dashboard: the staff member Custard AI made in Quarter's own workspace on
 * 30 Dec 2026. The public pages keep Quarter's receptionist (`QUARTER_AGENT`); a signed-in owner meets support here.
 */
export const QUARTER_SUPPORT_AGENT = "3b9aa675-46df-429b-ac41-be29f6a1d281";
/** Where Custard AI's own screens live. A business's co-founder is one of them, shown inside the dashboard. */
export const CUSTARD_ORIGIN = "https://custardai.dev";

/** Field names that must never arrive in a request or leave in an answer. */
const SECRET = /^(pin|cvv|cvc|otp|code|password|passcode|secret|token|bvn|nin|pan|card_number)$|_(pin|otp|token|cvv|code)$/i;
export const isSecretField = (key: string): boolean => SECRET.test(key) && key !== "destination_bank_code";

const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const text = (max: number) => z.preprocess((v) => (typeof v === "number" ? String(v) : blank(v)), z.string().trim().min(1).max(max).optional());
const oneOf = <const T extends readonly [string, ...string[]]>(values: T, upper = false) =>
  z.preprocess((v) => (typeof v === "string" ? (upper ? v.trim().toUpperCase() : v.trim().toLowerCase()) : blank(v)), z.enum(values).optional());
const whole = z.preprocess((v) => (typeof v === "string" && /^\d{1,13}$/.test(v.trim()) ? Number(v.trim()) : blank(v)), z.number().int().positive().max(1e12).optional());
const decimal = z.preprocess((v) => (typeof v === "string" && /^\d{1,13}(\.\d{1,8})?$/.test(v.trim()) ? Number(v.trim()) : blank(v)), z.number().positive().max(1e12).optional());
const need = <T extends z.ZodType>(shape: T) => shape.refine((v) => v !== undefined, "required");

/** The dashboard screens a business's assistant may open by name. Custard AI is sent this same list. */
export const PARTNER_TABS = ["overview", "inbox", "customers", "earnings", "payments", "payouts", "get_paid", "rewards", "credit", "invoices", "cards", "services", "prices", "team", "integration", "go_live", "settings"] as const;
export type PartnerTab = (typeof PARTNER_TABS)[number];
/**
 * What each name means, in the owner's words. The assistant is sent exactly this, so a word an owner uses has one
 * screen it belongs to: with no name for "what the business charges", "commission" was answered with Rewards.
 */
export const PARTNER_TAB_MEANS: Record<PartnerTab, string> = {
  overview: "Home, the next step",
  inbox: "customer messages",
  customers: "people and their levels",
  earnings: "what the business earned",
  payments: "every single payment",
  payouts: "cashing out earnings to the business's bank account",
  get_paid: "payment links, QR codes, sellers and refunds",
  rewards: "only what the business gives its customers: cashback, referrals, promo codes and the pool that pays them",
  credit: "Quarter credit and topping it up",
  invoices: "Quarter's invoices to the business",
  cards: "the company card float, only where Quarter has approved one",
  services: "the switch for each service, Cashback and Referrals among them",
  prices: "what the business charges and keeps on each service: its commission, fee, markup or price",
  team: "staff and their roles",
  integration: "Connect: the prompt, keys, alerts and allowed websites",
  go_live: "applying for real customers",
  settings: "brand, logo, colour and the owner's account",
};
/**
 * The screens that exist for a business at its stage: the assistant may open only what the owner's own menu shows.
 * A founder still shaping or building a product has Home alone, so nothing said in that conversation opens a
 * screen about money.
 */
export function tabsOpenFor(menus: "full" | "embed_setup" | "home_only", path: "launch" | "build" | "embed"): readonly PartnerTab[] {
  if (menus === "full") return PARTNER_TABS;
  if (menus === "embed_setup") return ["overview", "customers", "services", "integration", "go_live"];
  return path === "launch" ? ["overview", "services", "go_live"] : ["overview"];
}
/**
 * The screen a dashboard request ends on, whichever way it was asked: opening a tab, a named step, a report or a
 * prepared change. One answer for all of them, so the stage rule above holds for every request and not only tabs.
 */
export function landsOn(tool: string, p: Record<string, string | number>): PartnerTab {
  const word = (k: string) => String(p[k] ?? "");
  if (tool === "quarter_partner_action") return (PARTNER_TABS as readonly string[]).includes(word("tab")) ? (word("tab") as PartnerTab) : "overview";
  if (tool === "partner_step") return word("step") === "view_payout" ? "payouts" : word("step") === "open_app_look" ? "settings" : "integration";
  if (tool === "partner_report") {
    const r = word("report");
    return r === "earnings" ? "earnings" : r === "payments" ? (p["query"] ? "customers" : "payments") : r === "customer" ? "customers" : r === "credit" ? "credit" : r === "rewards" ? "rewards" : "settings";
  }
  if (tool === "partner_change") {
    const c = word("change");
    return c === "update_fee" ? "prices" : c === "update_brand_color" ? "settings" : "payouts";
  }
  return "overview";
}
/** The same for Quarter's own typed guide in the dashboard (`DASH_GO`). */
export const GUIDE_GO_TAB: Record<string, PartnerTab> = { earnings: "payouts", getpaid: "get_paid", customers: "customers", install: "integration", settings: "settings", keys: "integration" };
/** The parts of the front page, and the public pages, Quarter's receptionist may bring into view. */
export const LANDING_TARGETS = ["hero", "ways", "paid", "cards", "crypto", "tour", "prompt", "launch", "build", "embed", "dashboard", "signup"] as const;

/** Every request a page accepts, with the details each may carry. Anything else is left out or refused. */
export const TOOLS = {
  landing: {
    quarter_navigate: z.object({ target: need(oneOf(LANDING_TARGETS)) }),
    quarter_simulate_crypto: z.object({ asset: oneOf(["USDT", "BTC"], true), amount_ngn: decimal, stage: oneOf(["quote", "wallet", "send"]) }),
    quarter_select_card_finish: z.object({ finish: oneOf(["titanium", "carbon", "sand", "emerald"]), currency: oneOf(["NGN", "USD"], true) }),
  },
  partner_dashboard: {
    quarter_partner_action: z.object({ tab: need(oneOf(PARTNER_TABS)) }),
    partner_step: z.object({ step: need(oneOf(["copy_key", "open_custom_domain", "view_payout", "open_app_look"])) }),
    // The co-founder suggests switching one of the services customers get on or off; the owner says yes or no in the studio.
    studio_part: z.object({
      part: need(oneOf(DESK_PARTS)),
      state: need(z.preprocess((v) => (v === true || v === "true" || v === "on" || v === "enabled" ? "on" : v === false || v === "false" || v === "off" || v === "disabled" ? "off" : blank(v)), z.enum(["on", "off"]).optional())),
    }),
    // The co-founder suggests building the business's own product; the owner says yes or no in the studio.
    studio_build: z.object({}),
    // The co-founder suggests a change to the finished website or app in the owner's words, or undoing the last one;
    // the owner confirms on Home and the server decides again. Reading where the product stands changes nothing.
    product_change: z.object({ words: need(text(ASK_MAX)) }),
    product_undo: z.object({}),
    product_status: z.object({}),
    partner_change: z.object({
      change: need(oneOf(["update_fee", "request_payout", "update_brand_color", "update_payout_account"])),
      fee_type: oneOf(["crypto_exchange", "transfer", "card", "bills"]), fee_percent: z.preprocess((v) => (typeof v === "string" && /^\d{1,2}(\.\d{1,2})?$/.test(v.trim()) ? Number(v.trim()) : blank(v)), z.number().min(0).max(100).optional()),
      amount_kobo: whole, value: text(120),
    }),
    // Reads, never changes: the page shows the report and tells the assistant its figures.
    partner_report: z.object({
      report: need(oneOf(["earnings", "payments", "customer", "credit", "email", "rewards"])),
      period: oneOf(["today", "this_week", "last_week", "this_month", "last_month", "all"]),
      /** A named month, such as 2026-11; when given it replaces `period`. */
      month: z.preprocess((v) => (typeof v === "string" ? v.trim() : blank(v)), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional()),
      /** "service" adds what each service earned, for `earnings`. */
      breakdown: oneOf(["service"]),
      service: oneOf(["transfers", "deposits", "airtime", "data", "tv", "electricity", "crypto", "cards", "dollars"]),
      /** A customer's name, email or phone, for `customer` and for one customer's `payments`; their email, for `email`. */
      query: text(80),
      /** "yes" also starts the statement download, for `earnings` and `payments`. */
      download: z.preprocess((v) => (v === true || v === "true" || v === "yes" ? "yes" : undefined), z.enum(["yes"]).optional()),
    }),
  },
  customer_bank: {
    start_signup: z.object({ full_name: text(120), email: text(120), phone: text(20) }),
    send_money: z.object({
      currency: oneOf(["NGN"], true), amount_kobo: whole, destination_account_number: z.preprocess((v) => (typeof v === "number" ? String(v).padStart(10, "0") : blank(v)), z.string().regex(/^\d{10}$/).optional()),
      destination_bank_name: text(60), destination_bank_code: text(12), recipient_name: text(120), narration: text(60),
    }),
    pay_bill: z.object({ category: need(oneOf(["airtime", "data", "tv", "electricity"])), biller: text(60), plan: text(80), amount_kobo: whole, customer_reference: text(30) }),
    schedule_payment: z.object({ kind: oneOf(["transfer", "bill", "airtime"]), repeat: oneOf(["once", "weekly", "monthly"]) }),
    card_action: z.object({ action: need(oneOf(["issue", "fund", "show_details"])), card_currency: oneOf(["NGN", "USD"], true), amount_minor: whole, fund_from: oneOf(["NGN", "USD"], true), card_label: text(40) }),
    quarter_bank_customer_action: z.object({ action: need(oneOf(["show_qr", "freeze_card", "unfreeze_card"])), card_label: text(40) }),
    crypto_quote: z.object({ side: need(oneOf(["buy", "sell"])), asset: need(oneOf(["USDT", "BTC"], true)), amount: need(decimal), amount_in: oneOf(["NGN", "USDT", "BTC"], true) }),
    crypto_swap: z.object({ side: need(oneOf(["buy", "sell"])), asset: need(oneOf(["USDT", "BTC"], true)), amount: decimal, amount_in: oneOf(["NGN", "USDT", "BTC"], true), quote_id: text(80) }),
    // Not in Custard's list yet; the page already carries them out.
    open_tab: z.object({ tab: need(oneOf(["home", "cards", "crypto", "dollars", "me"])) }),
    start_upgrade: z.object({}),
    start_set_pin: z.object({}),
    // The assistant hands over to the business's own team: the message box opens with its summary, and the customer sends it.
    message_team: z.object({ summary: text(600) }),
  },
} as const satisfies Record<Surface, Record<string, z.ZodType>>;
export const toolNames = (surface: Surface): string[] => Object.keys(TOOLS[surface]);

/**
 * How far a request got on the page. rejected: not done, see `reason`. shown: the screen asked for is on screen.
 * prepared: a form is open and filled in, nothing has moved. awaiting_approval: the person is looking at the final
 * details. completed: Quarter's server confirmed it. cancelled: the person closed it. failed: Quarter's server refused it.
 */
export const STAGES = ["rejected", "shown", "prepared", "awaiting_approval", "completed", "cancelled", "failed"] as const;
export type Stage = (typeof STAGES)[number];
/** The three words Custard's assistant hears. */
export type Status = "completed" | "failed" | "cancelled";
export type Reason = "invalid_request" | "wrong_surface" | "unknown_action" | "unavailable" | "refused" | "superseded" | "not_offered";
export type Params = Record<string, string | number>;
export type GuideRequest = { requestId: string; tool: string; params: Params };
export type Detail = {
  reason?: Reason;
  /** With `completed`: settled, or accepted and still on its way. */
  outcome?: "successful" | "pending";
  /** With `failed`: whether it is certain that no money moved. */
  nothingMoved?: boolean;
};
/** How a form tells the assistant what its request came to. */
export type Tell = (stage: Stage, detail?: Detail, figures?: Figures) => void;
/** Confirmed figures that may ride along with an answer. Nothing outside this list leaves the page. */
export const FIGURES = ["reference", "amount", "fee", "total", "currency", "asset", "side", "rate", "pay", "receive", "quote_id", "screen", "tab", "fee_percent", "value", "card_currency", "note",
  // Reports on the partner dashboard. A customer's details are the business's own data (owner decision, 17 Dec 2026).
  "period", "service", "earned", "commission", "count", "volume", "credits", "credits_used_month", "matches", "customer_name", "email", "phone", "level", "identity", "joined", "account_number", "balance", "cards", "downloaded",
  // Earnings by service, one customer's payments, and whether an email went out (never the code or the email's text).
  "breakdown", "top_service", "transfers", "deposits", "airtime", "data", "tv", "electricity", "crypto", "dollars", "more", "last_payment", "last_status", "last_amount", "last_at",
  "last_email", "email_status", "sent_at", "sender", "sent", "failed", "bounced", "waiting", "delivery_rate",
  // Rewards: the pool and what was given, in naira as text, and whether each switch is on.
  "pool", "pool_low", "given", "cashback", "cashback_given", "referrals", "referral_given", "promo_given", "promo_codes", "invited", "joined"] as const;
export type Figures = Partial<Record<(typeof FIGURES)[number], string | number>>;
export type GuideResult = {
  type: typeof BRIDGE.result; surface: Surface; tool: string; request_id: string; status: Status;
  reason?: Reason; outcome?: "successful" | "pending"; nothing_moved?: boolean;
  /** True when this request was seen before and is being answered from memory, not carried out again. */
  repeat?: true;
} & Figures;

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Who may ask this page for something: a script running in this very page (Custard's chat script posts to the
 * page's own window), or the co-founder's own frame that this page opened, speaking from Custard AI's address.
 * Any other window, frame or address is ignored.
 */
export function trustedSender(m: { origin: string; own: string; sameWindow: boolean; cofounderFrame?: boolean }): boolean {
  return (m.sameWindow && m.origin === m.own) || (m.cofounderFrame === true && !m.sameWindow && m.origin === CUSTARD_ORIGIN);
}

export type Parsed = { ok: true; request: GuideRequest } | { ok: false; requestId: string | null; tool: string; reason: Reason };
/** Reads a request for this page. A request for another page, an unknown name, a bad detail or anything secret is refused. */
export function parseRequest(raw: unknown, surface: Surface): Parsed {
  if (!isRecord(raw) || raw["type"] !== BRIDGE.action) return { ok: false, requestId: null, tool: "", reason: "invalid_request" };
  const requestId = typeof raw["request_id"] === "string" && ID.test(raw["request_id"]) ? raw["request_id"] : null;
  const tool = typeof raw["tool"] === "string" ? raw["tool"].slice(0, 40) : "";
  const no = (reason: Reason): Parsed => ({ ok: false, requestId, tool, reason });
  if (!requestId) return no("invalid_request");
  const shapes: Record<string, z.ZodType> = TOOLS[surface];
  const shape = Object.hasOwn(shapes, tool) ? shapes[tool] : undefined;
  if (!shape) return no(SURFACES.some((s) => s !== surface && Object.hasOwn(TOOLS[s], tool)) ? "wrong_surface" : "unknown_action");
  const given = raw["parameters"] ?? {};
  if (!isRecord(given) || Object.keys(given).some(isSecretField)) return no("invalid_request");
  const params = shape.safeParse(given);
  if (!params.success) return no("invalid_request");
  const clean: Params = {};
  for (const [k, v] of Object.entries(params.data as Record<string, unknown>)) if (typeof v === "string" || typeof v === "number") clean[k] = v;
  return { ok: true, request: { requestId, tool, params: clean } };
}

const WORD: Record<Stage, Status | null> = { rejected: "failed", shown: "completed", completed: "completed", cancelled: "cancelled", failed: "failed", prepared: null, awaiting_approval: null };
function clean(figures: Figures): Figures {
  const out: Figures = {};
  for (const k of FIGURES) { const v = figures[k]; if ((typeof v === "string" && v.length > 0 && v.length <= 120) || (typeof v === "number" && Number.isFinite(v))) out[k] = v; }
  return out;
}
/**
 * The one answer a request gets, or null while the person is still deciding. A refusal is the last word only once
 * the person has left the form (`closed`); until then they may correct it and try again.
 */
export function result(surface: Surface, req: { requestId: string; tool: string }, stage: Stage, detail: Detail = {}, figures: Figures = {}, closed = false): GuideResult | null {
  const status = WORD[stage];
  if (!status || (stage === "failed" && !closed)) return null;
  return {
    type: BRIDGE.result, surface, tool: req.tool, request_id: req.requestId, status,
    ...(detail.reason ? { reason: detail.reason } : {}), ...(detail.outcome ? { outcome: detail.outcome } : {}), ...(detail.nothingMoved !== undefined ? { nothing_moved: detail.nothingMoved } : {}),
    ...clean(figures),
  };
}
/** What to say when a form closes: a refusal the person walked away from stays a refusal, anything else was cancelled. */
export const closeStage = (last: Stage): Stage => (last === "failed" ? "failed" : "cancelled");

/** Remembers what each request came to, so the same request sent twice is answered, never done twice. */
export function createLedger(limit = 200) {
  const seen = new Map<string, GuideResult>();
  return {
    get: (id: string): GuideResult | undefined => { const r = seen.get(id); return r ? { ...r, repeat: true } : undefined; },
    set(r: GuideResult) {
      seen.delete(r.request_id); seen.set(r.request_id, r);
      if (seen.size > limit) { const oldest = seen.keys().next().value; if (oldest !== undefined) seen.delete(oldest); }
    },
  };
}

export type StateValue = string | number | boolean | readonly (string | number)[] | null | undefined;
/** What a page tells the assistant about itself: flat values only, and never anything secret. */
export function stateMessage(surface: Surface, state: Record<string, StateValue>, tools: readonly string[]) {
  const out: Record<string, string | number | boolean | (string | number)[]> = {};
  for (const [k, v] of Object.entries(state)) {
    if (v === null || v === undefined || isSecretField(k) || k === "type" || k === "surface") continue;
    out[k] = Array.isArray(v) ? [...v] : (v as string | number | boolean);
  }
  return { ...out, type: BRIDGE.state, surface, available_actions: [...tools] };
}
