import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AuthFrame } from "@/components/quarter/SignIn";

export const Route = createFileRoute("/confirm-email")({
  head: () => ({
    meta: [
      { title: "Confirm your email | Quarter" }, { name: "description", content: "Confirm your email address to open your Quarter business dashboard." },
      { property: "og:title", content: "Confirm your email | Quarter" }, { property: "og:description", content: "Confirm your email address to open your Quarter business dashboard." },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { token_hash?: string } => (typeof search["token_hash"] === "string" && search["token_hash"] ? { token_hash: search["token_hash"] } : {}),
  component: ConfirmEmail,
});

/** The page a new owner's confirmation email opens. The proof is handed in on a tap, so a mail scanner opening the link uses nothing up. */
function ConfirmEmail() {
  const { token_hash: proof } = Route.useSearch();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!proof) return;
    setBusy(true); setError(null);
    const { error: refused } = await supabase.auth.verifyOtp({ token_hash: proof, type: "signup" });
    if (refused) { setError("This link is invalid or has already been used. Sign in, or create your account again for a new link."); setBusy(false); return; }
    await navigate({ to: "/dashboard" });
  }

  return (
    <AuthFrame title="Confirm your email." sub="One tap and your Quarter business dashboard opens." foot={<Link to="/dashboard" className="q-text-link">Back to sign in</Link>}>
      {proof ? (
        <div className="q-auth-fields">
          {error ? <p role="alert" className="q-auth-error">{error}</p> : null}
          <button type="button" disabled={busy} className="q-button q-button-white q-auth-wide" onClick={() => { void confirm(); }}>{busy ? "One moment…" : "Confirm and open my dashboard"} {busy ? null : <ArrowRight size={20}/>}</button>
        </div>
      ) : <p role="alert" className="q-auth-error">This link is incomplete. Open the link in your email again.</p>}
    </AuthFrame>
  );
}
