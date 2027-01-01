/**
 * A business's phone app package: the rules, with no I/O.
 *
 * The app is the business's own bank inside a phone shell, so the web product and the phone app are one product
 * and one set of customer accounts. Two packages exist: a test app to install on a phone, and the signed Play
 * package. Only what the builder really returned is ever shown as ready.
 */
export type PackageKind = "test" | "store";

/** Store IDs are permanent once a store has seen them, so the shape is checked before anything is made. */
export const BUNDLE_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/** Packages a business may start in a day. Runaway guards: one package serves every later web change. */
export const PACKAGE_CAPS: Record<PackageKind, number> = { test: 2, store: 3 };

const word = (v: unknown): string => {
  const w = typeof v === "string" ? v.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40) : "";
  return w && /^[0-9]/.test(w) ? `app${w}` : w;
};

/** A store ID to start from, taken from the bank's short name, else the business name. */
export function suggestBundleId(slug: unknown, name: unknown): string | null {
  const w = word(slug) || word(name);
  return w ? `com.${w}.app` : null;
}

export type PackageRefusal = { ok: false; code: string; message: string };
const no = (code: string, message: string): PackageRefusal => ({ ok: false, code, message });

/** Why a package cannot be started, in the owner's words. Null when it can. */
export function packageRefusal(a: { kind: PackageKind; paid: boolean; url: string | null; bundleId: string | null; appName: string | null }): PackageRefusal | null {
  if (!a.url || !a.url.startsWith("https://")) return no("no_address", "Add your short name under Set up, Connect first. Your app opens that link.");
  if (!a.appName) return no("no_details", "Save your app name in step 2 first.");
  if (!a.bundleId || a.bundleId.length > 100 || !BUNDLE_ID.test(a.bundleId)) return no("no_store_id", "Save your app's store ID in step 2 first, for example com.yourbusiness.app.");
  if (a.kind === "store" && !a.paid) return no("not_paid", "The store package comes with going live. Pay for your launch in the studio, then come back here.");
  return null;
}

/**
 * The address a business's phone app opens. A product built with its customers' own app opens that app, but only
 * on the business's own live domain name: a package keeps its address for good, and the address a built product
 * is kept at changes with every change to it. Anything else opens the standard app at the business's own bank
 * address, as before. The bank's host is always allowed inside the app, because sign-in and approvals happen there.
 */
export function phoneAddress(a: { bank: string | null; webHost: unknown; webHostStatus: unknown; product: { app?: unknown; state?: unknown; live_project_id?: unknown } | null | undefined }): { url: string | null; allowedHosts: string[] } {
  const own = typeof a.webHost === "string" && /^[a-z0-9.-]{4,253}$/.test(a.webHost) && a.webHostStatus === "active" ? a.webHost : null;
  // `live_project_id` is set while an older version is the one online; the app is opened only once the built one is.
  const built = a.product?.app === true && a.product.state === "ready" && !a.product.live_project_id;
  if (!a.bank?.startsWith("https://") || !own || !built) return { url: a.bank, allowedHosts: [] };
  let sealed: string;
  try { sealed = new URL(a.bank).hostname; } catch { return { url: a.bank, allowedHosts: [] }; }
  return { url: `https://${own}/app`, allowedHosts: [sealed] };
}

/** What the builder is asked for. An unpaid test app carries the preview mark; a paid one never does. */
export function packageRequest(a: { kind: PackageKind; paid: boolean; appName: string; url: string; bundleId: string; color: unknown; logo: unknown; allowedHosts?: string[] }) {
  const color = typeof a.color === "string" && /^#[0-9a-fA-F]{6}$/.test(a.color) ? a.color : "#FFFFFF";
  const logo = typeof a.logo === "string" && a.logo.startsWith("https://") && a.logo.length <= 1000 ? a.logo : null;
  return {
    appName: a.appName.slice(0, 30),
    url: a.url,
    bundleId: a.bundleId,
    platform: "android" as const,
    delivery: a.kind === "store" ? ("signed" as const) : ("preview" as const),
    watermark: a.kind === "test" && !a.paid,
    features: ["biometrics", "haptics", "camera", "sharing"] as const,
    backgroundColor: color,
    ...(logo ? { iconUrl: logo } : {}),
    ...(a.allowedHosts?.length ? { allowedHosts: a.allowedHosts } : {}),
  };
}

/** The Play version a store package carries. Google refuses an upload that is not above every earlier one. */
export function versionEnv(version: unknown): { PETAL_VERSION_CODE: string } | null {
  return typeof version === "number" && Number.isInteger(version) && version > 0 && version < 2_000_000_000 ? { PETAL_VERSION_CODE: String(version) } : null;
}

export type PackageRow = { id: string; kind: string; platform?: string | null; status: string; marked: boolean; failure: string | null; download_url: string | null; download_expires_at: string | null; created_at: string };

/** One package as the owner sees it. A download is offered only while its link is still good. */
export function packageView(row: PackageRow | null | undefined, now = Date.now()) {
  if (!row) return null;
  const state = row.status === "succeeded" ? ("ready" as const) : row.status === "failed" ? ("failed" as const) : ("making" as const);
  const until = row.download_expires_at ? Date.parse(row.download_expires_at) : Number.NaN;
  const download = state === "ready" && row.download_url && Number.isFinite(until) && until > now ? row.download_url : null;
  return {
    id: row.id,
    state,
    waiting: row.status === "reserved" || row.status === "queued",
    marked: row.marked,
    started_at: row.created_at,
    download_url: download,
    // The reason is for Quarter's own logs. The owner is told only what they can do.
    message: state === "failed" ? (row.failure === "timed_out" ? "This took too long and was stopped. Start it again." : "This package could not be made. Start it again.") : null,
  };
}

/** Whether a saved download link must be asked for again (missing, or within a day of ending). */
export function linkStale(row: Pick<PackageRow, "download_url" | "download_expires_at">, now = Date.now()): boolean {
  const until = row.download_expires_at ? Date.parse(row.download_expires_at) : Number.NaN;
  return !row.download_url || !Number.isFinite(until) || until - now < 86_400_000;
}
