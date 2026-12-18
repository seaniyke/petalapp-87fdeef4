import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { quarterUnsubscribeEmail } from "@/server/rails/quarter-email";

function signedEmail(token: string): string | null {
  const secret = process.env["QUARTER_EMAIL_TOKEN_SECRET"];
  return secret ? quarterUnsubscribeEmail(token, secret) : null;
}

export const Route = createFileRoute("/api/public/email/quarter-unsubscribe")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const email = signedEmail(token);
        if (!email) return Response.json({ valid: false }, { status: 404 });
        const { data, error } = await supabaseAdmin.from("quarter_email_suppressions").select("email").eq("email", email).maybeSingle();
        if (error) return Response.json({ error: "Preferences are unavailable" }, { status: 503 });
        return Response.json({ valid: true, alreadyUnsubscribed: Boolean(data) }, { headers: { "Cache-Control": "no-store" } });
      },
      POST: async ({ request }) => {
        let token = new URL(request.url).searchParams.get("token") ?? "";
        const contentType = request.headers.get("content-type") ?? "";
        if (contentType.includes("application/x-www-form-urlencoded")) {
          const form = new URLSearchParams(await request.text());
          token ||= form.get("token") ?? "";
        } else {
          const parsed = z.object({ token: z.string().max(1000) }).safeParse(await request.json().catch(() => null));
          if (parsed.success) token = parsed.data.token;
        }
        const email = signedEmail(token);
        if (!email) return Response.json({ success: false }, { status: 404 });
        const { error } = await supabaseAdmin.from("quarter_email_suppressions").upsert({ email, reason: "unsubscribe" }, { onConflict: "email" });
        if (error) return Response.json({ error: "Could not save this preference" }, { status: 500 });
        await supabaseAdmin.from("rails_partners").update({ marketing_opt_in: false, marketing_opted_at: null, updated_at: new Date().toISOString() }).eq("marketing_email", email);
        return Response.json({ success: true, alreadyUnsubscribed: false });
      },
    },
  },
});
