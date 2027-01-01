import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { quarterRequestReset, quarterSignUp } from "@/lib/quarter-auth.functions";
import { GoogleLogo } from "@/components/bank/kit";
import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import ngn from "@/assets/quarter-coin-ngn.webp.asset.json";
import btc from "@/assets/quarter-coin-btc.webp.asset.json";
import { Logo } from "./brand";
import { readIdea } from "@/lib/quarter-idea";
import { PasswordInput } from "@/components/ui/password-input";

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
          <p>Your brand.<br/>Your financial products.</p>
        </aside>
      </div>
    </main>
  );
}

type Mode = "signin" | "signup" | "recovery";

/** Sign-in, account creation and password recovery for the Quarter partner dashboard. */
export function QuarterSignIn({ initialMode = "signup" }: { initialMode?: "signin" | "signup" }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<"signup" | "recovery" | null>(null);
  const askReset = useServerFn(quarterRequestReset), createAccount = useServerFn(quarterSignUp);

  function changeMode(next: Mode) {
    setMode(next); setError(null); setSent(null); setPassword("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    if (mode === "recovery") {
      try { await askReset({ data: { email: email.trim() } }); setSent("recovery"); }
      catch { setError("The reset email could not be sent just now. Check the address and try again."); }
    } else if (mode === "signin") {
      const { error: failure } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (failure) setError("Wrong email or password.");
    } else {
      try {
        // What they typed on the front page goes with the account, so it is there on whichever device confirms the email.
        const idea = readIdea();
        const made = await createAccount({ data: { email: email.trim(), password, ...(idea ? { idea } : {}) } });
        if (made.ok) setSent("signup");
        else setError(made.code === "registered" ? "That email already has an account. Sign in instead." : made.code === "password" ? "The account could not be created. Use a longer password and try again." : made.code === "busy" ? "Too many emails were sent to that address. Try again in an hour." : "The account could not be created just now. Try again.");
      } catch { setError("The account could not be created. Check the email and use at least 8 characters."); }
    }
    setBusy(false);
  }

  async function google() {
    setBusy(true); setError(null);
    try { window.sessionStorage.setItem("quarter-auth-next", "/dashboard"); } catch { /* ignore private browsing */ }
    const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: `${window.location.origin}/auth/callback` });
    if (r.error) { setError("Google sign-in did not finish. Try again."); setBusy(false); }
  }

  const title = mode === "signin" ? "Welcome back." : mode === "signup" ? "Start with Quarter." : "Reset your password.";
  const sub = mode === "signin" ? "Sign in to your dashboard. Earnings, customers, page settings and keys for your business."
    : mode === "signup" ? "Create your business account. You start in test mode. Real customers and money open once Quarter approves your business."
      : "Enter your account email and we will send you a secure reset link.";

  return (
    <AuthFrame
      title={title}
      sub={sub}
      foot={mode === "recovery" ? <button type="button" className="q-text-link" onClick={() => changeMode("signin")}>Back to sign in</button> : (
        <button type="button" className="q-text-link" onClick={() => changeMode(mode === "signin" ? "signup" : "signin")}>
          {mode === "signin" ? "New here? Create a business account" : "Already have an account? Sign in"}
        </button>
      )}
    >
      {sent ? (
        <p role="status" className="q-auth-note">{sent === "signup" ? "Check your email for a link to confirm your account, then come back here to sign in." : "If that email has a Quarter account, a password-reset link is on its way."}</p>
      ) : (
        <>
          {mode !== "recovery" ? <>
            <button type="button" className="q-button q-button-line q-auth-wide" disabled={busy} onClick={() => { void google(); }}><GoogleLogo/> Continue with Google</button>
            <p className="q-auth-or"><span>or use your email</span></p>
          </> : null}
          <form onSubmit={(e) => { void submit(e); }} className="q-auth-fields">
            <label>Email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {mode !== "recovery" ? <label>Password
              <PasswordInput key={mode} aria-label="Password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label> : null}
            {error ? <p role="alert" className="q-auth-error">{error}</p> : null}
            <button type="submit" disabled={busy} className="q-button q-button-white q-auth-wide">{busy ? "One moment…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"} {busy ? null : <ArrowRight size={20}/>}</button>
          </form>
          {mode === "signin" ? <button type="button" className="q-text-link mt-4" onClick={() => changeMode("recovery")}>Forgot your password?</button> : null}
        </>
      )}
    </AuthFrame>
  );
}
