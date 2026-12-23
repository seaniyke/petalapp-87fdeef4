import { z } from "zod";

export const IdentityType = z.enum(["BVN", "NIN", "VNIN", "BVN_USSD"]);
export type IdentityKind = z.infer<typeof IdentityType>;
const Otp = z.string().regex(/^\d{4,10}$/, "OTP must be 4–10 digits");
const IdentityId = z.string().trim().min(1).max(100);
const Number11 = z.string().regex(/^\d{11}$/);

export const VerifyIdentity = z.object({
  type: IdentityType,
  number: z.string().min(11).max(16),
  otp: Otp.optional(),
  verifier_id: z.string().trim().min(1).max(100).optional(),
}).superRefine((b, ctx) => {
  if (!(b.type === "VNIN" ? /^[A-Za-z0-9]{16}$/ : /^\d{11}$/).test(b.number))
    ctx.addIssue({ code: "custom", path: ["number"], message: b.type === "VNIN" ? "VNIN must be 16 alphanumeric characters" : "Identity number must be 11 digits" });
  if (b.type === "VNIN" && !b.verifier_id) ctx.addIssue({ code: "custom", path: ["verifier_id"], message: "Safe Haven requires verifier_id for VNIN" });
  if (b.type === "BVN_USSD" && !b.otp) ctx.addIssue({ code: "custom", path: ["otp"], message: "Supply the code obtained through Safe Haven's BVN USSD flow" });
});
export const ValidateIdentity = z.object({ identity_id: IdentityId, otp: Otp });

export const CustomerInput = z.object({
  external_ref: z.string().min(1).max(100),
  first_name: z.string().min(1).max(80), last_name: z.string().min(1).max(80),
  email: z.string().email().max(200), phone: z.string().regex(/^\+?\d{10,15}$/),
  bvn: Number11.optional(), nin: Number11.optional(),
  identity_type: z.enum(["BVN", "NIN"]).optional(), identity_number: Number11.optional(),
  identity_id: IdentityId.optional(), otp: Otp.optional(),
  /** ISO-2 country the customer lives in. Bank and crypto accounts are opened in Nigeria only. */
  country: z.string().regex(/^[A-Za-z]{2}$/, "two-letter country code, e.g. KE").transform((v) => v.toUpperCase()).default("NG"),
  enable_crypto: z.boolean().default(false),
  /** Create nothing unless the bank account opens (a customer signing up on the business's own bank). */
  require_bank: z.boolean().default(false),
  account_type: z.enum(["individual", "business"]).default("individual"),
  business: z.object({
    company_name: z.string().trim().min(2).max(160),
    registration_number: z.string().trim().regex(/^(RC|BN)?\s?\d{4,10}$/i, "RC or BN number, e.g. RC1234567"),
  }).optional(),
}).superRefine((b, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: "custom", path: ["identity_type"], message });
  if (b.country !== "NG" && (b.account_type === "business" || b.enable_crypto || b.bvn || b.nin || b.identity_number || b.identity_id || b.otp)) {
    ctx.addIssue({ code: "custom", path: ["country"], message: "Naira bank, business and crypto accounts are opened for customers in Nigeria only; send name, email, phone and country alone" });
    return;
  }
  if (b.account_type === "business") {
    if (!b.business) ctx.addIssue({ code: "custom", path: ["business"], message: "Business accounts need company_name and registration_number" });
    if (!b.identity_id) ctx.addIssue({ code: "custom", path: ["identity_id"], message: "Business accounts need a verified director identity_id" });
    if (b.bvn || b.nin || b.identity_number || b.otp) ctx.addIssue({ code: "custom", path: ["identity_type"], message: "Business accounts use the verified director identity_id only; do not send identity numbers or otp" });
    return;
  }
  if (b.business) ctx.addIssue({ code: "custom", path: ["business"], message: "business is only for account_type business" });
  if (b.bvn && b.nin) issue("Supply either BVN or NIN, not both");
  if ((b.identity_type && !b.identity_number && !b.bvn && !b.nin) || (b.identity_number && !b.identity_type)) issue("identity_type and identity_number must identify the same document");
  if ((b.bvn && b.identity_type === "NIN") || (b.nin && b.identity_type === "BVN")) issue("Identity type conflicts with the legacy identifier");
  if (b.identity_number && (b.bvn || b.nin) && b.identity_number !== (b.bvn ?? b.nin)) issue("Conflicting identity numbers");
  if ((b.bvn || b.nin || b.identity_number || b.identity_id || b.otp) && !(customerIdentity(b) && b.identity_id && b.otp)) issue("Bank onboarding requires an identity number, identity_id and otp");
});

