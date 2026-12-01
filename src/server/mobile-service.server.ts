/**
 * Mobile build orchestration — Codemagic provider.
 *
 * Tier 2 — wraps the web app as a native shell using Capacitor (hidden
 * from users) and offloads .ipa / .aab builds to Codemagic so Kimble
 * doesn't need to own a Mac fleet.
 *
 * Auth: Codemagic REST API uses a personal/team API token in the
 *   `x-auth-token` header. Read from process.env.CODEMAGIC_API_TOKEN.
 *
 * Pricing model (matches Cloud + AI metering):
 *  - Pass-through per build, deducted from the runtime wallet.
 *  - Estimated ~$0.20 unsigned / ~$0.40 signed avg.
 *  - Free tier: gated entirely. Paid-plan-only, like backend/email/domain.
 *
 * Status mapping: Codemagic build statuses are normalized into our
 * 4-state machine (queued | running | succeeded | failed).
 */

const CODEMAGIC_API = "https://api.codemagic.io";
import { mobileBuildFailure, type MobileBuildFailure, type RunnerBuildDetails } from "./mobile-build-diagnostics";
import { parseSigningEvidence, type AndroidSigningEvidence } from "./mobile-runtime";

export type MobilePlatform = "ios" | "android";

export type MobileBuildKind = "unsigned" | "signed";

export interface MobileBuildRequest {
  projectId: string;
  platform: MobilePlatform;
  kind: MobileBuildKind;
  /** Reverse-DNS bundle id, e.g. com.acme.todoapp */
  bundleId: string;
  /** Codemagic appId — created once per Kimble project, persisted in mobile_apps. */
  codemagicAppId: string;
  /** Workflow id defined in the codemagic.yaml of the petal-mobile-shell template. */
  workflowId: string;
  /** Branch to build from. Defaults to `main`. */
  branch?: string;
  /**
   * Decrypted signing materials when kind=="signed". Plumbed through as
   * Codemagic environment variables so the workflow can write them to disk
   * and feed fastlane / gradle. Empty/undefined for unsigned builds.
   */
  signingEnv?: Record<string, string>;
  /** Signed, expiring link the build machine downloads project files from. */
  sourceUrl?: string;
  /** Extra non-secret runner variables (e.g. PETAL_ICON_URL). */
  extraEnv?: Record<string, string>;
}

export interface MobileBuildResult {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  artifactUrl?: string;
  estimatedCostUsd: number;
  error?: MobileBuildFailure | null;
  signing?: AndroidSigningEvidence | null;
  /** Runner queue timing (ISO strings) so callers can see waiting vs. stuck. */
  queuedAt?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface BuildProvider {
  name: "codemagic";
  /** Kimble-owned: create a Codemagic app pointing at our mirror repo. */
  createApp(args: {
    projectId: string;
    githubFullName: string;
  }): Promise<{ codemagicAppId: string }>;
  startBuild(req: MobileBuildRequest): Promise<MobileBuildResult>;
  getBuild(id: string): Promise<MobileBuildResult>;
}

export const ESTIMATED_BUILD_COST_USD: Record<MobileBuildKind, number> = {
  unsigned: 0.20,
  signed: 0.40,
};

function getToken(): string {
  const token = process.env.CODEMAGIC_API_TOKEN;
  if (!token) {
    throw new Error("CODEMAGIC_API_TOKEN is not configured");
  }
  return token;
}

/** Map Codemagic raw status → our normalized 4-state machine. */
function normalizeStatus(raw: string | undefined): MobileBuildResult["status"] {
  switch (raw) {
    case "queued":
    case "waiting":
    case "scheduled":
    case "pending":
    case "created":
    case "initializing":
    case "preparing":
    case "fetching":
      return "queued";
    case "building":
    case "testing":
    case "publishing":
    case "finishing":
      return "running";
    case "finished":
    case "successful":
      return "succeeded";
    case "failed":
    case "canceled":
    case "cancelled":
    case "skipped":
    case "timeout":
      return "failed";
    default:
      throw new Error("Build runner returned an unrecognized status");
  }
}

async function codemagicFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${CODEMAGIC_API}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-auth-token": getToken(),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    // Provider bodies may echo signing materials or signed source links.
    throw new Error(`Codemagic request failed [${res.status}]`);
  }
  return res;
}

