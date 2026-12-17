import { Link } from "@tanstack/react-router";
import { GoogleLogo } from "@/components/bank/kit";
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
          <button type="button" className="q-button q-button-line q-auth-wide" disabled={busy} onClick={() => { void google(); }}><GoogleLogo/> Continue with Google</button>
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
