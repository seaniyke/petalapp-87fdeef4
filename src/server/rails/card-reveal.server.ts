import { z } from "zod";

// Temporary exception, pinned to the existing business ids, never caller-supplied names.
const BUSINESSES = new Set(["f3859de2-2097-425d-9f72-36c2f425c8b4", "0c619308-f625-4ceb-9fa3-b3173d524aff"]);
export function directRevealAllowed(partnerId: string, switchValue = process.env["SUDO_DIRECT_REVEAL_ENABLED"]): boolean {
  return switchValue !== "false" && BUSINESSES.has(partnerId);
}

const Detail = z.object({
  number: z.string().regex(/^\d{13,19}$/),
  cvv2: z.string().regex(/^\d{3,4}$/),
  expiryMonth: z.string().regex(/^(0?[1-9]|1[0-2])$/).optional(),
  expiryYear: z.string().regex(/^\d{2}(\d{2})?$/).optional(),
});

/** Only the three display fields survive; never return the provider's whole card or errors. */
export function revealFields(raw: unknown) {
  const envelope = z.object({ statusCode: z.number().optional(), data: Detail }).safeParse(raw);
  if (!envelope.success || (envelope.data.statusCode !== undefined && envelope.data.statusCode >= 400)) return null;
  const d = envelope.data.data;
  return { number: d.number, cvv: d.cvv2, expiry: d.expiryMonth && d.expiryYear ? `${d.expiryMonth.padStart(2, "0")}/${d.expiryYear.slice(-2)}` : null };
}

/** Through the same fixed-address relay as every other card call: the card maker refuses any other address. Never caches, logs or persists the returned card data. */
export async function fetchVaultCard(cardRef: string): Promise<unknown> {
  if (!/^[a-f0-9]{24}$/i.test(cardRef)) return null;
  try {
    const { sudo } = await import("./providers.server");
    const r = await sudo("GET", `/cards/${encodeURIComponent(cardRef)}?reveal=true`);
    return r.ok ? r.data : null;
  } catch { return null; }
}

/** Called only after the router's partner-scoped card lookup; repeated here to fail closed. */
export async function revealNairaCard(sb: any, partnerId: string, card: any, fetchCard = fetchVaultCard) {
  if (card.partner_id !== partnerId) return { error: "not_found", status: 404 } as const;
  if (!directRevealAllowed(partnerId)) return { error: "direct_reveal_disabled", status: 403 } as const;
  if (!["active", "inactive"].includes(card.status) || !card.sudo_card_id) return { error: "card_not_ready", status: 409 } as const;
  // Record the access before retrieving secrets. No details, tokens or PINs are put in this table.
  try {
    const { error } = await sb.from("rails_card_access_log").insert({ card_id: card.id, partner_id: partnerId });
    if (error) return { error: "access_log_unavailable", status: 503 } as const;
  } catch { return { error: "access_log_unavailable", status: 503 } as const; }
  try {
    const details = revealFields(await fetchCard(card.sudo_card_id));
    return details ? { details, status: 200 } as const : { error: "card_details_unavailable", status: 502 } as const;
  } catch { return { error: "card_details_unavailable", status: 502 } as const; }
}