export const codemagicProvider: BuildProvider = {
  name: "codemagic",

  /**
   * Create a Codemagic app pointing at the Kimble-owned GitHub mirror repo.
   * Codemagic uses the repo's `codemagic.yaml` to discover workflows, so as
   * long as the mirror contains that file (we commit it on first push) the
   * `petal-default` / `petal-default-signed` workflows are auto-registered.
   *
   * Idempotent at the call site: callers should check mobile_apps for an
   * existing codemagic_app_id before invoking this.
   */
  async createApp({ projectId, githubFullName }) {
    const res = await codemagicFetch("/apps", {
      method: "POST",
      body: JSON.stringify({
        repositoryUrl: `https://github.com/${githubFullName}`,
      }),
    });
    const data = (await res.json()) as { _id?: string; appId?: string };
    const codemagicAppId = data._id ?? data.appId ?? "";
    if (!codemagicAppId) {
      throw new Error(`Codemagic /apps returned no app id for ${githubFullName}`);
    }
    console.log(
      `[mobile] codemagic app created project=${projectId} app=${codemagicAppId}`,
    );
    return { codemagicAppId };
  },

  async startBuild(req) {
    const callbackBase =
      process.env.PETAL_PUBLIC_BASE_URL || "https://petalapp.lovable.app";
    const baseVars = {
      PETAL_PROJECT_ID: req.projectId,
      PETAL_BUNDLE_ID: req.bundleId,
      PETAL_PLATFORM: req.platform,
      PETAL_BUILD_KIND: req.kind,
      PETAL_CALLBACK_URL: `${callbackBase}/api/public/mobile/callback`,
      PETAL_WEBHOOK_SECRET: process.env.MOBILE_CODEMAGIC_WEBHOOK_SECRET ?? "",
      PETAL_SOURCE_URL: req.sourceUrl ?? "",
    } as Record<string, string>;
    const variables = { ...(req.extraEnv ?? {}), ...baseVars, ...(req.signingEnv ?? {}) };
    const res = await codemagicFetch("/builds", {
      method: "POST",
      body: JSON.stringify({
        appId: req.codemagicAppId,
        workflowId: req.workflowId,
        branch: req.branch ?? "main",
        environment: { variables },
      }),
    });
    const data = (await res.json()) as { buildId?: string; _id?: string };
    const id = data.buildId ?? data._id ?? "";
    return {
      id,
      status: "queued",
      estimatedCostUsd: ESTIMATED_BUILD_COST_USD[req.kind],
    };
  },

  async getBuild(id) {
    const res = await codemagicFetch(`/builds/${id}`);
    const data = (await res.json()) as {
      build?: RunnerBuildDetails;
    };
    const build = data.build ?? {};
    // Prefer .ipa / .aab / .apk over arbitrary artefacts.
    const preferred = build.artefacts?.find((a) =>
      /\.(ipa|aab|apk)$/i.test(a.name ?? ""),
    );
    const status = normalizeStatus(build.status);
    let signing: AndroidSigningEvidence | null = null;
    const evidence = build.artefacts?.find((a) => a.name?.split("/").pop() === "petal-signing.json");
    if (status === "succeeded" && evidence?.url) {
      try {
        const url = new URL(evidence.url);
        // Never send runner credentials to an arbitrary artifact host or redirect.
        if (url.origin === CODEMAGIC_API && url.pathname.startsWith("/artifacts/") && !url.username && !url.password) {
          const response = await codemagicFetch(url.pathname + url.search, { redirect: "manual", signal: AbortSignal.timeout(5000) });
          if (response.status === 200 && Number(response.headers.get("Content-Length") ?? 0) <= 4096) {
            const reader = response.body?.getReader();
            if (reader) {
              let text = "", size = 0;
              const decoder = new TextDecoder();
              while (true) {
                const part = await reader.read();
                if (part.done) break;
                size += part.value.byteLength;
                if (size > 4096) { await reader.cancel(); throw new Error("Oversized signing evidence"); }
                text += decoder.decode(part.value, { stream: true });
              }
              signing = parseSigningEvidence(JSON.parse(text + decoder.decode()));
            }
          }
        }
      } catch { console.warn("[mobile] public signing evidence unavailable", id); }
    }
    return {
      id,
      status,
      artifactUrl: preferred?.url ?? build.artefacts?.[0]?.url,
      estimatedCostUsd: 0,
      error: mobileBuildFailure(build),
      signing,
      queuedAt: build.createdAt ?? null,
      startedAt: build.startedAt ?? null,
      finishedAt: build.finishedAt ?? null,
    };
  },
};

/** Best-effort cancel (used when a queued build cannot be paid for). */
export async function cancelCodemagicBuild(id: string): Promise<boolean> {
  return codemagicFetch(`/builds/${id}/cancel`, { method: "POST" }).then(() => true, (e) => {
    console.warn("[mobile] cancel failed", id, e);
    return false;
  });
}

/** Turn a runner artefact link into a public download link that expires. */
export async function publicArtifactUrl(artifactUrl: string, days = 30): Promise<{ url: string; expiresAt: string } | null> {
  const m = /\/artifacts\/(.+)$/.exec(artifactUrl);
  if (!m) return null;
  const expiresAt = Math.floor(Date.now() / 1000) + days * 86400;
  const res = await codemagicFetch(`/artifacts/${m[1]}/public-url`, {
    method: "POST",
    body: JSON.stringify({ expiresAt }),
  });
  const data = (await res.json()) as { url?: string };
  return data.url ? { url: data.url, expiresAt: new Date(expiresAt * 1000).toISOString() } : null;
}
