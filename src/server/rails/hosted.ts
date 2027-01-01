/**
 * The hosted pages a partner opens for a customer: what a session may show, how it is branded, where it may be
 * framed, and the customer-safe shape of each section. Pure rules, no I/O.
 *
 * A session's link (or the customer's own sign-in) is the only credential for LOOKING. Moving money is a separate
 * capability (`payments`) and always needs the customer's PIN on top; see bank.ts.
 */
import { HISTORY_PAGE } from "@/lib/bank-history";

export const HOSTED_CAPABILITIES = ["identity", "account", "cards", "support", "payments", "assistant", "crypto", "usd"] as const;
export type HostedCapability = (typeof HOSTED_CAPABILITIES)[number];

/** A link that shows money details lives at most this long, whatever the partner asked for. */
export const MAX_ACCOUNT_SESSION_MINUTES = 120;
export function sessionMinutes(capabilities: readonly string[], asked: number): number {
  return ["account", "cards", "payments", "crypto", "usd"].some((c) => capabilities.includes(c)) ? Math.min(asked, MAX_ACCOUNT_SESSION_MINUTES) : asked;
}
/** The wallet page is shown for anything beyond identity alone; a session opened only for identity keeps the identity-check page. */
export const showsWallet = (capabilities: unknown): boolean => Array.isArray(capabilities) && capabilities.some((c) => c !== "identity");

const HEX = /^#[0-9a-fA-F]{6}$/;
export const brandColor = (v: unknown): string | null => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null);
/** Black or white text, whichever reads better on the partner's colour. */
export function onColor(hex: string): "#ffffff" | "#111111" {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.4 ? "#111111" : "#ffffff";
}

/** A business's logo is only ever a file the dashboard saved in Quarter's own image storage, never an address someone typed. */
const LOGO = /^https:\/\/[a-z0-9]{10,40}\.supabase\.co\/storage\/v1\/object\/public\/petal-images\/quarter\/[0-9a-f-]{36}\/logo-[0-9a-f]{16}\.(png|jpg|webp)$/;
export const brandLogo = (v: unknown): string | null => (typeof v === "string" && LOGO.test(v) ? v : null);
export const MAX_LOGO_BYTES = 1024 * 1024;
export const LOGO_TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;
/**
 * What kind of picture these bytes really are, whatever the file was called. Drawings (SVG) are not taken:
 * one can carry code, and the file is served from a public address.
 */
export function logoKind(bytes: Uint8Array): keyof typeof LOGO_TYPES | null {
  if (bytes.byteLength < 16 || bytes.byteLength > MAX_LOGO_BYTES) return null;
  const at = (i: number) => bytes[i] ?? 0;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "png";
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "jpg";
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return "webp";
  return null;
}

/** A website allowed to frame the pages: an https origin and nothing else (no path, no wildcard). */
export function embedOrigin(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 200 || !/^https:\/\/[a-z0-9.-]+(:\d{1,5})?\/?$/i.test(v)) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.origin === v.replace(/\/$/, "") && !u.username && !u.password ? u.origin : null;
  } catch { return null; }
}
/** The framing rule for a hosted page: only the partner's listed websites. With none listed, no site may frame it. */
export const frameOrigins = (origins: unknown): string[] => [...new Set((Array.isArray(origins) ? origins : []).map(embedOrigin).filter((o): o is string => Boolean(o)))];
export function frameAncestors(origins: unknown): string {
  const ok = frameOrigins(origins);
  return `frame-ancestors ${ok.length ? ok.join(" ") : "'none'"}`;
}

const AGENT = /^[A-Za-z0-9_\-.:]{1,200}$/;
export const supportAgent = (v: unknown): string | null => (typeof v === "string" && AGENT.test(v.trim()) ? v.trim() : null);

