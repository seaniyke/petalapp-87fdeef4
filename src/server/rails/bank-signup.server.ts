/**
 * A new customer opening an account on a business's own bank. Three proofs, in order: their email (a code we
 * send), their BVN or NIN (checked by the bank), and the code the bank texts to the phone on that BVN or NIN.
 * Only then is the customer created, through the partner's own customer route, and only if the bank account opens.
 * Nothing here stores a BVN, NIN or bank code.
 */
import { CODES_PER_HOUR, CODE_MAX_ATTEMPTS, CODE_MINUTES, SIGNUPS_PER_EMAIL_PER_DAY, SIGNUP_CODES_PER_PARTNER_HOUR, SIGNUP_IDENTITY_CHECKS, SIGNUP_MINUTES, SIGNUP_OTP_ATTEMPTS, SignupDetails, SignupFinish, intlPhone, usernameOf } from "./bank";
import { call, deliver, maySignUp, openCustomerSession, secret, sixDigits, type Site } from "./bank.server";
import { customerTrialRefusal } from "./trial.server";
import { isPreview, mayOpenCustomer } from "./launch";
import { hmacHex, randomToken, safeEqual, sha256Hex } from "./providers.server";
import { inviteCode } from "@/lib/quarter-rewards";

const codeHash = (key: string, partnerId: string, email: string, code: string) => hmacHex(key, `signup:${partnerId}:${email}:${code}`);
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Whether a business still in test mode has already opened every customer account its preview allows. A live
 * business has no cap, so this is always false for one.
 */
async function previewFull(sb: any, site: Site): Promise<boolean> {
  if (await customerTrialRefusal(sb, site.id)) return true;
  if (!isPreview(site.status)) return false;
  const { count } = await sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", site.id).neq("account_type", "business");
  return !mayOpenCustomer(site.status, count ?? 0);
}

/** Emails a code to an address that has no account here yet. Quietly does nothing when the caps are reached. */
export async function startSignup(sb: any, site: Site, email: string, origin: string): Promise<void> {
  const key = secret();
  if (!key || !maySignUp(site)) return;
  // A preview bank that has opened all the accounts it may does not start a new one.
  if (await previewFull(sb, site)) return;
  const now = Date.now(), code = sixDigits();
  // The caps are checked and the code saved in one step in the database, one business at a time, so a burst of
  // requests cannot slip past them. A refused request looks the same as a sent one.
  const { data: id, error } = await sb.rpc("rails_signup_reserve", {
    p_partner: site.id, p_email: email, p_code_hash: await codeHash(key, site.id, email, code), p_expires: iso(now + CODE_MINUTES * 60_000),
    p_hour_cap: CODES_PER_HOUR, p_day_cap: SIGNUPS_PER_EMAIL_PER_DAY, p_partner_cap: SIGNUP_CODES_PER_PARTNER_HOUR,
  });
  if (error || typeof id !== "string") return;
  // A code that could not be emailed still counts against the caps; it just can't be used.
  if (!(await deliver(site, email, null, code, "sign_up", origin, `qsignup-${id}`, sb))) await sb.from("rails_signups").update({ expires_at: iso(now) }).eq("id", id);
}

/** A right code proves the email and returns the sign-up's own secret, which the next steps must carry. */
export async function verifySignupCode(sb: any, site: Site, email: string, code: string): Promise<string | null> {
  const key = secret();
  if (!key) return null;
  const { data: row } = await sb.from("rails_signups").select("id, code_hash").eq("partner_id", site.id).eq("email", email).is("email_verified_at", null).is("completed_at", null).gt("expires_at", iso(Date.now())).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!row) return null;
  const { data: may } = await sb.rpc("rails_signup_bump", { p_id: row.id, p_field: "attempts", p_max: CODE_MAX_ATTEMPTS });
  if (may !== true || !safeEqual(String(row.code_hash), await codeHash(key, site.id, email, code))) return null;
  const token = randomToken("qn_", 40);
  const { data: won } = await sb.from("rails_signups").update({ email_verified_at: iso(Date.now()), token_hash: await sha256Hex(token), token_expires_at: iso(Date.now() + SIGNUP_MINUTES * 60_000) }).eq("id", row.id).is("email_verified_at", null).select("id").maybeSingle();
  return won ? token : null;
}

