/**
 * Quarter's invoices, as pure rules shared by the page and the server. Everything a business buys from Quarter
 * (a built product's launch, its own domain name, credits) is one invoice, paid by bank transfer only, with the
 * same branded PDF before and after it is paid. Nothing is ever paid out of a credit balance. No I/O.
 */
import { creditsForPurchase, showCredits } from "./credit-units";

export const INVOICE_KINDS = ["launch", "domain", "credit", "name", "upgrade", "custom"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
export const invoiceKind = (v: unknown): InvoiceKind => (v === "domain" || v === "credit" || v === "name" || v === "upgrade" || v === "custom" ? v : "launch");

/** What Quarter charges, in dollars, to put a ready-made bank on the business's own domain name. */
export const DOMAIN_PRICE_USD = "199.99";

/** An amount in dollars as an invoice shows it: "$1,999.99". */
export function usd(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "$0.00";
}

export const invoiceFile = (number: string) => `Quarter-Invoice-${number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;

/** The credits a credit invoice delivers, as shown: "1,000". */
export const invoiceCredits = (amountUsd: unknown): string => showCredits(creditsForPurchase(Number(amountUsd) || 0));

/** The one line an invoice carries: what was bought, and a short plain description of it. */
export function invoiceLine(kind: InvoiceKind, amountUsd: unknown, what?: string | null): { title: string; detail: string } {
  // A domain name bought through Quarter: `what` is the name itself.
  if (kind === "name") return { title: what ? `Domain name: ${what}` : "Domain name", detail: "Registered for one year and connected to your product by Quarter." };
  if (kind === "credit") return { title: `${invoiceCredits(amountUsd)} Quarter credits`, detail: "Added to your balance as soon as your transfer arrives." };
  if (kind === "upgrade") return { title: "Added services", detail: "More for your customers, switched on as soon as your transfer arrives." };
  if (kind === "custom") return { title: "Custom app", detail: "An app designed and built for your business alone, on Quarter's financial services. Work starts when this is paid." };
  if (kind === "domain") return { title: "Your own domain name", detail: "Your financial app on your own domain name. The domain itself is paid where you buy it." };
  if (what === "App launch") return { title: "App launch", detail: "Your app and financial services, live for real customers. Your own domain name and phone app included." };
  return { title: "Product launch", detail: "Your website and financial services, live for real customers. Phone app included." };
}

/** What a business is told once an invoice is paid, on screen and by email. */
export function paidWords(kind: InvoiceKind, amountUsd: unknown, business: string, live: boolean): { title: string; detail: string; subject: string } {
  if (kind === "credit") {
    const credits = invoiceCredits(amountUsd);
    if (live) return { title: `${business} is live`, detail: `${business} is open to real customers and real money, with ${credits} credits in its balance.`, subject: `${business} is live` };
    return { title: `${credits} credits added`, detail: `They are in ${business}'s balance, ready to use.`, subject: `${credits} credits added to ${business}` };
  }
  if (kind === "upgrade") return { title: "Paid. Thank you.", detail: `${business}'s added services are ready. Anything that is part of the app is already on; rewards are switched on under Set up, Services.`, subject: `Payment received for ${business}` };
  if (kind === "custom") return { title: "Paid. Thank you.", detail: `Quarter is building ${business}'s custom app now. We will email you when it is ready to try.`, subject: `Payment received for ${business}` };
  if (kind === "name") return { title: "Paid. Thank you.", detail: `We are registering ${business}'s domain name and connecting it. We will email you when it is live.`, subject: `Payment received for ${business}` };
  if (kind === "domain") return { title: "Paid. Thank you.", detail: `${business} can now use its own domain name. Add it under Set up, Connect.`, subject: `Payment received for ${business}` };
  if (live) return { title: `${business} is live`, detail: `${business} is open to real customers and real money. Your product no longer carries the preview mark or its limits.`, subject: `${business} is live` };
  return { title: "Paid. Thank you.", detail: `${business}'s product is launched.`, subject: `Payment received for ${business}` };
}

/** Where the dashboard sends a business after an invoice is paid. */
export const afterPaidPath = (kind: InvoiceKind): "/dashboard" | "/dashboard/install" | "/dashboard/credit" | "/dashboard/settings" =>
  kind === "credit" ? "/dashboard/credit" : kind === "domain" ? "/dashboard/install" : kind === "upgrade" ? "/dashboard/settings" : "/dashboard";
