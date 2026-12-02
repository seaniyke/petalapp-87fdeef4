import { createFileRoute } from '@tanstack/react-router';
import { preflight } from '@/server/service-api.server';
import { subscriptionStatus, subscriptionApply } from '@/server/mobile-subscription-api.server';

export const Route = createFileRoute('/api/public/v1/mobile/subscriptions/$jobId')({
  server: { handlers: {
    OPTIONS: async () => preflight(),
    GET: async ({ request, params }) => subscriptionStatus(request, params.jobId),
    POST: async ({ request, params }) => subscriptionApply(request, params.jobId),
  } },
});