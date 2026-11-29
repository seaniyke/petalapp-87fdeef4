import { createFileRoute } from "@tanstack/react-router";
import { handleRailsWebhook } from "@/server/rails/router.server";

export const Route = createFileRoute("/api/public/rails/webhooks/$provider")({
  server: {
    handlers: { POST: async ({ request, params }) => handleRailsWebhook(request, params.provider) },
  },
});
