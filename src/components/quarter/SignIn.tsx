import { Link } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import ngn from "@/assets/quarter-coin-ngn.webp.asset.json";
import btc from "@/assets/quarter-coin-btc.webp.asset.json";
import { Logo } from "./brand";

/** The frame every signed-out Quarter screen shares: the form on the left, a card and coins on the right. */
export function AuthFrame({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="q-site q-auth">
      <header className="q-auth-top"><Link to="/" className="q-plate q-plate-logo" aria-label="Quarter home"><Logo tone="white"/></Link></header>
      <div className="q-auth-grid">
        <section className="q-auth-form">
          <h1 key={title}>{title}</h1>
          <p className="q-auth-sub">{sub}</p>
          {children}
          {foot ? <div className="q-auth-foot">{foot}</div> : null}
          <p className="q-auth-legal">By continuing you agree to our <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</p>
        </section>
        <aside className="q-auth-art" aria-hidden="true">
          <div className="q-auth-card"><div className="q-card q-card-silver">
            <span className="q-card-mark">Qtr</span><span className="q-card-kind">Your brand</span><i className="q-card-chip"/>
            <span className="q-card-name">Your customer</span><span className="q-card-digits">•••• 4471</span>
          </div></div>
          <img className="q-auth-coin q-auth-coin-a" src={ngn.url} alt="" width={640} height={640}/>
          <img className="q-auth-coin q-auth-coin-b" src={btc.url} alt="" width={640} height={640}/>
          <p>Your brand.<br/>Your bank.</p>
        </aside>
      </div>
    </main>
  );
}

function GoogleMark() {
  return <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M21.6 12.23c0-.68-.06-1.36-.19-2.02H12v3.83h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.74 2.99-4.31 2.99-7.33Z"/><path fill="currentColor" opacity=".8" d="M12 22c2.7 0 4.97-.9 6.62-2.44l-3.23-2.5c-.9.6-2.05.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.58A10 10 0 0 0 12 22Z"/><path fill="currentColor" opacity=".6" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.06a10 10 0 0 0 0 8.96L6.4 13.9Z"/><path fill="currentColor" opacity=".9" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.86-2.86A9.97 9.97 0 0 0 12 2a10 10 0 0 0-8.94 5.52L6.4 10.1C7.19 7.74 9.4 5.98 12 5.98Z"/></svg>;
}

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
    <AuthFrame
      title={mode === "signin" ? "Welcome back." : "Start your bank."}
      sub={mode === "signin" ? "Sign in to your dashboard. Earnings, customers, page settings and keys for your business." : "Create your business account. You start in test mode. Real customers and money open once Quarter approves your business."}
      foot={<button type="button" className="q-text-link" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); setSent(false); }}>
        {mode === "signin" ? "New here? Create a business account" : "Already have an account? Sign in"}
      </button>}
    >
      {sent ? (
        <p role="status" className="q-auth-note">Check your email for a link to confirm your account, then come back here to sign in.</p>
      ) : (
        <>
          <button type="button" className="q-button q-button-line q-auth-wide" disabled={busy} onClick={() => { void google(); }}><GoogleMark/> Continue with Google</button>
          <p className="q-auth-or"><span>or use your email</span></p>
          <form onSubmit={(e) => { void submit(e); }} className="q-auth-fields">
            <label>Email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>Password
              <input type="password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error ? <p role="alert" className="q-auth-error">{error}</p> : null}
            <button type="submit" disabled={busy} className="q-button q-button-white q-auth-wide">{busy ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"} {busy ? null : <ArrowRight size={20}/>}</button>
          </form>
        </>
      )}
    </AuthFrame>
  );
}