/** A sign-up whose email Google has already vouched for: the same caps as an emailed code, no code to type. */
export async function confirmedSignup(sb: any, site: Site, email: string): Promise<string | null> {
  const key = secret();
  if (!key || !maySignUp(site)) return null;
  if (await previewFull(sb, site)) return null;
  const now = Date.now();
  const { data: id, error } = await sb.rpc("rails_signup_reserve", {
    // A code nobody was sent, so this row can only be carried on by the secret below.
    p_partner: site.id, p_email: email, p_code_hash: await codeHash(key, site.id, email, randomToken("", 40)), p_expires: iso(now),
    p_hour_cap: CODES_PER_HOUR, p_day_cap: SIGNUPS_PER_EMAIL_PER_DAY, p_partner_cap: SIGNUP_CODES_PER_PARTNER_HOUR,
  });
  if (error || typeof id !== "string") return null;
  const token = randomToken("qn_", 40);
  const { data: won } = await sb.from("rails_signups").update({ email_verified_at: iso(now), token_hash: await sha256Hex(token), token_expires_at: iso(now + SIGNUP_MINUTES * 60_000) }).eq("id", id).is("email_verified_at", null).select("id").maybeSingle();
  return won ? token : null;
}

async function live(sb: any, site: Site, token: string) {
  if (!/^qn_[A-Za-z0-9]{40}$/.test(token) || !maySignUp(site)) return null;
  const { data } = await sb.from("rails_signups").select("*").eq("token_hash", await sha256Hex(token)).eq("partner_id", site.id).is("completed_at", null).gt("token_expires_at", iso(Date.now())).maybeSingle();
  return data ?? null;
}
const taken = async (sb: any, partnerId: string, email: string) => {
  const { data } = await sb.from("rails_customers").select("id").eq("partner_id", partnerId).ilike("email", email.replace(/[\\%_]/g, (ch) => `\\${ch}`)).limit(1);
  return Boolean(data?.length);
};

export type SignupStep = { ok: true } | { ok: false; message: string; restart?: boolean };
const EXPIRED = { ok: false as const, message: "This took a little too long. Start again with your email.", restart: true };

/** Step two: the person's name, phone and BVN or NIN. The bank checks the number and texts a code to the phone it holds for it. */
export async function signupIdentity(sb: any, site: Site, token: string, input: unknown, baseUrl: string): Promise<SignupStep> {
  const row = await live(sb, site, token);
  if (!row) return EXPIRED;
  const b = SignupDetails.safeParse(input);
  if (!b.success) { const i = b.error.issues[0]; return { ok: false, message: `Check your ${String(i?.path[0] ?? "details").replace(/_/g, " ")}: ${i?.message ?? "something is missing"}.` }; }
  if (await taken(sb, site.id, row.email)) return { ok: false, message: "There's already an account with this email. Sign in instead.", restart: true };
  // The username is settled before the number is checked, so a taken name never costs a check.
  const wanted = (b.data.username ?? "").trim(), username = wanted ? usernameOf(wanted) : null;
  if (wanted && !username) return { ok: false, message: "Check your username: use 3 to 20 letters, numbers or underscores, starting with a letter." };
  if (username) {
    const { data: held } = await sb.from("rails_customers").select("id").eq("partner_id", site.id).eq("username", username).limit(1);
    if (held?.length) return { ok: false, message: "That username is taken. Try another." };
  }
  const { data: may } = await sb.rpc("rails_signup_bump", { p_id: row.id, p_field: "identity_checks", p_max: SIGNUP_IDENTITY_CHECKS });
  if (may !== true) return { ok: false, message: "You've tried a few numbers already. Please start again later, or ask the business for help.", restart: true };
  const r = await call(site.id, baseUrl, "POST", "/identity/verify", { type: b.data.id_type, number: b.data.number });
  const id = typeof r.data?.identity_id === "string" ? r.data.identity_id : null;
  if (r.status !== 200 || !id) {
    if (r.status === 503 || r.status >= 500) return { ok: false, message: "The bank isn't answering right now. Please try again in a moment." };
    return { ok: false, message: `The bank couldn't find that ${b.data.id_type}. Check the 11 digits and try again.` };
  }
  const { error } = await sb.from("rails_signups").update({ first_name: b.data.first_name, last_name: b.data.last_name, phone: intlPhone(b.data.phone), identity_type: b.data.id_type, identity_id: id, otp_attempts: 0, username, referral_code: inviteCode(b.data.referral_code) }).eq("id", row.id);
  return error ? { ok: false, message: "We couldn't save that. Please try again." } : { ok: true };
}

