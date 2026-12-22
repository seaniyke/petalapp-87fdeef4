/**
 * Custard Go — instant phone preview, pure rules.
 *
 * Custard Go is one signed companion app (Capacitor shell with the store-safe
 * phone add-ons pre-installed). It scans a QR and loads a project's preview
 * address, so the project runs with real Face ID, haptics, share and push
 * without compiling a binary per project. The same QR works without the app:
 * a phone camera opens the address in the browser, where `petal_app=1` shows
 * the app screens instead of the website.
 */
import { EMBED_ROOT, previewHost } from "./embed-preview";

export const CUSTARD_GO_SCHEME = "custardgo";
export const APP_PARAM = "petal_app";

/** The preview address phones open: app screens, never the landing page. */
export function phonePreviewUrl(projectId: string): string {
  return `https://${previewHost(projectId)}/?${APP_PARAM}=1`;
}

/** Deep link that opens the address straight inside Custard Go. */
export function custardGoLink(projectId: string): string {
  return `${CUSTARD_GO_SCHEME}://open?url=${encodeURIComponent(phonePreviewUrl(projectId))}`;
}

/** Custard Go loads only Custard preview addresses (never arbitrary sites). */
export function isAllowedPreviewUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.endsWith(`.${EMBED_ROOT}`) && u.hostname.startsWith("preview--");
  } catch {
    return false;
  }
}

/** Quarter's own addresses. A business's bank on one of them is the only other thing Custard Go opens. */
const QUARTER_HOSTS = new Set(["usequarter.com", "www.usequarter.com"]);
const BANK_PATH = /^\/bank\/[a-z0-9-]{2,60}\/?$/;

/** A business's bank on Quarter's own address, by its short name. Null without a usable short name. */
export function quarterBankGoUrl(slug: unknown): string | null {
  return typeof slug === "string" && /^[a-z0-9-]{2,60}$/.test(slug) ? `https://usequarter.com/bank/${slug}` : null;
}

export function isQuarterBankUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && QUARTER_HOSTS.has(u.hostname) && BANK_PATH.test(u.pathname);
  } catch {
    return false;
  }
}

/** Everything Custard Go may load: a Custard preview address or a bank on Quarter's own address. Keep `mobile/custard-go/public/index.html` in step. */
export const isAllowedGoUrl = (raw: string): boolean => isAllowedPreviewUrl(raw) || isQuarterBankUrl(raw);

/** Deep link that opens an address straight inside Custard Go. */
export const goLink = (url: string): string => `${CUSTARD_GO_SCHEME}://open?url=${encodeURIComponent(url)}`;

/** Apple's public invitation link for the test app. Anything else is treated as not set. */
export function testflightLink(raw: unknown): string | null {
  return typeof raw === "string" && /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]{6,12}$/.test(raw.trim()) ? raw.trim() : null;
}

export function qrImageUrl(data: string, size = 320): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=8&data=${encodeURIComponent(data)}`;
}
