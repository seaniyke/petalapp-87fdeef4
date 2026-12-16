import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** What the hosted session page shows. The link's secret is the only credential, so nothing private is returned. */
export const getHostedSession = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ token: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { hostedSession } = await import("@/server/rails/verification.server");
    const { forwardToPartner } = await import("@/server/rails/router.server");
    return hostedSession(data.token, supabaseAdmin, forwardToPartner);
  });
