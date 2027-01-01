/**
 * Customer wallets — pure rules, no I/O.
 *
 * A person with no bank account of their own (nothing proved yet, or a customer outside Nigeria) still has a
 * wallet: their naira sits in the platform's own bank account and is tracked only by the ledger. It is loaded
 * through a temporary collection account, capped by the customer's level, spent inside the business's app, and
 * paid out only to a bank account in its owner's own name. Once the owner has a bank account of their own the
 * wallet is emptied into it and takes nothing more. Customers of one business can send to each other; where the money really moves
 * depends on whether each side holds a wallet or a bank account.
 */
import { z } from "zod";
import { fromUnits, toUnits } from "./economics";
import { LEVELS, type Level, type LevelRules, type Product } from "./levels";
import { sameHolder } from "./usd-accounts";

export type Funding = "pooled" | "wallet" | "account";
type Facts = { pooled?: unknown; account_type?: unknown; safehaven_account_number?: unknown } | null | undefined;
const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

/** Where a customer's naira is: the business's pooled company customer, a person's ledger wallet, or their own bank account. */
export function fundingOf(c: Facts): Funding {
  if (c?.pooled === true) return "pooled";
  if (filled(c?.safehaven_account_number)) return "account";
  return (c?.account_type ?? "individual") === "individual" ? "wallet" : "account";
}
/** Money that never leaves the platform's account when it is spent: the ledger row is the whole movement. */
export const onLedger = (c: Facts): boolean => fundingOf(c) !== "account";
/** The mark every ledger row paid from (or into) a wallet carries; the wallet balance counts only marked rows. */
export const walletMark = (c: Facts): { funding?: "wallet" } => (fundingOf(c) === "wallet" ? { funding: "wallet" } : {});
/** The receiver's row of a transfer shares the sender's reference, so one transfer can never credit twice. */
export const receiptKey = (key: string): string => `${key}:in`;

/** What a wallet at `level` may hold and do, from the owner's level rules. `cap` null means no limit. */
export function walletTerms(level: Level, rules: LevelRules): { cap: bigint | null; products: Product[] } {
  const rule = rules[level];
  return { cap: rule.max_balance_ngn === null ? null : toUnits(rule.max_balance_ngn), products: rule.products };
}

export type WalletRefusal = { code: "level_required"; message: string; level: Level; required_level: Level | null };
/** Why a wallet at `level` may not use `product`, or null when it may. Always applied to wallets, whatever the business's level switch says. */
export function walletGate(level: Level, rules: LevelRules, product: Product): WalletRefusal | null {
  if (rules[level].products.includes(product)) return null;
  const need = LEVELS.find((l) => l > level && rules[l].products.includes(product)) ?? null;
  return { code: "level_required", level, required_level: need, message: need !== null ? `This needs level ${need} (${rules[need].name}).` : "This is not available on the customer's level." };
}

/** How much more a wallet may take in: null when it has no limit, never below zero. */
export function roomLeft(cap: bigint | null, committed: bigint): bigint | null {
  if (cap === null) return null;
  return cap > committed ? cap - committed : 0n;
}
/** Whether `amount` more fits under the limit, given everything already in or on its way in. */
export const fitsWallet = (cap: bigint | null, committed: bigint, amount: bigint): boolean => cap === null || committed + amount <= cap;

