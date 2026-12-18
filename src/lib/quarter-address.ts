/**
 * The part of an address some domain providers want as a record's name, because they add the domain themselves:
 * "banking" for banking.getmonex.app. Nothing when the address has no such part.
 */
export function recordName(host: string | null | undefined): string | null {
  const parts = (host ?? "").toLowerCase().split(".").filter(Boolean);
  return parts.length >= 3 ? parts.slice(0, -2).join(".") : null;
}
