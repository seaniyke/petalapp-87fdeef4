/**
 * GET /api/public/v1/mobile/builds/connection-check — lets a partner connector
 * confirm its developer key works. Requires a valid key; returns no private data.
 */
import { createFileRoute } from "@tanstack/react-router";
import { callerOf, json, preflight, verifyApiCaller } from "@/server/service-api.server";

export const Route = createFileRoute("/api/public/v1/mobile/builds/connection-check")({
  server: {
    handlers: {
      OPTIONS: async () => preflight(),
      GET: async ({ request }) => {
        const denied = await verifyApiCaller(request);
        if (denied) return denied;
        return json({ ok: true, caller: callerOf(request)?.kind ?? "unknown" });
      },
    },
  },
});
