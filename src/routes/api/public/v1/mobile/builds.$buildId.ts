/**
 * GET /api/public/v1/mobile/builds/:buildId — status of a website → app build.
 * When finished, returns a public download link (Android APK/AAB) valid 30 days.
 * iPhone builds go to TestFlight, so they finish without a download link.
 */
import { createFileRoute } from "@tanstack/react-router";
import { MOBILE_WRAPPER_API_ENABLED } from "@/lib/site-flags";
import { runnerUnavailable } from "@/server/mobile-build-diagnostics";
import { callerOf, json, preflight, verifyApiCaller } from "@/server/service-api.server";
import { verifyBuildHandle } from "@/server/mobile-wrapper.server";

export const Route = createFileRoute("/api/public/v1/mobile/builds/$buildId")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request, params }) => {
        if (!MOBILE_WRAPPER_API_ENABLED) return json({ error: "not_available" }, 404);
        const denied = await verifyApiCaller(request);
        if (denied) return denied;
        const secret = process.env.MOBILE_CODEMAGIC_WEBHOOK_SECRET;
        if (!secret) return json({ error: "builder_unavailable", details: runnerUnavailable }, 503);
        const caller = callerOf(request);
        const callerTag = caller?.kind === "developer" ? `key:${caller.keyId}` : "service";
        const runnerId = await verifyBuildHandle(params.buildId, callerTag, secret);
        if (!runnerId) return json({ error: "build_not_found" }, 404);

        const { codemagicProvider, publicArtifactUrl } = await import("@/server/mobile-service.server");
        let build;
        try {
          build = await codemagicProvider.getBuild(runnerId);
        } catch {
          // One retry absorbs a transient runner/network blip before reporting.
          await new Promise((r) => setTimeout(r, 500));
          try {
            build = await codemagicProvider.getBuild(runnerId);
          } catch (err) {
            console.error("[mobile-wrapper] status failed", err);
            // The build itself is untouched; this is a status-read outage, so 503 + Retry-After.
            const res = json({ error: "builder_unavailable", buildId: params.buildId, status: "unknown", details: runnerUnavailable }, 503);
            res.headers.set("Retry-After", "30");
            return res;
          }
        }
        let download: { url: string; expiresAt: string } | null = null;
        if (build.status === "succeeded" && build.artifactUrl && /\.(apk|aab)$/i.test(build.artifactUrl)) {
          download = await publicArtifactUrl(build.artifactUrl).catch((e) => {
            console.error("[mobile-wrapper] public link failed", e);
            return null;
          });
        }
        return json({
          buildId: params.buildId,
          status: build.status,
          error: build.error ?? null,
          signing: build.signing ?? null,
          queuedAt: build.queuedAt ?? null,
          startedAt: build.startedAt ?? null,
          finishedAt: build.finishedAt ?? null,
          downloadUrl: download?.url ?? null,
          downloadExpiresAt: download?.expiresAt ?? null,
        });
      },
      /** Cancel a queued or running build. Idempotent for already-finished builds. */
      DELETE: async ({ request, params }) => {
        if (!MOBILE_WRAPPER_API_ENABLED) return json({ error: "not_available" }, 404);
        const denied = await verifyApiCaller(request);
        if (denied) return denied;
        const secret = process.env.MOBILE_CODEMAGIC_WEBHOOK_SECRET;
        if (!secret) return json({ error: "builder_unavailable", details: runnerUnavailable }, 503);
        const caller = callerOf(request);
        const callerTag = caller?.kind === "developer" ? `key:${caller.keyId}` : "service";
        const runnerId = await verifyBuildHandle(params.buildId, callerTag, secret);
        if (!runnerId) return json({ error: "build_not_found" }, 404);
        const { codemagicProvider, cancelCodemagicBuild } = await import("@/server/mobile-service.server");
        const current = await codemagicProvider.getBuild(runnerId).catch(() => null);
        if (current && (current.status === "succeeded" || current.status === "failed")) {
          return json({ buildId: params.buildId, status: current.status, canceled: false });
        }
        const ok = await cancelCodemagicBuild(runnerId);
        if (!ok) return json({ error: "builder_unavailable", details: runnerUnavailable }, 503);
        return json({ buildId: params.buildId, status: "failed", canceled: true });
      },
    },
  },
});
