/**
 * A business's domain name while going live, as pure rules shared by the page and the server: what it chose in
 * its application (a name it has, one to buy through Quarter, or none yet), what its order does next, and the
 * words shown for each stage. No I/O.
 */
export const DOMAIN_WAYS = ["own", "buy", "later"] as const;
export type DomainWay = (typeof DOMAIN_WAYS)[number];
export const domainWay = (v: unknown): DomainWay | null => (v === "own" || v === "buy" || v === "later" ? v : null);

/**
 * A typed domain name as it is kept: lower case, with no "https://", path or "www." in front. Null when it is
 * not a name someone could own.
 */
export function cleanName(v: unknown): string | null {
  const h = typeof v === "string" ? v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "") : "";
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(h) ? h : null;
}

/** Whether the domain step of the application is answered: a way is chosen, and a name given unless it waits. */
export function domainAnswered(way: unknown, name: unknown): boolean {
  const w = domainWay(way);
  return w === "later" || (w !== null && cleanName(name) !== null);
}

/** What the application says about the domain name, for the review and for Quarter's owner. */
export function domainSummary(way: unknown, name: unknown): string {
  const w = domainWay(way), n = cleanName(name);
  if (w === "own" && n) return `${n} (already theirs)`;
  if (w === "buy" && n) return `${n} (buying through Quarter)`;
  return w === "later" ? "Deciding later" : "";
}

export const ORDER_STATES = ["waiting", "invoiced", "paid", "registering", "registered", "connected", "problem", "closed"] as const;
export type OrderState = (typeof ORDER_STATES)[number];
export type Order = { way: "own" | "buy"; state: OrderState; tries: number; claimed_at: string | null; dns_at: string | null; app_dns_at: string | null };
/** What the business an order belongs to looks like right now. */
export type OrderFacts = { live: boolean; paid: boolean; built: boolean; host: string | null; nowMs: number };

/** How long a registration with no answer waits before the seller is asked what happened. */
export const LOOKUP_AFTER_MS = 120_000;
/** Tries at pointing or connecting a name before Quarter's owner is asked to look. */
export const MAX_TRIES = 6;

export type OrderStep =
  | { do: "wait" }
  /** The name is the business's own: save it as its address, which registers it for a certificate. */
  | { do: "connect" }
  /** Paid for: claim it, then ask the seller to register it, once. */
  | { do: "register" }
  /** Asked for, no answer kept: only look up what the seller did, never ask again. */
  | { do: "lookup" }
  /** Registered: point its records at Quarter, then connect it. */
  | { do: "point" }
  | { do: "close" }
  | { do: "stuck" };

/**
 * The one next thing an order needs. Nothing happens before the business is live and has paid for its own
 * address; a name is asked for from the seller once, and an unanswered ask is only looked up.
 */
export function orderStep(o: Order, f: OrderFacts): OrderStep {
  if (o.state === "connected" || o.state === "closed" || o.state === "problem") return { do: "wait" };
  if (!f.live || !f.paid) return { do: "wait" };
  if (o.tries >= MAX_TRIES) return { do: "stuck" };
  if (o.way === "own") {
    if (o.state !== "waiting") return { do: "wait" };
    // The owner already put another name on the business: theirs stands.
    return f.host ? { do: "close" } : { do: "connect" };
  }
  if (o.state === "paid") return { do: "register" };
  if (o.state === "registering") return f.nowMs - (Date.parse(o.claimed_at ?? "") || 0) >= LOOKUP_AFTER_MS ? { do: "lookup" } : { do: "wait" };
  if (o.state === "registered") return { do: "point" };
  return { do: "wait" };
}

/** Where a domain name stands, as the Home card shows it. */
export type DomainStage = "fee" | "pay" | "registering" | "records" | "connecting" | "live" | "problem";
export type DomainView = { host: string; stage: DomainStage; way: "own" | "buy"; web: string | null; app: string | null; price_usd: string | null; invoice: string | null };

/**
 * The stage to show: a fee or a price still to pay, a name being registered, records the owner must add, a
 * connection that only needs time, or live. `hostLive` is whether every saved address of the business serves.
 */
export function domainStage(o: Pick<Order, "way" | "state"> | null, f: { paid: boolean; host: string | null; hostLive: boolean }): DomainStage | null {
  if (o?.state === "problem") return "problem";
  if (o && o.state !== "connected" && o.state !== "closed") {
    if (!f.paid) return "fee";
    if (o.way === "buy") return o.state === "waiting" || o.state === "invoiced" ? "pay" : "registering";
    return "connecting";
  }
  if (!f.host) return null;
  if (f.hostLive) return "live";
  // A name bought through Quarter has its records added by Quarter; one the owner brought needs theirs.
  return o?.way === "buy" ? "connecting" : "records";
}

/** The title and one line for each stage, in the owner's words. */
export function stageWords(stage: DomainStage, host: string, price: string | null, fee: string): { title: string; line: string } {
  switch (stage) {
    case "fee": return { title: `Use ${host}`, line: `${fee} once, by bank transfer.` };
    case "pay": return { title: `${host} is ready for you`, line: price ? `${price} for the first year. We register and connect it for you.` : "We register and connect it for you." };
    case "registering": return { title: `Registering ${host}`, line: "Nothing for you to do. We'll email you when it's live." };
    case "records": return { title: `Connecting ${host}`, line: "Add your records where you manage the name. We'll email you when it's live." };
    case "connecting": return { title: `Connecting ${host}`, line: "Nothing for you to do. We'll email you when it's live." };
    case "live": return { title: `${host} is live`, line: "Share it with your customers." };
    case "problem": return { title: `We're sorting out ${host}`, line: "You don't need to do anything. We'll email you." };
  }
}
