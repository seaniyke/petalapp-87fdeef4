/**
 * Post-deploy verification — AI Generation Bible §8.
 *
 * "Deployment is verified after the fact: the deployed URL must return 200 and
 *  render non-empty. Failed deploys never overwrite the last known-good
 *  preview."
 *
 * Until this existed, Kimble marked a build "ready" purely because the external
 * builder said so. When the builder's own report was optimistic — a 502 from
 * the static host, an empty `<div id="root">` from a crashed bundle — the user
 * got a white screen labelled "Live".
 *
 * This is an independent, server-side second opinion: fetch the URL Kimble is
 * about to point users at, and check it actually serves an app.
 */

export interface DeployProbeResult {
  ok: boolean;
  status: number | null;
  bytes: number;
  /** Machine-readable failure cause; null when ok. */
  reason: "unreachable" | "http_error" | "empty_body" | "no_mount" | null;
  /** User-legible one-liner. Empty when ok. */
  message: string;
}

const TIMEOUT_MS = 30_000;

/** Below this a "page" is a host error page or an empty shell, not an app. */
const MIN_BODY_BYTES = 200;

/**
 * Hosting-edge statuses that mean "the deployment is still propagating", not
 * "the app is broken". A single 522 here used to throw away a perfectly good
 * build and keep the stale preview live.
 */
// 404 too: a fresh upload's own address answers "not found" at some edge locations for a few seconds after the
// build server has already seen it answer, and a page that is really missing still fails after the retries.
const TRANSIENT_STATUSES = new Set([404, 408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);
/** Whether an answer means "still arriving" rather than "broken". */
export const isPropagating = (status: number | null | undefined): boolean => TRANSIENT_STATUSES.has(status ?? 0);
const ATTEMPTS = 4;
const RETRY_DELAY_MS = 4_000;

/** Probe the deployed URL, tolerating edge propagation noise. */
export async function probeDeployedUrl(url: string): Promise<DeployProbeResult> {
  let last: DeployProbeResult = await probeOnce(url);
  for (let attempt = 2; attempt <= ATTEMPTS && !last.ok; attempt++) {
    const retryable =
      last.reason === "unreachable" ||
      (last.reason === "http_error" && isPropagating(last.status));
    if (!retryable) return last;
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * (attempt - 1)));
    last = await probeOnce(url);
  }
  return last;
}

async function probeOnce(url: string): Promise<DeployProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": "PetalDeployVerifier/1.0" },
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        bytes: 0,
        reason: "http_error",
        message: `The deployed app answered with HTTP ${res.status}.`,
      };
    }

    const body = await res.text();
    const bytes = body.length;

    if (bytes < MIN_BODY_BYTES) {
      return {
        ok: false,
        status: res.status,
        bytes,
        reason: "empty_body",
        message: "The deployed app returned an empty page.",
      };
    }

    // An SPA shell is legitimately small, but it must at least carry a mount
    // point and a script tag — otherwise nothing can ever render.
    const hasMount = /<div[^>]+id=["'](root|app)["']/i.test(body);
    const hasScript = /<script[^>]+src=/i.test(body);
    if (!hasMount && !hasScript) {
      return {
        ok: false,
        status: res.status,
        bytes,
        reason: "no_mount",
        message: "The deployed page has no app mount point, so it would render blank.",
      };
    }

    return { ok: true, status: res.status, bytes, reason: null, message: "" };
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    return {
      ok: false,
      status: null,
      bytes: 0,
      reason: "unreachable",
      message: aborted
        ? "The deployed app didn't respond in time."
        : "Kimble couldn't reach the deployed app.",
    };
  } finally {
    clearTimeout(timer);
  }
}
