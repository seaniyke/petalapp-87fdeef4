/**
 * POST /api/public/v1/mobile/builds — turn a website into a native app.
 * The caller sends app details only; Petal runs the build on its own runner
 * account. Returns a build handle to poll with GET …/mobile/builds/:handle.
 */
import { createFileRoute } from "@tanstack/react-router";
import { MOBILE_WRAPPER_API_ENABLED } from "@/lib/site-flags";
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
        if (!secret || !process.env.CODEMAGIC_API_TOKEN || !process.env.CODEMAGIC_APP_ID) {
          console.error("[mobile-wrapper] runner not configured");
          return json({ error: "builder_unavailable" }, 503);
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
            associatedDomains: input.associatedDomains,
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
            codemagicAppId: process.env.CODEMAGIC_APP_ID,
            workflowId: workflowFor(input),
            branch: process.env.CODEMAGIC_BRANCH || "main",
            sourceUrl,
            signingEnv: signingEnvFor(input),
            extraEnv: input.iconUrl ? { PETAL_ICON_URL: input.iconUrl } : undefined,
          });
          runnerId = started.id;
        } catch (err) {
          console.error("[mobile-wrapper] start failed", err);
          return json({ error: "builder_unavailable" }, 502);
        }
        if (!runnerId) return json({ error: "builder_unavailable" }, 502);

        const { serviceUserId } = await import("@/server/service-api.server");
        const { chargeRuntime } = await import("@/server/runtime-wallet.server");
        const caller = callerOf(request);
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

        const callerTag = caller?.kind === "developer" ? `key:${caller.keyId}` : "service";
        const buildId = await signBuildHandle(runnerId, callerTag, secret);
        return json({ buildId, status: "queued", platform: input.platform, delivery: input.delivery, watermark: input.watermark, features: input.features }, 202);
      },
    },
  },
});
