/** Open a bank account later without recreating the customer or trusting partner-supplied KYC. */
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { safeHaven, sha256Hex } from "./providers.server";
import { fundingOf, definiteRefusal } from "./wallet";
import { chargeCreditNgn } from "./partner-credit.server";
import { computeFee, ruleFor, type FeeSchedule } from "./economics";
const Input = z.object({ identity_id: z.string().min(1).max(100), otp: z.string().regex(/^\d{4,8}$/), bvn: z.string().regex(/^\d{11}$/).optional(), nin: z.string().regex(/^\d{11}$/).optional() }).strict().refine((b) => Boolean(b.bvn) !== Boolean(b.nin), "Send exactly one of bvn or nin");
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
type Transfer = (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
export async function openWalletBankAccount(req: Request, p: { id: string; fee_schedule: FeeSchedule }, c: any, project: (c: any) => unknown, transfer?: Transfer) {
  if (c.safehaven_account_number) return reply({ customer: project(c), replayed: true });
  if (fundingOf(c) !== "wallet") return reply({ error: "individuals_only" }, 403);
  let raw: unknown;
  try { raw = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
  const b = Input.safeParse(raw);
  if (!b.success) return reply({ error: "invalid_request" }, 422);
  const sb: any = supabaseAdmin, type = b.data.bvn ? "BVN" : "NIN", number = b.data.bvn ?? b.data.nin!;
  const { data: identity, error } = await sb.from("rails_identity_sessions").select("partner_id,identity_type,number_hash").eq("identity_id", b.data.identity_id).maybeSingle();
  if (error) return reply({ error: "identity_store_unavailable" }, 503);
  if (!identity || identity.partner_id !== p.id || identity.identity_type !== type || identity.number_hash !== await sha256Hex(`${type}:${number}`)) return reply({ error: "identity_mismatch" }, 422);
  const attach = async (accountId: string, accountNumber: string) => {
    const { data: saved, error: saveError } = await sb.from("rails_customers").update({ safehaven_account_id: accountId, safehaven_account_number: accountNumber, kyc_level: 1, status: "active" }).eq("id", c.id).eq("partner_id", p.id).is("safehaven_account_number", null).select("*").maybeSingle();
    if (saveError || !saved) return reply({ status: "pending", reconciliation_required: true }, 202);
    await sb.from("rails_bank_openings").update({ status: "successful", updated_at: new Date().toISOString() }).eq("customer_id", c.id);
    // Quarter's own record: the bank opened the account on this number, so it is this customer's and confirmed.
    await (await import("./identity-vault.server")).recordCheckOutcome(sb, { partner_id: p.id, identity_id: b.data.identity_id, kind: type, number, customer_id: c.id, verified: true });
    await chargeCreditNgn(sb, p.id, "kyc_lookup", computeFee("0", ruleFor("kyc_lookup", p.fee_schedule)), `lookup-${b.data.identity_id}`);
    // One balance, never two: what the wallet holds moves into the new account now. The account stands whatever
    // happens to this payment; an unclear answer is looked up in the background and never sent again.
    let wallet: { status: string; amount?: string } = { status: "being_processed" };
    if (transfer) {
      try {
        const moved = await (await import("./wallet.server")).moveOwnWallet(sb, p.id, saved, transfer, `wallet-sweep-${crypto.randomUUID()}`);
        wallet = { status: moved.status === "not_moved" ? "being_processed" : moved.status, ...(moved.amount ? { amount: moved.amount } : {}) };
      } catch { /* the background pass moves it */ }
    }
    return reply({ customer: project(saved), wallet_balance_preserved: true, wallet }, 201);
  };
  const { error: reserved } = await sb.from("rails_bank_openings").insert({ customer_id: c.id, partner_id: p.id });
  if (reserved) {
    const { data: attempt, error: lookupError } = await sb.from("rails_bank_openings").select("status,account_id,account_number").eq("customer_id", c.id).eq("partner_id", p.id).maybeSingle();
    if (lookupError || !attempt) return reply({ error: "account_reservation_unavailable" }, 503);
    if (attempt.account_id && /^\d{10}$/.test(attempt.account_number ?? "")) return attach(attempt.account_id, attempt.account_number);
    if (attempt.status !== "failed") return reply({ status: "pending", reconciliation_required: true }, 202);
    const { data: claimed, error: claimError } = await sb.from("rails_bank_openings").update({ status: "provisioning", updated_at: new Date().toISOString() }).eq("customer_id", c.id).eq("status", "failed").select("customer_id").maybeSingle();
    if (claimError || !claimed) return reply({ status: "pending" }, 202);
  }
  const setStatus = (status: string) => sb.from("rails_bank_openings").update({ status, updated_at: new Date().toISOString() }).eq("customer_id", c.id);
  let r;
  try {
    r = await safeHaven("POST", "/accounts/v2/subaccount", { phoneNumber: c.phone, emailAddress: c.email, externalReference: `${p.id.slice(0, 8)}-${c.external_ref}`, identityType: type, identityNumber: number, identityId: b.data.identity_id, otp: b.data.otp, autoSweep: false });
  } catch { await setStatus("unknown"); return reply({ status: "pending", reconciliation_required: true }, 202); }
  const account = r.data?.data;
  if (definiteRefusal(r)) { await setStatus("failed"); return reply({ error: "bank_account_not_opened" }, 422); }
  if (!r.ok || !/^\d{10}$/.test(account?.accountNumber ?? "") || !(account?._id ?? account?.id)) {
    await setStatus("unknown"); return reply({ status: "pending", reconciliation_required: true }, 202);
  }
  const { error: savedAttempt } = await sb.from("rails_bank_openings").update({ status: "unknown", account_id: account._id ?? account.id, account_number: account.accountNumber, updated_at: new Date().toISOString() }).eq("customer_id", c.id);
  if (savedAttempt) return reply({ status: "pending", reconciliation_required: true }, 202);
  return attach(account._id ?? account.id, account.accountNumber);
}