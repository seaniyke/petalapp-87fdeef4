/**
 * What to do when a page cannot be drawn. The usual cause is harmless: the site was
 * updated while the page was open, so the piece it asks for no longer exists. That is
 * fixed by loading the page again, quietly, and must never be shown as a failure.
 */

/** How long after one quiet reload a second one is held back, so a reload that did not help cannot loop. */
export const RELOAD_GAP_MS = 20_000;

const KEY = "petal:reloaded-for-new-version";

/** True when the error means "the piece of the site this page asked for is gone or unreachable". */
export function isNewVersionError(error: unknown): boolean {
  const e = error as { name?: unknown; message?: unknown } | null | undefined;
  const text = `${typeof e?.name === "string" ? e.name : ""} ${typeof e?.message === "string" ? e.message : ""}`.toLowerCase();
  return (
    text.includes("dynamically imported module") ||
    text.includes("importing a module script failed") ||
    text.includes("loading chunk") ||
    text.includes("loading css chunk") ||
    text.includes("unable to preload css") ||
    text.includes("chunkloaderror")
  );
}

/** A quiet reload is allowed when none happened yet, or the last one is older than the gap. */
export function mayReload(last: number | null, now: number): boolean {
  if (last === null || !Number.isFinite(last)) return true;
  return now - last > RELOAD_GAP_MS || now < last;
}

/** Loads the page again for a new version. False when one just happened, so the caller shows a calm screen instead. */
export function reloadForNewVersion(): boolean {
  if (typeof window === "undefined") return false;
  const now = Date.now();
  try {
    const saved = window.sessionStorage.getItem(KEY);
    if (!mayReload(saved === null ? null : Number(saved), now)) return false;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    // Storage blocked: without a record a reload could repeat forever, so ask the person instead.
    return false;
  }
  window.location.reload();
  return true;
}
