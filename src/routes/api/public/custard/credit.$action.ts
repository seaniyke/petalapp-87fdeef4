import { createFileRoute } from "@tanstack/react-router";

// Custard AI's signed requests against a linked business's Quarter credit: balance, spend and refund.
export const Route = createFileRoute("/api/public/custard/credit/$action")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { handleCustardCredit } = await import("@/server/rails/custard-credit.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        return handleCustardCredit(request, supabaseAdmin, params.action);
      },
    },
  },
});
