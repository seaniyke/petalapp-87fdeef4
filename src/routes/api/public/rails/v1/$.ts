import { createFileRoute } from "@tanstack/react-router";
import { preflight } from "@/server/service-api.server";
import { handleRails } from "@/server/rails/router.server";

const run = async ({ request, params }: { request: Request; params: { _splat?: string } }) => handleRails(request, params._splat ?? "");

export const Route = createFileRoute("/api/public/rails/v1/$")({
  server: {
    handlers: { OPTIONS: async () => preflight(), GET: run, POST: run, PATCH: run, PUT: run },
  },
});
