/**
 * The contract between a guide (Custard AI) and Quarter's pages.
 *
 * The guide asks for something by name; the page decides whether it may happen, does it, and reports what really
 * happened. A request never moves money: the furthest it goes is a filled-in form the customer approves with
 * their PIN. Nothing here carries a balance, a name or an account: who is signed in is proved server to server,
 * never by the browser.
 */
import { z } from "zod";

export const BRIDGE_VERSION = 1;
export const BRIDGE = { request: "quarter:copilot_action", result: "quarter:action_result", state: "quarter:state_update", hello: "quarter:hello" } as const;
export const SURFACES = ["landing", "dashboard", "bank"] as const;
export type Surface = (typeof SURFACES)[number];
/** The only places a guide may speak from, besides a script running in the page itself. */
export const GUIDE_ORIGINS: readonly string[] = ["https://custardai.dev"];

const money = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/);
const none = z.object({}).strict();
/** Every request a page accepts, with the exact details each carries. Anything else is refused. */
export const ACTIONS = {
  landing: {
    show_part: z.object({ part: z.enum(["ways", "tour", "cards", "crypto", "prompt"]) }).strict(),
    open_signup: none,
  },
  dashboard: {
    open_screen: z.object({ screen: z.enum(["earnings", "customers", "install", "settings", "keys"]) }).strict(),
  },
  bank: {
    open_tab: z.object({ tab: z.enum(["home", "cards", "crypto", "dollars", "me"]) }).strict(),
    prepare_transfer: z.object({ amount: money.optional(), account_number: z.string().regex(/^\d{10}$/).optional(), bank_name: z.string().trim().min(2).max(60).optional() }).strict(),
    prepare_bill: z.object({ kind: z.enum(["airtime", "data", "tv", "power"]), amount: money.optional(), phone: z.string().regex(/^0[7-9]\d{9}$/).optional(), network: z.string().trim().min(2).max(40).optional() }).strict(),
    start_upgrade: none,
    start_set_pin: none,
  },
} as const satisfies Record<Surface, Record<string, z.ZodType>>;
export const actionNames = (surface: Surface): string[] => Object.keys(ACTIONS[surface]);

/**
 * rejected: not done, see `reason`. shown: the screen asked for is on screen. prepared: a form is open and filled in,
 * nothing has moved. awaiting_approval: the customer is looking at the final details and the PIN pad.
 * completed: Quarter's server confirmed it. cancelled: the customer closed it. failed: Quarter's server refused it.
 */
export const STATUSES = ["rejected", "shown", "prepared", "awaiting_approval", "completed", "cancelled", "failed"] as const;
export type Status = (typeof STATUSES)[number];
export type Reason = "invalid_request" | "wrong_surface" | "unknown_action" | "unavailable" | "refused" | "superseded";
export type GuideRequest = { requestId: string; action: string; params: Record<string, string> };
export type GuideResult = {
  v: typeof BRIDGE_VERSION; type: typeof BRIDGE.result; surface: Surface; requestId: string; action: string; status: Status;
  /** False while more news about this request will follow. */
  final: boolean;
  reason?: Reason;
  /** With `completed`: settled, or accepted and still on its way. */
  outcome?: "successful" | "pending";
  /** With `failed`: whether it is certain that no money left the account. */
  nothingMoved?: boolean;
  /** True when this request was seen before and is being answered from memory, not carried out again. */
  repeat?: true;
};
export type Detail = Pick<GuideResult, "reason" | "outcome" | "nothingMoved">;

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A guide's message is trusted only from Custard's own address, or from a script running in this very page. */
export function trustedSender(m: { origin: string; own: string; sameWindow: boolean }): boolean {
  return GUIDE_ORIGINS.includes(m.origin) || (m.sameWindow && m.origin === m.own);
}

export type Parsed = { ok: true; request: GuideRequest } | { ok: false; requestId: string | null; action: string; reason: Reason };
/** Reads a request for this page. A request for another page, an unknown name or extra details are all refused. */
export function parseRequest(raw: unknown, surface: Surface): Parsed {
  if (!isRecord(raw) || raw["type"] !== BRIDGE.request) return { ok: false, requestId: null, action: "", reason: "invalid_request" };
  const requestId = typeof raw["requestId"] === "string" && ID.test(raw["requestId"]) ? raw["requestId"] : null;
  const action = typeof raw["action"] === "string" ? raw["action"].slice(0, 40) : "";
  const no = (reason: Reason): Parsed => ({ ok: false, requestId, action, reason });
  if (!requestId || raw["v"] !== BRIDGE_VERSION) return no("invalid_request");
  if (raw["surface"] !== undefined && raw["surface"] !== surface) return no("wrong_surface");
  const shapes: Record<string, z.ZodType> = ACTIONS[surface];
  const shape = Object.hasOwn(shapes, action) ? shapes[action] : undefined;
  if (!shape) return no("unknown_action");
  const params = shape.safeParse(raw["params"] ?? {});
  if (!params.success) return no("invalid_request");
  return { ok: true, request: { requestId, action, params: params.data as Record<string, string> } };
}

const FINAL: ReadonlySet<Status> = new Set(["rejected", "shown", "completed", "cancelled"]);
/** A refusal is the last word only once the customer has left the form; until then they may correct it and retry. */
export function result(surface: Surface, req: { requestId: string; action: string }, status: Status, detail: Detail = {}, closed = false): GuideResult {
  return { v: BRIDGE_VERSION, type: BRIDGE.result, surface, requestId: req.requestId, action: req.action, status, final: FINAL.has(status) || (status === "failed" && closed), ...detail };
}
/** What to say when a form closes: a refusal the customer walked away from stays a refusal, anything else was cancelled. */
export const closeStatus = (last: Status): Status => (last === "failed" ? "failed" : "cancelled");

/** Remembers what each request came to, so the same request sent twice is answered, never done twice. */
export function createLedger(limit = 200) {
  const seen = new Map<string, GuideResult>();
  return {
    get: (id: string): GuideResult | undefined => { const r = seen.get(id); return r ? { ...r, repeat: true } : undefined; },
    set(r: GuideResult) {
      seen.delete(r.requestId); seen.set(r.requestId, r);
      if (seen.size > limit) { const oldest = seen.keys().next().value; if (oldest !== undefined) seen.delete(oldest); }
    },
  };
}

/** What a page tells the guide about itself: where the person is and what may be asked for. Never who they are. */
export function stateMessage(surface: Surface, state: Record<string, unknown>, actions: readonly string[]) {
  return { v: BRIDGE_VERSION, type: BRIDGE.state, surface, actions: [...actions], state };
}
