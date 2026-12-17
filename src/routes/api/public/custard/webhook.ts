import { createFileRoute } from "@tanstack/react-router";

// Custard AI's signed notices to Quarter: a business's credit running low, and what Quarter's reserve covered.
export const Route = createFileRoute("/api/public/custard/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleCustardNotice } = await import("@/server/rails/custard.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        return handleCustardNotice(request, supabaseAdmin);
      },
    },
  },
});
