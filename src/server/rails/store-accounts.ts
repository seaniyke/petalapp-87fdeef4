/**
 * A business's own Apple and Google store accounts, connected to Quarter: the rules, with no I/O.
 *
 * The stores require every app to belong to the business's own developer account, so the business gives Quarter
 * a key from that account once. Quarter then sends packages and pictures there. A key is checked with the store
 * before it is kept, kept sealed, and never returned to a page.
 */
export type Store = "apple" | "google";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type GoogleKey = { email: string; key: string };
/** The service account key file Google Cloud hands out. Anything else, such as a public app config, is refused. */
export function readGoogleKey(input: unknown): GoogleKey | null {
  if (typeof input !== "string" || input.length > 20_000) return null;
  try {
    const j = JSON.parse(input) as Record<string, unknown>;
    const email = text(j["client_email"], 320), key = typeof j["private_key"] === "string" ? j["private_key"] : "";
    if (j["type"] !== "service_account" || !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(email)) return null;
    if (!/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----\s*$/.test(key)) return null;
    return { email, key };
  } catch { return null; }
}

export type AppleKey = { issuer: string; keyId: string; key: string };
/** An App Store Connect team key: its issuer ID, its key ID and the .p8 file's text. */
export function readAppleKey(input: unknown): AppleKey | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const issuer = text(o["issuer_id"], 64).toLowerCase(), keyId = text(o["key_id"], 32).toUpperCase();
  const key = typeof o["key"] === "string" && o["key"].length <= 5000 ? o["key"].trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(issuer)) return null;
  if (!/^[A-Z0-9]{8,14}$/.test(keyId)) return null;
  if (!/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----$/.test(key)) return null;
  return { issuer, keyId, key };
}

/** How a connected key is named on screen: enough to recognise it, never enough to use it. */
export function keyLabel(store: Store, k: GoogleKey | AppleKey): string {
  if (store === "google") { const [name = "", host = ""] = (k as GoogleKey).email.split("@"); return `${name.slice(0, 4)}…@${host}`.slice(0, 80); }
  const id = (k as AppleKey).keyId;
  return `Key ••••${id.slice(-4)}`;
}

/** What Google is told when asking for a short-lived pass to the publishing API. */
export function googleClaims(email: string, now = Math.floor(Date.now() / 1000)) {
  return { iss: email, scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 600 };
}
/** What Apple is told: a pass that lives a few minutes. */
export function appleClaims(issuer: string, now = Math.floor(Date.now() / 1000)) {
  return { iss: issuer, iat: now, exp: now + 600, aud: "appstoreconnect-v1" };
}

export type AccountRow = { store: string; sealed: string | null; label: string; app_found: boolean; checked_at: string };
/** One connection as the owner sees it. Null when nothing is connected. */
export function accountView(row: AccountRow | null | undefined) {
  if (!row || !row.sealed) return null;
  return { label: row.label, app_found: row.app_found, checked_at: row.checked_at };
}

export type Refusal = { ok: false; code: string; message: string };
const no = (code: string, message: string): Refusal => ({ ok: false, code, message });

/** Why Google did not take something, in the owner's words. Google's own text is read only for its meaning. */
export function playRefusal(status: number, body: string): Refusal {
  const said = body.toLowerCase();
  if (status === 404 || said.includes("package not found")) return no("no_app", "Google has no app with your store ID in your account yet. In Play Console choose Create app, and if Google still refuses, upload your first package there by hand once. Every later one goes from here.");
  if (status === 401) return no("key_refused", "Google no longer accepts your key. Connect a new one in step 1.");
  if (status === 403) return no("no_access", "Your key cannot reach this app. In Play Console, under Users and permissions, invite the key's email address and give it release access to your app.");
  if (said.includes("version code") && (said.includes("already") || said.includes("used"))) return no("already_there", "Google already has this package. Make a new one in step 3 and send that.");
  if (said.includes("upload key") || said.includes("signed with the wrong key") || said.includes("certificate")) return no("wrong_key", "Google says this package is signed with a different key from the one your app started with. Ask Quarter for help before sending again.");
  if (status === 429 || status >= 500) return no("later", "Google could not be reached just now. Nothing was published. Try again in a moment.");
  return no("refused", "Google did not accept this. Nothing was published. Open your Play Console to see what it is waiting for.");
}

/** Why Apple did not take something, in the owner's words. */
export function appleRefusal(status: number): Refusal {
  if (status === 401) return no("key_refused", "Apple did not accept this key. Check the issuer ID and key ID, and that the key has not been revoked.");
  if (status === 403) return no("no_access", "Apple accepted the key but it may not manage apps. Make a key with the App Manager or Admin role.");
  if (status === 429 || status >= 500) return no("later", "Apple could not be reached just now. Nothing was changed. Try again in a moment.");
  return no("refused", "Apple did not accept this. Nothing was changed.");
}

/** What the store page says, taken only from what the owner wrote. Null when there is nothing to send. */
export function playListing(d: { app_name: string | null; description: string | null }): { title: string; fullDescription?: string } | null {
  const title = text(d.app_name, 30), full = text(d.description, 4000);
  if (!title) return null;
  return { title, ...(full ? { fullDescription: full } : {}) };
}

/** A store picture as the page sends it: a JPEG, as text. Play takes at most eight, and needs two. */
export const PICTURE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
export const PICTURE_MAX = 2_400_000;
export function readPictures(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length < 2 || input.length > 8) return null;
  const out: string[] = [];
  for (const p of input) { if (typeof p !== "string" || p.length > PICTURE_MAX || !PICTURE.test(p)) return null; out.push(p.slice(p.indexOf(",") + 1)); }
  return out;
}

/** Why an iPhone package cannot be started. Null when it can. */
export function iphoneRefusal(a: { paid: boolean; url: string | null; bundleId: string | null; appName: string | null; connected: boolean; appFound: boolean }): Refusal | null {
  if (!a.url || !a.url.startsWith("https://")) return no("no_address", "Give your bank a short name first, under Connect. Your app opens that address.");
  if (!a.appName || !a.bundleId) return no("no_details", "Save your app name and store ID in step 2 first.");
  if (!a.connected) return no("not_connected", "Connect your Apple account in step 1 first. Apple only takes an app from your own account.");
  if (!a.paid) return no("not_paid", "The App Store package comes with going live. Pay for your launch in the studio, then come back here.");
  if (!a.appFound) return no("no_app", "Apple has no app with your store ID yet. In App Store Connect choose New App and pick your store ID from the list, then check again in step 1.");
  return null;
}
