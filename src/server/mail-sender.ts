/**
 * Which verified Resend sender an email leaves from. Every email this app sends goes through Resend: Quarter's
 * own address for Quarter and a business's customers, Petal's for everything else. Pure rules only.
 */
import { fromHeader } from "./rails/partner-email";

export type MailBrand = "quarter" | "petal";

/** Templates written for Quarter, its businesses and their customers. */
const QUARTER_TEMPLATES: ReadonlySet<string> = new Set(["customer-sign-in-code", "customer-alert", "quarter-business-welcome", "crypto-orders-waiting", "crypto-sales-waiting"]);
export const mailBrand = (templateName: string): MailBrand => (QUARTER_TEMPLATES.has(templateName) ? "quarter" : "petal");

const ADDRESS = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[a-z]{2,24}$/i;
/** The From header for one brand, or null when that brand's sender is not set up. */
export function senderHeader(brand: MailBrand, name: string | null | undefined, env: Record<string, string | undefined>): string | null {
  const raw = (brand === "quarter" ? env["QUARTER_RESEND_FROM_ADDRESS"] : env["RESEND_FROM_ADDRESS"])?.trim() ?? "";
  const address = (raw.match(/<([^>]+)>/)?.[1] ?? raw).trim();
  if (!ADDRESS.test(address)) return null;
  const shown = name && name.trim().length >= 2 ? name : brand === "quarter" ? "Quarter" : "Petal";
  return fromHeader(shown, address);
}