/** Step three: the bank's code. A right code opens the bank account and signs the new customer in. */
export async function signupFinish(sb: any, site: Site, token: string, input: unknown, baseUrl: string): Promise<{ ok: true; token: string; maxAge: number } | { ok: false; message: string; restart?: boolean }> {
  const row = await live(sb, site, token);
  if (!row) return EXPIRED;
  const b = SignupFinish.safeParse(input);
  if (!b.success || !row.identity_id || !row.identity_type || !row.first_name || !row.last_name || !row.phone) return { ok: false, message: "Enter the code your bank sent you." };
  if (await taken(sb, site.id, row.email)) return { ok: false, message: "There's already an account with this email. Sign in instead.", restart: true };
  // The authoritative check: a preview bank never opens an account past its limit, however the person arrived here.
  if (await previewFull(sb, site)) return { ok: false, message: "This bank isn't opening new accounts right now. Please ask the business for help." };
  const { data: may } = await sb.rpc("rails_signup_bump", { p_id: row.id, p_field: "otp_attempts", p_max: SIGNUP_OTP_ATTEMPTS });
  if (may !== true) return { ok: false, message: "That's too many tries with this code. Go back and check your number to get a new one." };
  const r = await call(site.id, baseUrl, "POST", "/customers", {
    external_ref: `self-${row.id}`, first_name: row.first_name, last_name: row.last_name, email: row.email, phone: row.phone,
    identity_type: row.identity_type, identity_number: b.data.number, identity_id: row.identity_id, otp: b.data.otp, require_bank: true,
  });
  const customer = r.data?.customer;
  if ((r.status !== 201 && r.status !== 200) || !customer?.id || !customer.bank_account) {
    if (r.data?.error === "bank_account_not_opened") return { ok: false, message: "The bank didn't accept that code. Check it and try again, or go back to get a new one." };
    if (r.data?.error === "identity_mismatch") return { ok: false, message: "That isn't the number you gave a moment ago. Go back and enter it again." };
    if (r.data?.error === "level_required") return { ok: false, message: "New accounts can't be opened here right now." };
    return { ok: false, message: "We couldn't open your account just now. Please try again in a moment." };
  }
  await sb.from("rails_signups").update({ completed_at: iso(Date.now()), customer_id: customer.id, token_hash: null }).eq("id", row.id);
  // Somebody may have taken the name in the last minute: the account still opens, and the name can be chosen again inside.
  const username = usernameOf(row.username);
  if (username) await sb.from("rails_customers").update({ username }).eq("id", customer.id).eq("partner_id", site.id).then(() => undefined, () => undefined);
  // Who invited them is recorded once, here, and never changes; a wrong or own code is simply ignored.
  const invitedBy = inviteCode(row.referral_code);
  if (invitedBy) await sb.rpc("rails_referral_attach", { p_partner: site.id, p_friend: customer.id, p_code: invitedBy }).then(() => undefined, () => undefined);
  const session = await openCustomerSession(sb, site, String(customer.id));
  return session ? { ok: true, ...session } : { ok: false, message: "Your account is open. Sign in with your email to carry on.", restart: true };
}
