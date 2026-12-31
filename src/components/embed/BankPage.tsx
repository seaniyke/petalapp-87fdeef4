import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AppDesign } from "@/lib/quarter-app-design";
import { useAssistant } from "@/lib/custard-widget";
import { useGuideBridge } from "@/lib/use-guide-bridge";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { bankGoogle, bankRequestCode, bankSignupDetails, bankSignupFinish, bankVerifyCode } from "@/lib/bank.functions";
import { signInId, usernameOf, usernameTyped } from "@/lib/bank-sign-in";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import { Btn, CodeCells, Field, GoogleLogo, Segmented, SupportButton, brandStyle, digits, look, type Practice } from "@/components/bank/kit";
import { PRACTICE_CODE, emptyPractice, practiceAnswer, practiceWallet, readPractice, type PracticeSetup, type PracticeState } from "@/lib/bank-practice";
import { inviteCode } from "@/lib/quarter-rewards";
import type { Lead } from "@/lib/quarter-thrift";
import { HostedWallet, type BankTab } from "./HostedWallet";

export type BankData = { site: { id: string; live: boolean; name: string; color: string | null; on_color: string | null; logo: string | null; signup: boolean; agent: string | null; lead?: Lead | null; design?: AppDesign | null } | null; wallet: Wallet | null;
  /** Set only while the business is still testing: its app then runs in practice mode, with no real customers or money. */
  practice?: PracticeSetup | null;
  /** Whether this business rewards invites, so the sign-up asks for a friend's code. */
  invites?: boolean };

/** A business's own bank: the welcome screen (sign in or open an account), then the customer's account. `slug` is set on Quarter's own address only. */
export function BankPage({ data, slug, returned, tab, onTab, only }: { data: BankData; slug?: string; returned: boolean; tab?: string | undefined; onTab?: (t: BankTab) => void; only?: BankTab | undefined }) {
  if (!data.site) {
    return (
      <main className="qb flex min-h-dvh items-center justify-center bg-background px-5">
        <div className="max-w-sm text-center">
          <h1 className="text-[22px] font-bold text-foreground">There's no bank at this address</h1>
          <p className="mt-3 text-[15px] text-muted-foreground">Check the address you were given and try again.</p>
        </div>
      </main>
    );
  }
  // A business that is still testing has no customers and moves no money: its app is a practice version of itself.
  if (!data.wallet && !data.site.live && data.practice) return <PracticeBank site={data.site} setup={data.practice} tab={tab} {...(onTab ? { onTab } : {})} {...(only ? { only } : {})} />;
  return <>
    {data.wallet ? <HostedWallet token={null} {...(slug ? { slug } : {})} wallet={data.wallet} returned={returned} tab={tab} {...(onTab ? { onTab } : {})} {...(only ? { only } : {})} /> : <Welcome site={data.site} {...(slug ? { slug } : {})} invites={data.invites === true} />}
    <Launch site={data.site} />
  </>;
}

/** A brief brand introduction, never a loading gate: the real screen is already usable beneath it. */
function Launch({ site }: { site: Site }) {
  const [show, setShow] = useState(true);
  if (!show) return null;
  return <div aria-hidden="true" className="qb qb-launch" style={brandStyle(site.color, site.on_color)} {...look(site.design)} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setShow(false); }}>
    <div className="qb-launch-mark">
      {site.logo ? <img src={site.logo} alt="" className="h-16 w-auto max-w-[180px] object-contain" /> : <span className="text-[52px] font-bold tracking-tight">{site.name.slice(0, 1)}</span>}
      <span className="mt-4 text-[19px] font-semibold tracking-tight">{site.name}</span>
    </div>
  </div>;
}

type Step = "email" | "code" | "details" | "bank_code";
type Site = NonNullable<BankData["site"]>;

/** A Google sign-in in flight, kept across the trip to Google and back. `had`: the browser was already signed in to Quarter before it began. */
const RESEND_SECONDS = 30;
const GOOGLE_FLAG = "qb:google";
const GOOGLE_WAIT_MS = 10 * 60_000;
function takeGoogleFlag(siteId: string): { had: boolean } | null {
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_FLAG);
    if (!raw) return null;
    window.sessionStorage.removeItem(GOOGLE_FLAG);
    const f = JSON.parse(raw) as { site?: unknown; had?: unknown; at?: unknown };
    return f.site === siteId && typeof f.at === "number" && Date.now() - f.at < GOOGLE_WAIT_MS ? { had: f.had === true } : null;
  } catch { return null; }
}
const lastKey = (siteId: string) => `qb:last:${siteId}`;

