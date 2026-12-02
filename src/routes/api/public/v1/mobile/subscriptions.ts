import { createFileRoute } from '@tanstack/react-router';
import { preflight } from '@/server/service-api.server';
import { subscriptionPlan } from '@/server/mobile-subscription-api.server';

export const Route = createFileRoute('/api/public/v1/mobile/subscriptions')({
  server: { handlers: { OPTIONS: async () => preflight(), POST: async ({ request }) => subscriptionPlan(request) } },
});