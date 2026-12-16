import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

const Token = z.object({ token: z.string().min(1).max(80) });

/** What the hosted page shows for a session link. The link's secret is the only credential. */
export const getHostedSession = createServerFn({ method: "POST" })
  .inputValidator((d) => Token.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { hostedPage } = await import("@/server/rails/hosted.server");
    const { forwardToPartner } = await import("@/server/rails/router.server");
    return hostedPage(data.token, supabaseAdmin, forwardToPartner);
  });

/** Starts the customer's next level check from the wallet page and returns the address to send them to. */
export const startHostedUpgrade = createServerFn({ method: "POST" })
  .inputValidator((d) => Token.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startHostedUpgrade: start } = await import("@/server/rails/hosted.server");
    const { forwardToPartner } = await import("@/server/rails/router.server");
    const { trustedAppOrigin } = await import("@/server/public-origin");
    const origin = process.env["QUARTER_EMBED_ORIGIN"] || trustedAppOrigin(getRequest().url);
    return start(data.token, `${origin.replace(/\/+$/, "")}/embed/${data.token}`, supabaseAdmin, forwardToPartner);
  });
