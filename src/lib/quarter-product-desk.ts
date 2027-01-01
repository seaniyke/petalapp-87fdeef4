/**
 * What a business's own business intelligence may be told about its built product, and when it may suggest a change
 * or an undo. Pure: the dashboard reads the product's facts and answers from here, so the screen and the assistant
 * follow one rule. Nothing here changes a product; the owner confirms on Home and the server decides again.
 */
export const ASK_MIN = 8;
export const ASK_MAX = 600;

export type DeskFacts = {
  product: { state: "ready" | "building" | "delayed"; url: string | null; trial?: { state: string } | null } | null;
  change: { latest: { state: "working" | "done" | "kept" | "undone"; note: string | null } | null; can_undo: boolean; left: number } | null;
};

/** An answer to the assistant carries at most 120 characters a value; a longer one would be dropped whole. */
const SAY = 120;
const short = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length <= SAY ? t : `${t.slice(0, SAY - 3).trimEnd()}...`; };

const online = (f: DeskFacts) => f.product?.state === "ready" && Boolean(f.product.url);
const paused = (f: DeskFacts) => f.product?.trial?.state === "expired";

/** Where the product stands, in words the assistant may repeat. Never a guess: only what the record says. */
export function productStanding(f: DeskFacts): { value: string; note?: string } {
  const p = f.product;
  if (!p) return { value: "No product has been built yet." };
  if (p.state === "building") return { value: "The product is being built. It is not ready yet; the owner is emailed when it is." };
  if (p.state === "delayed" || !online(f)) return { value: "The build is taking longer than usual. Quarter is on it; nothing is needed from the owner." };
  if (paused(f)) return { value: "The product is built. Its preview is paused until it is launched." };
  const last = f.change?.latest ?? null;
  const left = f.change ? `${Math.max(0, f.change.left)} of 10 changes left today.` : "";
  if (last?.state === "working") return { value: "Ready and online. A change is being made; the version online stays until it passes." };
  if (last?.state === "done") return { value: `Ready and online. The last change is live${f.change?.can_undo ? " and can be undone" : ""}.`, ...(left ? { note: left } : {}) };
  if (last?.state === "kept") return { value: "Ready and online. The last change was not made; the product is as it was.", ...(last.note ? { note: short(last.note) } : {}) };
  if (last?.state === "undone") return { value: "Ready and online. The last change was undone.", ...(left ? { note: left } : {}) };
  return { value: "Ready and online. No change has been asked for yet.", ...(left ? { note: left } : {}) };
}

/** Why a change cannot be suggested right now, or null when it can. The server checks again when the owner confirms. */
export function changeBar(f: DeskFacts): string | null {
  if (!online(f)) return f.product ? "The product is not ready yet, so there is nothing to change." : "No product has been built yet.";
  if (paused(f)) return "The preview is paused. It opens again once the product is launched.";
  if (!f.change) return "Changes are not open for this product yet.";
  if (f.change.latest?.state === "working") return "A change is already being made. The next one can be asked for when it finishes.";
  if (f.change.left <= 0) return "That's ten changes today. More can be asked for tomorrow.";
  return null;
}

/** Why an undo cannot be suggested right now, or null when it can. */
export function undoBar(f: DeskFacts): string | null {
  if (!online(f)) return "There is no finished product to undo a change on.";
  if (f.change?.latest?.state === "working") return "A change is being made. Undo opens again when it has finished.";
  return f.change?.can_undo ? null : "There is nothing to undo.";
}

/** The owner's words as the assistant passed them on: one tidy line, or null when too short to act on. */
export function askWords(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, ASK_MAX) : "";
  return t.length >= ASK_MIN ? t : null;
}

/** The services the business intelligence may suggest switching, and what each is called on screen. */
export const DESK_PARTS = ["cards", "crypto", "dollars", "helper", "savings", "akawo", "cashback", "referrals"] as const;
export type DeskPart = (typeof DESK_PARTS)[number];
export const DESK_PART_NAME: Record<DeskPart, string> = {
  cards: "Cards", crypto: "Crypto", dollars: "Dollars", helper: "Customer helper",
  savings: "Savings goals", akawo: "Akawo daily savings", cashback: "Cashback", referrals: "Referrals",
};
