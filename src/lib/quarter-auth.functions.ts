import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { askedBy, authOrigin, ResetInput, SignUpInput } from "@/server/rails/quarter-auth";

const visitor = () => getRequestHeader("cf-connecting-ip") ?? getRequestIP({ xForwardedFor: true }) ?? null;

/** Open to everyone, so each is capped per address, per visitor and per hour on the server, and the link's address is never the caller's choice. */
export const quarterRequestReset = createServerFn({ method: "POST" })
  .inputValidator((d) => ResetInput.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { requestReset } = await import("@/server/rails/quarter-auth.server");
    await requestReset(supabaseAdmin as any, data.email, authOrigin(getRequest().url, process.env), await askedBy(visitor()));
    return { ok: true as const };
  });

export const quarterSignUp = createServerFn({ method: "POST" })
  .inputValidator((d) => SignUpInput.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { signUp } = await import("@/server/rails/quarter-auth.server");
    return signUp(supabaseAdmin as any, data.email, data.password, authOrigin(getRequest().url, process.env), await askedBy(visitor()), data.idea ?? null);
  });
