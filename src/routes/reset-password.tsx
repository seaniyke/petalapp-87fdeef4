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
  component: ResetPassword,
});

function ResetPassword() {
  const [password, setPassword] = useState(""), [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== again) { setError("The two passwords do not match."); return; }
    setBusy(true); setError(null);
    const { error: failure } = await supabase.auth.updateUser({ password });
    if (failure) setError("This reset link is invalid or has expired. Request a new one from the sign-in page.");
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
