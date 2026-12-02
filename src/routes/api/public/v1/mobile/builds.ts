/**
 * POST /api/public/v1/mobile/builds — turn a website into a native app.
 * The caller sends app details only; Petal runs the build on its own runner
 * account. Returns a build handle to poll with GET …/mobile/builds/:handle.
 */
import { createFileRoute } from "@tanstack/react-router";
import { MOBILE_WRAPPER_API_ENABLED } from "@/lib/site-flags";
import { runnerUnavailable } from "@/server/mobile-build-diagnostics";
import { callerOf, json, preflight, verifyApiCaller } from "@/server/service-api.server";
import {
  WrapperBuildSchema,
  signBuildHandle,
  signWrapperSourceLink,
  signingEnvFor,
  workflowFor,
} from "@/server/mobile-wrapper.server";

export const Route = createFileRoute("/api/public/v1/mobile/builds")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      POST: async ({ request }) => {
        if (!MOBILE_WRAPPER_API_ENABLED) return json({ error: "not_available" }, 404);
        const denied = await verifyApiCaller(request);
        if (denied) return denied;
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return json({ error: "invalid_json" }, 400);
        }
        const parsed = WrapperBuildSchema.safeParse(body);
        if (!parsed.success) {
          return json({ error: "invalid_request", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, 400);
        }
        const input = parsed.data;
        const secret = process.env.MOBILE_CODEMAGIC_WEBHOOK_SECRET;
        const codemagicAppId = process.env.MOBILE_WRAPPER_CODEMAGIC_APP_ID || process.env.CODEMAGIC_APP_ID;
        if (!secret || !process.env.CODEMAGIC_API_TOKEN || !codemagicAppId) {
          console.error("[mobile-wrapper] runner not configured");
          return json({ error: "builder_unavailable", details: runnerUnavailable }, 503);
        }
        const base = process.env.PETAL_PUBLIC_BASE_URL || new URL(request.url).origin;
        const sourceUrl = await signWrapperSourceLink({
          baseUrl: base,
          secret,
          config: {
            appName: input.appName,
            url: input.url,
            bundleId: input.bundleId,
            backgroundColor: input.backgroundColor,
            features: input.features,
            allowedHosts: input.allowedHosts,
            watermark: input.watermark,
            delivery: input.delivery,
            associatedDomains: input.associatedDomains,
            statusBarTheme: input.statusBarTheme,
            ...(input.push ? { push: input.push } : {}),
            ...(input.purchases ? { purchases: input.purchases } : {}),
            ...(input.urlScheme ? { urlScheme: input.urlScheme } : {}),
          },
        });

        const { codemagicProvider, cancelCodemagicBuild, ESTIMATED_BUILD_COST_USD } = await import(
          "@/server/mobile-service.server"
        );
        const kind = input.delivery === "preview" ? "unsigned" : "signed";
        let runnerId: string;
        try {
          const started = await codemagicProvider.startBuild({
            projectId: input.bundleId,
            platform: input.platform,
            kind,
            bundleId: input.bundleId,
            codemagicAppId,
            workflowId: workflowFor(input),
            branch: process.env.CODEMAGIC_BRANCH || "main",
            sourceUrl,
            signingEnv: signingEnvFor(input),
            extraEnv: input.iconUrl ? { PETAL_ICON_URL: input.iconUrl } : undefined,
          });
          runnerId = started.id;
        } catch (err) {
          console.error("[mobile-wrapper] start failed", err);
          return json({ error: "builder_unavailable", details: runnerUnavailable }, 502);
        }
        if (!runnerId) return json({ error: "builder_unavailable", details: runnerUnavailable }, 502);

        const caller = callerOf(request);
        const callerTag = caller?.kind === "developer" ? `key:${caller.keyId}` : "service";
        const buildId = await signBuildHandle(runnerId, callerTag, secret);
        // Catch pre-start repository/config failures before charging or claiming queued.
        try {
          const initial = await codemagicProvider.getBuild(runnerId);
          if (initial.status === "failed") {
            return json({ error: initial.error?.code ?? "build_failed", details: initial.error, buildId, status: "failed" }, 502);
          }
        } catch {
          // A status lookup outage is not evidence that the accepted build failed.
          console.warn("[mobile-wrapper] initial status unavailable");
        }

        const { serviceUserId } = await import("@/server/service-api.server");
        const { chargeRuntime } = await import("@/server/runtime-wallet.server");
        const charge = await chargeRuntime({
          userId: await serviceUserId(),
          meter: "mobile_build",
          cents: Math.ceil(ESTIMATED_BUILD_COST_USD[kind] * 100),
          metadata: {
            source: "mobile_wrapper_api",
            platform: input.platform,
            delivery: input.delivery,
            codemagic_build_id: runnerId,
            developer_key_id: caller?.kind === "developer" ? caller.keyId : null,
          },
        });
        if (!charge.ok) {
          await cancelCodemagicBuild(runnerId);
          return json({ error: charge.reason === "internal_error" ? "billing_unavailable" : "insufficient_credits" }, 402);
        }

        return json({ buildId, status: "queued", platform: input.platform, delivery: input.delivery, watermark: input.watermark, features: input.features, statusBarTheme: input.statusBarTheme, nativeBridgeVersion: "1.3.0", ...(input.purchases ? { purchaseEnvironment: input.purchases.mode ?? 'store' } : {}), configurationWarnings: [
          ...(input.features.includes("push") && input.platform === "android" && !input.push?.android ? [{ code: "push_not_configured", message: "Supply push.android.googleServicesJson to enable Android notification delivery" }] : []),
          ...(input.purchases?.mode === 'test_store' ? [{ code: 'test_store_purchases', message: 'Purchases use RevenueCat Test Store, charge no money and must not grant production access' }] : []),
        ] }, 202);
      },
    },
  },
});