const naira = (units: bigint) => `₦${fromUnits(units, 2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
export const limitMessage = (cap: bigint, room: bigint): string =>
  room > 0n ? `This wallet can hold up to ${naira(cap)}; ${naira(room)} more fits right now.` : `This wallet is at its ${naira(cap)} limit.`;

/** A wallet as a business sees it: same shape as a bank balance, never the platform account's own figures. */
export function publicWalletBalance(balance: bigint, cap: bigint | null, committed: bigint) {
  const shown = fromUnits(balance > 0n ? balance : 0n, 2), room = roomLeft(cap, committed);
  return {
    currency: "ngn", available_balance: shown, ledger_balance: shown, account_number: null, account_name: null, bank: null, status: "active",
    can_debit: true, can_credit: true, funding: "wallet" as const,
    limit: cap === null ? null : fromUnits(cap, 2), room: room === null ? null : fromUnits(room, 2),
  };
}

const Money = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'naira as a decimal string, e.g. "2500.00"');
const Key = z.string().min(8).max(90).regex(/^[A-Za-z0-9_.:-]+$/);
export const WalletTransferInput = z.object({
  customer_id: z.string().uuid(), to_customer_id: z.string().uuid(), amount: Money,
  narration: z.string().trim().max(100).optional(), idempotency_key: Key,
}).strict();
export const WalletResolveInput = z.object({ recipient: z.string().trim().min(3).max(200), amount: Money.optional() }).strict();
export const WalletWithdrawInput = z.object({ idempotency_key: Key }).strict();
const BankCode = z.string().regex(/^\d{3,6}$/), AccountNumber = z.string().regex(/^\d{10}$/);
/** A wallet paying out to a bank account: always the owner's own, so the only choices are which account and how much. */
export const WalletCashOutInput = z.object({ bank_code: BankCode, account_number: AccountNumber, amount: Money, narration: z.string().trim().max(100).optional(), idempotency_key: Key }).strict();
export const WalletCashOutCheck = z.object({ bank_code: BankCode.optional(), account_number: AccountNumber.optional(), amount: Money.optional() }).strict()
  .refine((b) => Boolean(b.bank_code) === Boolean(b.account_number), "Send bank_code and account_number together");
export const WalletSettleInput = z.object({ status: z.enum(["successful", "failed"]) }).strict();

export type RecipientQuery = { by: "id" | "account" | "phone" | "email" | "username"; value: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How a typed recipient is looked up: customer ID, account number, phone, email or username. Null when it is none of these. */
export function recipientQuery(raw: string): RecipientQuery | null {
  const v = raw.trim();
  if (UUID.test(v)) return { by: "id", value: v.toLowerCase() };
  if (/^[^\s@,;<>"'%_\\]+@[^\s@,;<>"'%_\\]+\.[A-Za-z]{2,24}$/.test(v)) return { by: "email", value: v.toLowerCase() };
  const digits = v.replace(/[\s()-]/g, "");
  // A phone is written with its country code or a leading 0; ten bare digits are an account number.
  if (/^(\+234|234|0)\d{10}$/.test(digits)) return { by: "phone", value: digits.slice(-10) };
  if (/^\d{10}$/.test(digits)) return { by: "account", value: digits };
  const name = v.replace(/^@/, "").toLowerCase();
  return /^[a-z][a-z0-9_]{2,19}$/.test(name) ? { by: "username", value: name } : null;
}

export type TransferRoute = "ledger" | "bank" | "bank_to_wallet" | "wallet_to_bank";
/**
 * Where the money really moves. Wallet to wallet never touches the bank. An account holder pays another account
 * directly, or pays the platform account for a wallet to be credited. A wallet pays an account holder out of the
 * platform account, against a ledger hold. A pooled company customer takes no part.
 */
export function transferRoute(from: Funding, to: Funding): TransferRoute | null {
  if (from === "pooled" || to === "pooled") return null;
  if (from === "wallet") return to === "wallet" ? "ledger" : "wallet_to_bank";
  return to === "wallet" ? "bank_to_wallet" : "bank";
}

/** The receiver, as the sending business may show it before the customer confirms. */
export function publicRecipient(c: { id: string; first_name?: unknown; last_name?: unknown; username?: unknown }, funding: Funding, room: bigint | null) {
  return {
    customer_id: c.id, name: [c.first_name, c.last_name].filter(filled).join(" "), username: filled(c.username) ? String(c.username) : null,
    receives_into: funding === "wallet" ? "wallet" : "bank_account", room: room === null ? null : fromUnits(room, 2),
  };
}

/**
 * Whether a provider certainly did NOT take a payment: a plain refusal, or an accepted call whose body carries a
 * refusal. A timeout, a rate limit or a server fault is not an answer, so the money stays held.
 */
export function definiteRefusal(r: { ok: boolean; status: number; data?: any }): boolean {
  if (r.ok) return Number(r.data?.statusCode) >= 400;
  return r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
}

/** Services a business is not given, whatever its customers' levels. */
export const blocksProduct = (p: { blocked_products?: unknown } | null | undefined, product: Product): boolean =>
  Array.isArray(p?.blocked_products) && p.blocked_products.includes(product);

type Named = { first_name?: unknown; last_name?: unknown };
const words = (v: unknown) => String(v ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z ]/g, " ").split(/\s+/).filter((x) => x.length >= 2);
/** A wallet pays out only for a customer held under at least two names: one name alone matches too many accounts. */
export const hasFullName = (c: Named): boolean => new Set([...words(c.first_name), ...words(c.last_name)]).size >= 2;
/** Whether the bank's name for an account is the wallet owner's own: two of their names must appear in it. */
export const ownBankAccount = (c: Named, lookedUpName: unknown): boolean => hasFullName(c) && sameHolder(c, lookedUpName);

export type Payer = { account_number?: unknown; account_name?: unknown; bank_code?: unknown } | null | undefined;
/** Accounts this wallet was loaded from that are in the owner's own name: offered first when they take money out. */
export function paidInFrom(c: Named, payers: readonly Payer[]): { bank_code: string; account_number: string; account_name: string }[] {
  const out = new Map<string, { bank_code: string; account_number: string; account_name: string }>();
  for (const p of payers) {
    const number = p?.account_number, bank = p?.bank_code, name = p?.account_name;
    if (typeof number !== "string" || !/^\d{10}$/.test(number) || typeof bank !== "string" || !/^\d{3,6}$/.test(bank) || typeof name !== "string") continue;
    if (ownBankAccount(c, name)) out.set(`${bank}:${number}`, { bank_code: bank, account_number: number, account_name: name });
  }
  return [...out.values()].slice(0, 5);
}

export type PayoutState = "queued" | "claimed" | "done" | "unsent";
/**
 * What the background check does with a payout still open. One set aside and never handed to the bank is closed as
 * not sent after two minutes; one the bank was asked about is only ever looked up, never sent again.
 */
export function payoutStep(tx: { status?: unknown; updated_at?: unknown; details?: { payout?: unknown } | null }, nowMs: number): "wait" | "unsent" | "look_up" {
  if (tx.status !== "pending") return "wait";
  const age = nowMs - Date.parse(String(tx.updated_at ?? ""));
  if (!Number.isFinite(age)) return "wait";
  if (tx.details?.payout === "queued") return age > 120_000 ? "unsent" : "wait";
  return age > 60_000 ? "look_up" : "wait";
}
