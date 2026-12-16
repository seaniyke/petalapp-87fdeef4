import { useState, type FormEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { bankRequestCode, bankVerifyCode } from "@/lib/bank.functions";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import { HostedWallet } from "./HostedWallet";

export type BankData = { site: { name: string; color: string | null; on_color: string | null } | null; wallet: Wallet | null };

const field = "mt-1 block h-12 w-full rounded-xl border border-input bg-background px-3 text-base text-foreground outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40";
const button = "inline-flex h-12 w-full items-center justify-center rounded-xl px-5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50";

/** A business's own bank: the sign-in screen, then the customer's account. `slug` is set on Quarter's own address only. */
export function BankPage({ data, slug, returned }: { data: BankData; slug?: string; returned: boolean }) {
  if (!data.site) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-5">
        <div className="max-w-sm text-center">
          <h1 className="font-display text-xl font-semibold text-foreground">There's no bank at this address</h1>
          <p className="mt-3 text-sm text-muted-foreground">Check the address you were given and try again.</p>
        </div>
      </main>
    );
  }
  if (data.wallet) return <HostedWallet token={null} {...(slug ? { slug } : {})} wallet={data.wallet} returned={returned} />;
  return <SignIn site={data.site} {...(slug ? { slug } : {})} />;
}

function SignIn({ site, slug }: { site: NonNullable<BankData["site"]>; slug?: string }) {
  const router = useRouter();
  const request = useServerFn(bankRequestCode), verify = useServerFn(bankVerifyCode);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const scope = slug ? { slug } : {};
  const accent = site.color ? { backgroundColor: site.color, color: site.on_color ?? "#ffffff" } : undefined;
  const accentClass = site.color ? "" : "bg-primary text-primary-foreground";

  async function ask(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await request({ data: { ...scope, email } });
      if (r.ok) { setSent(true); setCode(""); } else setProblem("Sign-in isn't available right now. Please try again in a moment.");
    } catch { setProblem("Check the email address and your connection, then try again."); }
    setBusy(false);
  }
  async function enter(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await verify({ data: { ...scope, email, code } });
      if (r.ok) { await router.invalidate(); return; }
      setProblem("That code isn't right or has expired. Check it, or ask for a new one.");
    } catch { setProblem("We couldn't check the code. Try again."); }
    setBusy(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5 py-10">
      <section className="w-full max-w-sm">
        <div aria-hidden="true" className={`mb-6 flex h-12 w-12 items-center justify-center rounded-2xl font-display text-xl font-semibold ${accentClass}`} style={accent}>{site.name.trim().charAt(0).toUpperCase()}</div>
        <h1 className="font-display text-2xl font-semibold text-foreground">{sent ? "Enter your code" : `Sign in to ${site.name}`}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {sent ? `If ${email} has an account with ${site.name}, a 6-digit code is on its way. It expires in 10 minutes.` : "Enter the email address on your account and we'll send you a code. There's no password to remember."}
        </p>
        {!sent ? (
          <form onSubmit={(e) => { void ask(e); }} className="mt-6 flex flex-col gap-4">
            <label className="block text-sm text-foreground">Email address
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
            </label>
            <button type="submit" disabled={busy || !email.includes("@")} className={`${button} ${accentClass}`} style={accent}>{busy ? "Sending…" : "Send my code"}</button>
          </form>
        ) : (
          <form onSubmit={(e) => { void enter(e); }} className="mt-6 flex flex-col gap-4">
            <label className="block text-sm text-foreground">6-digit code
              <input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className={`${field} tracking-[0.3em]`} />
            </label>
            <button type="submit" disabled={busy || code.length !== 6} className={`${button} ${accentClass}`} style={accent}>{busy ? "Checking…" : "Sign in"}</button>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <button type="button" disabled={busy} onClick={() => { void ask(); }} className="h-11 rounded-xl border border-border font-medium text-foreground hover:bg-muted disabled:opacity-50">Send a new code</button>
              <button type="button" disabled={busy} onClick={() => { setSent(false); setProblem(null); }} className="h-11 rounded-xl border border-border font-medium text-foreground hover:bg-muted disabled:opacity-50">Use another email</button>
            </div>
          </form>
        )}
        {problem ? <p role="alert" className="mt-4 text-sm text-destructive">{problem}</p> : null}
      </section>
    </main>
  );
}