const money = (v: unknown): string | null => (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? v : null);
const str = (v: unknown, max = 140): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The account as the customer sees it. */
export function hostedAccount(b: any) {
  const available = money(b?.available_balance);
  if (!b || available === null) return null;
  const saved = money(b.savings_locked);
  // `balance` is what can be spent; `saved` is the part of the account set aside in savings, shown beside it.
  return { account_number: str(b.account_number, 20), account_name: str(b.account_name), bank: str(b.bank) ?? "Safe Haven MFB", balance: available, currency: "ngn" as const, ...(saved ? { saved } : {}) };
}
/** One line of activity as the customer sees it; the optional parts are what its own receipt shows. */
export type HostedLine = { direction: "credit" | "debit"; amount: string; narration: string; at: string | null; type?: string; reference?: string; balance_after?: string; reversal?: true };
const LINE_TYPES: Record<string, string> = { airtime: "Airtime", data: "Data", "cable tv": "Cable TV", electricity: "Electricity", vas: "Bill payment" };
/**
 * Recent activity, never with an id or a channel. `receipt` adds each line's payment reference and the balance after
 * it: only for a customer who signed in themselves, never on a link a business opened, whose secret is its only lock.
 */
export function hostedActivity(rows: unknown, max = 10, receipt = false): HostedLine[] {
  return (Array.isArray(rows) ? rows : []).slice(0, max).map((e: any) => {
    const credit = e?.direction === "credit", words = str(e?.narration, 200), reference = receipt ? str(e?.reference, 80) : null, after = receipt ? money(e?.balance_after) : null, reversal = e?.is_reversal === true;
    const type = reversal ? "Reversal" : words === "Service fee" ? "Service fee" : LINE_TYPES[String(e?.category ?? "").toLowerCase()] ?? (credit ? "Money in" : "Money out");
    return {
      direction: credit ? ("credit" as const) : ("debit" as const), amount: money(e?.amount) ?? "0.00", narration: words ?? (credit ? "Money in" : "Money out"), at: str(e?.at, 40), type,
      ...(reference ? { reference } : {}), ...(after ? { balance_after: after } : {}), ...(reversal ? { reversal: true as const } : {}),
    };
  });
}
/**
 * One page of the customer's full history from the partner's own statement answer, in the same shape as recent
 * activity. `more` comes from the bank's own count, never from how full the page looks (bills merge two rows into one).
 */
export function hostedHistory(body: any, page: number, receipt: boolean): { lines: HostedLine[]; more: boolean } {
  const total = Number(body?.pagination?.total);
  return { lines: hostedActivity(body?.data, HISTORY_PAGE, receipt), more: Number.isFinite(total) && (page + 1) * HISTORY_PAGE < total };
}
/** A card as the customer sees it: the masked number only. */
export function hostedCards(rows: unknown) {
  return (Array.isArray(rows) ? rows : []).map((c: any) => ({
    brand: str(c?.brand, 20), masked_pan: str(c?.masked_pan, 30), currency: String(c?.currency ?? "ngn").toLowerCase(),
    status: str(c?.status, 20) ?? "unknown", expiry: c?.expiry_month && c?.expiry_year ? `${String(c.expiry_month).padStart(2, "0")}/${String(c.expiry_year).slice(-2)}` : null,
  }));
}

export type UpgradeState = "available" | "in_progress" | "in_review" | "declined" | "bank_first" | "top" | "off";
/**
 * What the level card offers. `next` is the step still missing; `open` is the customer's unfinished check, if any;
 * `canVerify` is whether this session may start identity checks at all.
 */
export function upgradeState(next: { via: string } | null, open: { status?: unknown } | null, lastDeclined: boolean, canVerify: boolean): UpgradeState {
  if (!next) return "top";
  if (next.via === "bank_identity") return "bank_first"; // BVN or NIN is confirmed in the partner's own app
  if (open?.status === "in_review") return "in_review";
  if (!canVerify) return "off";
  if (open?.status === "pending") return "in_progress";
  return lastDeclined ? "declined" : "available";
}
