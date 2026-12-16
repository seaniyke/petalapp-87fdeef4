import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { field, primaryBtn, quietBtn } from "./use-console";

/** Sign-in and account creation for the Quarter dashboard, shown in place of the dashboard while signed out. */
export function QuarterSignIn() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    if (mode === "signin") {
      const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (err) setError("Wrong email or password.");
    } else {
      const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/dashboard` } });
      if (err) setError(err.message.toLowerCase().includes("registered") ? "That email already has an account. Sign in instead." : "The account could not be created. Use a longer password and try again.");
      else if (!data.session) setSent(true);
    }
    setBusy(false);
  }

  async function google() {
    setBusy(true); setError(null);
    const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: `${window.location.origin}/dashboard` });
    if (r.error) { setError("Google sign-in did not finish. Try again."); setBusy(false); }
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">
      <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-7">
        <p className="font-display text-lg font-semibold tracking-tight text-foreground">Quarter</p>
        <h1 className="mt-5 font-display text-xl font-semibold text-foreground">{mode === "signin" ? "Sign in to your dashboard" : "Create your business account"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{mode === "signin" ? "Earnings, customers, page settings and keys for your business." : "You start in test mode. Real customers and money open once Quarter approves your business."}</p>
        {sent ? (
          <p role="status" className="mt-6 rounded-lg bg-muted p-4 text-sm text-foreground">Check your email for a link to confirm your account, then come back here to sign in.</p>
        ) : (
          <>
            <button type="button" className={`${quietBtn} mt-6 w-full`} disabled={busy} onClick={() => { void google(); }}>Continue with Google</button>
            <form onSubmit={(e) => { void submit(e); }} className="mt-5 space-y-3 border-t border-border pt-5">
              <label className="block text-sm text-foreground">Email
                <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1`} />
              </label>
              <label className="block text-sm text-foreground">Password
                <input type="password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} mt-1`} />
              </label>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>{busy ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}</button>
            </form>
          </>
        )}
        <button type="button" className="mt-5 text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); setSent(false); }}>
          {mode === "signin" ? "New here? Create a business account" : "Already have an account? Sign in"}
        </button>
      </section>
    </main>
  );
}
