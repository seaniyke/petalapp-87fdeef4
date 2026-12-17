import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { AskInput } from "@/server/rails/quarter-ask";

/** The "Ask Quarter" box on the front page. Open to everyone, so it is counted per visitor and per day on the server. */
export const askQuarterQuestion = createServerFn({ method: "POST" })
  .inputValidator((d) => AskInput.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { askQuarter } = await import("@/server/rails/quarter-ask.server");
    const ip = getRequestHeader("cf-connecting-ip") ?? getRequestIP({ xForwardedFor: true }) ?? null;
    return askQuarter(supabaseAdmin as any, ip, data);
  });
