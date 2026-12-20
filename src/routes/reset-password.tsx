import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AuthFrame } from "@/components/quarter/SignIn";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset password | Quarter" }, { name: "description", content: "Choose a new password for your Quarter partner account." },
      { property: "og:title", content: "Reset password | Quarter" }, { property: "og:description", content: "Choose a new password for your Quarter partner account." },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  // A link Quarter emailed carries its one-time proof here; it is handed in only when the new password is saved.
  validateSearch: (search: Record<string, unknown>): { token_hash?: string } => (typeof search["token_hash"] === "string" && search["token_hash"] ? { token_hash: search["token_hash"] } : {}),
  component: ResetPassword,
});

function ResetPassword() {
  const [password, setPassword] = useState(""), [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { token_hash: proof } = Route.useSearch();
  const [opened, setOpened] = useState(false);
  const stale = "This reset link is invalid or has expired. Request a new one from the sign-in page.";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== again) { setError("The two passwords do not match."); return; }
    setBusy(true); setError(null);
    if (proof && !opened) {
      const { error: refused } = await supabase.auth.verifyOtp({ token_hash: proof, type: "recovery" });
      if (refused) { setError(stale); setBusy(false); return; }
      setOpened(true);
    }
    const { error: failure } = await supabase.auth.updateUser({ password });
    if (failure) setError(opened || proof ? "That password could not be saved. Choose a different one and try again." : stale);
    else setDone(true);
    setBusy(false);
  }

  return (
    <AuthFrame title={done ? "Password changed." : "Choose a new password."} sub={done ? "Your Quarter account is ready with its new password." : "Use at least 8 characters. This finishes the password reset link you opened."}
      foot={<Link to="/dashboard" className="q-text-link">{done ? "Continue to your dashboard" : "Back to sign in"}</Link>}>
      {done ? <p role="status" className="q-auth-note">Your new password is saved. You can sign in now.</p> : (
        <form onSubmit={(event) => { void submit(event); }} className="q-auth-fields">
          <label>New password<input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label>New password again<input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} /></label>
          {error ? <p role="alert" className="q-auth-error">{error}</p> : null}
          <button type="submit" disabled={busy} className="q-button q-button-white q-auth-wide">{busy ? "Saving…" : "Save new password"}</button>
        </form>
      )}
    </AuthFrame>
  );
}
