/** The provider's hosted check, embedded without trusting messages from any other frame. */
export const DIDIT_ORIGIN = "https://verify.didit.me";

/** Only Didit's own https page may be embedded; the provider URL is never accepted as an arbitrary frame target. */
export function diditEmbedUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== "verify.didit.me" || url.username || url.password) return null;
    url.searchParams.set("sdk_presentation", "embedded");
    return url.toString();
  } catch {
    return null;
  }
}

export type DiditMessage = { type: string; data: Record<string, unknown> };

/** The provider's envelope is { type, data }; payload fields are inside `data`, not beside `type`. */
export function diditMessage(value: unknown): DiditMessage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const type = (value as { type?: unknown }).type;
  if (typeof type !== "string" || !type.startsWith("didit:")) return null;
  const data = (value as { data?: unknown }).data;
  return { type, data: data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {} };
}

/** A layout message may carry its fields directly or one envelope deeper, depending on the SDK version. */
export function diditLayoutHeight(message: DiditMessage): number | null {
  const nested = message.data["data"];
  const nestedData = nested && typeof nested === "object" && !Array.isArray(nested) ? nested as Record<string, unknown> : null;
  const value = message.data["contentHeight"] ?? nestedData?.["contentHeight"];
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return Math.max(420, Math.min(1200, Math.round(value)));
}