export function customerIdentity(b: { identity_type?: "BVN" | "NIN" | undefined; identity_number?: string | undefined; bvn?: string | undefined; nin?: string | undefined }) {
  const number = b.identity_number ?? b.bvn ?? b.nin;
  if (!number) return null;
  return { type: b.identity_type ?? (b.nin ? "NIN" : "BVN"), number };
}
export function providerIdentityType(type: IdentityKind): string {
  return type === "VNIN" ? "vNIN" : type === "BVN_USSD" ? "BVNUSSD" : type;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { return object(JSON.parse(value)); } catch { return {}; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
/**
 * Why the bank did not start a check. Safe Haven can answer HTTP 200/201 with a
 * refusal in the body's statusCode, so the body decides. `note` is for the server
 * log only: long digit runs and emails are removed, and it is never sent to a caller.
 */
export function identityRefusal(payload: unknown): { status: 422 | 502 | 503; error: string; message: string; provider_status: number | null; note: string } | null {
  const root = object(payload), record = object(root["data"]);
  const code = root["statusCode"] === undefined ? null : Number(root["statusCode"]);
  const id = record["_id"];
  const started = typeof id === "string" && id.length > 0 && id.length <= 100;
  if (started && (code === null || (code >= 200 && code < 300))) return null;
  const said = typeof root["message"] === "string" ? root["message"] : "";
  const note = said.replace(/\d{6,}/g, "[number]").replace(/\S+@\S+/g, "[email]").slice(0, 200);
  if (/insufficient|balance|funds/i.test(said))
    return { status: 503, error: "identity_not_available", message: "Identity checks are not available right now. Try again later.", provider_status: code, note };
  if (code !== null && code >= 400 && code < 500)
    return { status: 422, error: "identity_verification_failed", message: "The bank could not start a check for this number. Check the digits and try again.", provider_status: code, note };
  return { status: 502, error: "invalid_identity_response", message: "The bank's answer could not be read. Try again in a moment.", provider_status: code, note };
}

export function identityResult(payload: unknown, type: IdentityKind) {
  const root = object(payload), record = object(root["data"]);
  const status = String(record["status"] ?? "").toUpperCase();
  const success = status === "SUCCESS" && (root["statusCode"] === undefined || root["statusCode"] === 200)
    && (record["type"] === undefined || record["type"] === providerIdentityType(type));
  const verified = object(record["providerResponse"]);
  const text = (...keys: string[]) => {
    for (const key of keys) if (typeof verified[key] === "string") return verified[key] as string;
    return null;
  };
  const gender = text("gender")?.toLowerCase();
  const photo = text("photoUrl", "photo_url");
  const birth = text("dateOfBirth", "date_of_birth", "birthdate");
  const birthDate = birth && /^\d{4}-\d{2}-\d{2}$/.test(birth) && !Number.isNaN(Date.parse(birth))
    && new Date(birth).toISOString().slice(0, 10) === birth ? birth : null;
  return {
    success, status: success ? "verified" : status === "PENDING" ? "pending" : "failed", identity_type: type,
    data: success ? {
      first_name: text("firstName", "first_name", "firstname"), last_name: text("lastName", "last_name", "surname"),
      middle_name: text("middleName", "middle_name", "middlename"), phone_number: text("phoneNumber1", "phoneNumber", "phone_number", "telephoneno"),
      date_of_birth: birthDate,
      gender: gender === "male" || gender === "m" ? "male" : gender === "female" || gender === "f" ? "female" : null,
      photo_url: photo && /^https:\/\//.test(photo) ? photo : null,
    } : null,
  };
}
/** Safe Haven takes the bare digits for RC/BN numbers. */
export function registrationDigits(n: string): string { return n.replace(/\D/g, ""); }
