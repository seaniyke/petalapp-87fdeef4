/**
 * Which store screenshots a business gets. Always five or six, never fewer and never more: its balance and everyday
 * payments first, then one for each added part it really offers (cards, crypto, dollars), then signing in, recent
 * payments and security until there are six, or five for a bank with no added parts.
 */
export type PictureId = "balance" | "payments" | "cards" | "crypto" | "dollars" | "welcome" | "activity" | "security";
export const MAX_PICTURES = 6;

export function storePictures(parts: { cards: boolean; crypto: boolean; dollars: boolean }): PictureId[] {
  const own: PictureId[] = ["balance", "payments"];
  if (parts.cards) own.push("cards");
  if (parts.crypto) own.push("crypto");
  if (parts.dollars) own.push("dollars");
  for (const extra of ["welcome", "activity", "security"] as const) if (own.length < MAX_PICTURES) own.push(extra);
  return own;
}