/** The business's own mark: its logo, or its first letter on its colour. It opens the sign-in. */
function Mark({ site }: { site: Site }) {
  return site.logo
    ? <img src={site.logo} alt={site.name} className="qb-mark-logo h-12 w-auto max-w-[190px] self-start object-contain object-left" />
    : <span aria-hidden="true" className="qb-mark">{site.name.trim().slice(0, 1).toUpperCase()}</span>;
}

/**
 * Practice mode for a business that is still testing. The same screens as the live app, answered in this browser
 * from `bank-practice.ts`: nothing is emailed, texted or checked, and no money exists. What the visitor does is
 * kept on their own device only, so they can come back to it, and "Start over" clears it.
 */
function PracticeBank({ site, setup, tab, onTab, only }: { site: Site; setup: PracticeSetup; tab?: string | undefined; onTab?: (t: BankTab) => void; only?: BankTab | undefined }) {
  const storeKey = `qb:practice:${site.id}`;
  const [state, setState] = useState<PracticeState>(emptyPractice);
  const [ready, setReady] = useState(false);
  const now = useRef(state), facts = useRef(setup);
  facts.current = setup;
  useEffect(() => {
    let saved = emptyPractice();
    try { saved = readPractice(window.localStorage.getItem(storeKey)); } catch { /* storage is off */ }
    now.current = saved; setState(saved); setReady(true);
  }, [storeKey]);
  const keep = useCallback((next: PracticeState) => {
    now.current = next; setState(next);
    try { window.localStorage.setItem(storeKey, JSON.stringify({ ...next, pending: null })); } catch { /* storage is off */ }
  }, [storeKey]);
  const practice = useMemo<Practice>(() => ({
    call: async (fn, input) => {
      // A short pause, so each screen behaves as it does when a real answer is on its way.
      await new Promise<void>((done) => { window.setTimeout(done, 350); });
      const r = practiceAnswer(now.current, fn, input, { now: new Date().toISOString(), id: () => crypto.randomUUID(), setup: facts.current });
      if (r.state !== now.current) keep(r.state);
      return r.result;
    },
  }), [keep]);
  const account = state.account?.signedIn ? state.account : null;
  const style = brandStyle(site.color, site.on_color);
  return <>
    <div className="qb bg-foreground" style={style} {...look(site.design)} role="note" data-testid="practice-bar">
      <div className="mx-auto flex min-h-9 w-full max-w-md items-center justify-between gap-3 px-4 py-1.5 text-[13px] font-semibold text-background">
        <span>Practice mode. No real money moves.</span>
        {state.account ? <button type="button" className="shrink-0 underline underline-offset-4" onClick={() => keep(emptyPractice())}>Start over</button> : null}
      </div>
    </div>
    {!ready ? <main className="qb min-h-dvh bg-background" style={style} {...look(site.design)} />
      : account ? <HostedWallet token={null} wallet={practiceWallet(account, site, setup) as unknown as Wallet} returned={false} tab={tab} {...(onTab ? { onTab } : {})} {...(only ? { only } : {})} practice={practice} />
      : <Welcome site={{ ...site, signup: true }} practice={practice} />}
    <Launch site={site} />
  </>;
}

function Welcome({ site, slug, practice, invites = false }: { site: Site; slug?: string; practice?: Practice; invites?: boolean }) {
  const router = useRouter();
  const realRequest = useServerFn(bankRequestCode), realVerify = useServerFn(bankVerifyCode), realDetails = useServerFn(bankSignupDetails), realFinish = useServerFn(bankSignupFinish), googleIn = useServerFn(bankGoogle);
  // In practice mode the same four steps are answered in this browser.
  const request: typeof realRequest = practice ? (a) => practice.call("signin.request", (a?.data ?? {}) as Record<string, unknown>) : realRequest;
  const verify: typeof realVerify = practice ? (a) => practice.call("signin.verify", (a?.data ?? {}) as Record<string, unknown>) : realVerify;
  const details: typeof realDetails = practice ? (a) => practice.call("signup.details", (a?.data ?? {}) as Record<string, unknown>) : realDetails;
  const finish: typeof realFinish = practice ? (a) => practice.call("signup.finish", (a?.data ?? {}) as Record<string, unknown>) : realFinish;
  const entered = async () => { if (!practice) await router.invalidate(); };
  const scope = slug ? { slug } : {};
  const [step, setStep] = useState<Step>("email");
  const [who, setWho] = useState("");
  const [returning, setReturning] = useState(false);
  const [code, setCode] = useState("");
  const [signup, setSignup] = useState<string | null>(null);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  // A friend's invite code: taken from the link they shared and kept for this visit, so it survives a sign-in round trip.
  const [invite, setInvite] = useState("");
  useEffect(() => {
    if (!invites || practice) return;
    const store = `qb:ref:${site.id}`;
    try {
      const fromLink = inviteCode(new URLSearchParams(window.location.search).get("ref"));
      if (fromLink) window.sessionStorage.setItem(store, fromLink);
      setInvite(fromLink ?? window.sessionStorage.getItem(store) ?? "");
    } catch { /* storage is off: the code can still be typed */ }
  }, [invites, practice, site.id]);
  const [idType, setIdType] = useState<"BVN" | "NIN">("BVN");
  const [number, setNumber] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = signInId(who);
  // Which way the screen last moved, so a step slides in from the side it came from; and the pause before another code can be asked for.
  const [back, setBack] = useState(false);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  // The business's own assistant can open sign-up with the details a person gave it; identity is still checked here.
  const assistant = useAssistant(practice ? null : site.agent);
  useGuideBridge({
    surface: "customer_bank", on: Boolean(site.agent) && !practice, tools: site.signup ? ["start_signup"] : [],
    state: { partner_id: site.id, environment: site.live ? "live" : "test", signed_in: false, screen: step === "email" || step === "code" ? "sign_in" : "open_account", available_routes: site.signup ? ["sign_in", "open_account"] : ["sign_in"] },
    run: (req) => {
      const p = req.params, mail = typeof p["email"] === "string" ? p["email"] : "", name = typeof p["full_name"] === "string" ? p["full_name"].trim().split(/\s+/) : [];
      if (step === "email" && /^\S+@\S+\.\S+$/.test(mail)) setWho(mail);
      if (name[0] && !first) setFirst(name[0].slice(0, 60));
      if (name.length > 1 && !last) setLast(name.slice(1).join(" ").slice(0, 60));
      const tel = p["phone"] === undefined ? "" : digits(String(p["phone"]).replace(/^\+?234/, "0"), 11);
      if (tel.length === 11 && !phone) setPhone(tel);
      return { stage: "shown", figures: { screen: step === "email" || step === "code" ? "sign_in" : "open_account" } };
    },
  });

  // Someone who has signed in on this device before is greeted back, with what they typed last time already in the box.
  useEffect(() => {
    try { const v = window.localStorage.getItem(lastKey(site.id)); if (v && signInId(v)) { setWho((now) => now || v); setReturning(true); } } catch { /* storage is off */ }
  }, [site.id]);
  const remember = () => { try { if (id) window.localStorage.setItem(lastKey(site.id), who.trim()); } catch { /* storage is off */ } };

  const restart = (message: string | null) => { setStep("email"); setSignup(null); setCode(""); setOtp(""); setNumber(""); setProblem(message); };
  const working = useRef(false);
  async function run(work: () => Promise<void>, fallback: string) {
    if (working.current) return;
    working.current = true; setBusy(true); setProblem(null); setWrong(false);
    try { await work(); } catch { setProblem(fallback); }
    working.current = false; setBusy(false);
  }
  const ask = (e?: FormEvent) => { e?.preventDefault(); if (!id) return; void run(async () => {
    const r = await request({ data: { ...scope, id: who.trim() } });
    if (r.ok) { setBack(false); setStep("code"); setCode(""); setWait(RESEND_SECONDS); }
    else setProblem("shape" in r && r.shape ? "Enter your email address or your username." : "This isn't available right now. Please try again in a moment.");
  }, "Check what you typed and your connection, then try again."); };
  const enter = (typed: string) => { void run(async () => {
    const r = await verify({ data: { ...scope, id: who.trim(), code: typed } });
    if (!r.ok) { setWrong(true); setCode(""); setProblem("That code isn't right or has expired. Check it, or ask for a new one."); return; }
    if (r.signup) { setSignup(r.signup); setStep("details"); return; }
    remember();
    await entered();
  }, "We couldn't check the code. Try again."); };
  const identify = (e: FormEvent) => { e.preventDefault(); if (!signup) return; void run(async () => {
    const r = await details({ data: { ...scope, signup, details: { first_name: first, last_name: last, phone, id_type: idType, number, ...(username ? { username } : {}), ...(inviteCode(invite) ? { referral_code: inviteCode(invite) } : {}) } } });
    if (r.ok) { setOtp(""); setStep("bank_code"); } else if ("restart" in r && r.restart) restart(r.message); else setProblem(r.message);
  }, "We couldn't check that. Check your connection and try again."); };
  const complete = (e: FormEvent) => { e.preventDefault(); if (!signup) return; void run(async () => {
    const r = await finish({ data: { ...scope, signup, details: { number, otp } } });
    if (r.ok) { remember(); await entered(); return; }
    if ("restart" in r && r.restart) restart(r.message); else setProblem(r.message);
  }, "We couldn't confirm that. Check your connection and try again."); };

  /** Hands the Google sign-in the browser now holds to the server, which decides whether it opens this bank. */
  const finishGoogle = useCallback(async (had: boolean) => {
    if (!slug) return;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) { setProblem("Google sign-in did not finish. Try again."); return; }
    const r = await googleIn({ data: { slug, access_token: token } });
    // The bank keeps its own sign-in; Google's is dropped unless this browser was already signed in to Quarter.
    if (!had) await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    if (!r.ok) { setProblem(site.signup ? "We couldn't sign you in with Google. Try again, or use your email." : "There's no account here for that Google address. Use the email on your account."); return; }
    if (r.signup) { setSignup(r.signup); setFirst((v) => v || r.first); setLast((v) => v || r.last); setStep("details"); return; }
    await router.invalidate();
  }, [slug, googleIn, router, site.signup]);
  const google = () => { if (!slug) return; void run(async () => {
    const before = (await supabase.auth.getSession()).data.session;
    try { window.sessionStorage.setItem(GOOGLE_FLAG, JSON.stringify({ site: site.id, had: Boolean(before), at: Date.now() })); } catch { /* storage is off */ }
    const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: `${window.location.origin}/bank/${slug}`, extraParams: { prompt: "select_account" } });
    if (r.redirected) return;
    takeGoogleFlag(site.id);
    if (r.error) { setProblem("Google sign-in did not finish. Try again."); return; }
    await finishGoogle(Boolean(before));
  }, "Google sign-in did not finish. Try again."); };
  // Back from Google: carry on as soon as the browser has the sign-in.
  useEffect(() => {
    const flag = takeGoogleFlag(site.id);
    if (!flag) return;
    let live = true;
    working.current = true; setBusy(true);
    const end = (after: () => Promise<void> | void) => { if (!live) return; live = false; sub.subscription.unsubscribe(); window.clearTimeout(timer); void Promise.resolve(after()).catch(() => setProblem("Google sign-in did not finish. Try again.")).finally(() => { working.current = false; setBusy(false); }); };
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { if (session) end(() => finishGoogle(flag.had)); });
    void supabase.auth.getSession().then(({ data }) => { if (data.session) end(() => finishGoogle(flag.had)); });
    const timer = window.setTimeout(() => end(() => setProblem("Google sign-in did not finish. Try again.")), 8000);
    return () => { if (live) { live = false; sub.subscription.unsubscribe(); window.clearTimeout(timer); working.current = false; } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.id]);

  const opening = step === "details" || step === "bank_code";
  const heading: Record<Step, string> = {
    email: returning ? "Welcome back" : site.signup ? `Welcome to ${site.name}` : `Sign in to ${site.name}`, code: "Enter your code",
    details: "Open your account", bank_code: "Enter the code from your bank",
  };
  const sub: Record<Step, string> = {
    email: site.signup ? (site.lead === "thrift" ? "Sign in, or open an account to save with your group." : site.lead === "savings" ? "Sign in, or open an account to save towards your goals." : site.lead === "akawo" ? "Sign in, or open an account to save a little every day." : site.lead === "remittance" ? "Sign in, or open an account to receive money from abroad." : site.lead === "crypto" ? "Sign in, or open an account to buy and sell crypto." : "Sign in, or open an account in about two minutes.") : "Use the email or username on your account.",
    code: `We've sent a 6-digit code to ${id?.kind === "email" ? id.email : "the email on your account"}. It lasts 10 minutes.`,
    details: "Your email is confirmed. Your account opens as soon as your BVN or NIN is checked.",
    bank_code: `Your bank has texted a code to the phone number linked to your ${idType}.`,
  };  // Practice mode sends nothing, so each step says what to type.
  const note: Partial<Record<Step, string>> = practice ? {
    email: "Use any email. Nothing is sent and no real account is opened.",
    code: `No email is sent in practice mode. Your code is ${PRACTICE_CODE}.`,
    details: "Try opening an account the way your customers will.",
    bank_code: `No text is sent in practice mode. Your code is ${PRACTICE_CODE}.`,
  } : {};

  const nameOk = !username || usernameOf(username) !== null;
  const round = "qb-press flex h-10 w-10 items-center justify-center rounded-lg bg-card text-foreground shadow-(--qb-shadow)";

  return (
    <main className="qb qb-page relative min-h-dvh bg-background" style={brandStyle(site.color, site.on_color)} {...look(site.design)}>
      <div aria-hidden="true" className="qb-aura" />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <header className="relative z-20 -mx-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-5 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex min-w-0 items-center">
            {step !== "email" ? <button type="button" aria-label="Back" disabled={busy} onClick={() => { setProblem(null); setWrong(false); setBack(true); setStep(step === "bank_code" ? "details" : "email"); }} className={round}><ArrowLeft className="h-5 w-5" /></button>
              : null}
          </div>
          {opening ? <div className="flex gap-1.5" role="img" aria-label={`Step ${step === "details" ? 2 : 3} of 3`}>{[0, 1, 2].map((i) => <span key={i} className={`h-1.5 rounded-full transition-all duration-500 ${i <= (step === "details" ? 1 : 2) ? "w-6 bg-primary" : "w-1.5 bg-foreground/15"}`} />)}</div> : <span />}
          <div className="flex justify-end">{assistant.ready ? <SupportButton onClick={() => { assistant.open(); }} /> : null}</div>
        </header>

        <section key={step} className={step === "email" ? "flex flex-1 flex-col sm:my-auto sm:flex-none" : "flex flex-1 flex-col"}>
          <div className={step === "email" ? "qb-stagger flex flex-1 flex-col pt-[clamp(1.25rem,8svh,4.5rem)] sm:flex-none sm:pt-0" : "qb-step mt-5"} data-back={back ? "true" : undefined}>
            {step === "email" ? <Mark site={site} /> : null}
            {step === "email" && practice ? <span className="qb-chip mt-6 self-start">Practice mode</span> : null}
            <h1 className={step === "email" ? `${practice ? "mt-3" : "mt-7"} text-balance text-[32px] font-bold leading-[1.06] tracking-[-0.035em] text-foreground` : "text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-foreground"}>{heading[step]}</h1>
            <p className="mt-2.5 text-[16px] leading-snug text-muted-foreground">{note[step] ?? sub[step]}</p>

            {step === "email" ? (
              <div className="mt-7 flex flex-col gap-3">
                <form onSubmit={ask} className="flex flex-col gap-3">
                  <Field label="Email or username" type="text" inputMode="email" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} value={who} onChange={(e) => setWho(e.target.value)} />
                  <Btn type="submit" busy={busy} disabled={!id}>Continue</Btn>
                </form>
                {slug && !practice ? (
                  <>
                    <div aria-hidden="true" className="flex items-center gap-3 py-1 text-[13px] font-medium text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
                    <button type="button" disabled={busy} onClick={google} className="qb-press inline-flex h-[54px] w-full items-center justify-center gap-3 rounded-2xl border border-border bg-card px-5 text-[16px] font-semibold text-foreground disabled:opacity-50">
                      <GoogleLogo /> Continue with Google
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {step === "code" ? (
              <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) enter(code); }} className="mt-6 flex flex-col gap-3">
                <CodeCells label="6-digit code" autoFocus wrong={wrong} value={code} onChange={(v) => { setCode(v); setWrong(false); if (v.length === 6) enter(v); }} />
                <Btn type="submit" busy={busy} disabled={code.length !== 6} className="mt-1">Continue</Btn>
                <Btn tone="plain" className="h-10" disabled={busy || wait > 0} onClick={() => ask()}>{wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}</Btn>
                <p className="text-center text-[13px] leading-snug text-muted-foreground">{id?.kind === "username" ? "No code? Check the username, or go back and use your email." : practice ? `In practice mode the code is ${PRACTICE_CODE}.` : site.signup ? "No code? Look in your spam folder." : "No code? Check the address is the one on your account."}</p>
              </form>
            ) : null}

            {step === "details" ? (
              <form onSubmit={identify} className="mt-6 flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="First name" required autoComplete="given-name" maxLength={60} value={first} onChange={(e) => setFirst(e.target.value)} />
                  <Field label="Last name" required autoComplete="family-name" maxLength={60} value={last} onChange={(e) => setLast(e.target.value)} />
                </div>
                <Field label="Phone number" required inputMode="numeric" autoComplete="tel-national" maxLength={11} placeholder="08031234567" value={phone} onChange={(e) => setPhone(digits(e.target.value, 11))} />
                <Field label="Username (optional)" lead="@" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20} placeholder="yourname" value={username} onChange={(e) => setUsername(usernameTyped(e.target.value))}
                  hint={nameOk ? "Sign in with it next time instead of your email." : "Use 3 to 20 letters, numbers or underscores, starting with a letter."} />
                {invites && !practice ? <Field label="Invite code (optional)" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={10} value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))} hint="From the friend who invited you." /> : null}
                <Segmented label="Which number will you use?" value={idType} onChange={setIdType} options={[{ value: "BVN", label: "BVN" }, { value: "NIN", label: "NIN" }]} />
                <Field label={`Your ${idType}`} required inputMode="numeric" autoComplete="off" maxLength={11} value={number} onChange={(e) => setNumber(digits(e.target.value, 11))} hint={idType === "BVN" ? "11 digits. Dial *565*0# on the phone linked to your bank to see it." : "The 11 digits on your NIN slip or ID card."} />
                <Btn type="submit" busy={busy} disabled={first.trim().length < 2 || last.trim().length < 2 || phone.length !== 11 || number.length !== 11 || !nameOk} className="mt-1">Check my {idType}</Btn>
                <p className="text-center text-[13px] leading-snug text-muted-foreground">{practice ? "Practice mode checks nothing and keeps nothing. Type any 11 digits." : `Your ${idType} is sent to the bank to confirm it's you. It isn't kept by ${site.name}.`}</p>
              </form>
            ) : null}

            {step === "bank_code" ? (
              <form onSubmit={complete} className="mt-6 flex flex-col gap-3">
                <Field label="Code from your bank" required inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={10} value={otp} onChange={(e) => setOtp(digits(e.target.value, 10))} className="text-[22px] font-bold tracking-[0.3em]" />
                <Btn type="submit" busy={busy} disabled={otp.length < 4} className="mt-1">Open my account</Btn>
              </form>
            ) : null}

            {problem ? <p role="alert" className="qb-rise mt-4 rounded-2xl bg-destructive/8 p-4 text-[14px] font-medium text-foreground">{problem}</p> : null}
            {step === "email" ? <p className="mt-auto flex items-center justify-center gap-1.5 pt-8 text-center text-[13px] text-muted-foreground sm:mt-8 sm:pt-0"><LockKeyhole aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />Only you can move money. Every payment needs your PIN.</p> : null}
          </div>
        </section>
      </div>
    </main>
  );
}
