import { useState, type FormEvent, type ReactNode } from "react";
import { useAssistant } from "@/lib/custard-widget";
import { useGuideBridge } from "@/lib/use-guide-bridge";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Landmark, Mic, ShieldCheck, Zap } from "lucide-react";
import { bankRequestCode, bankSignupDetails, bankSignupFinish, bankVerifyCode } from "@/lib/bank.functions";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import { Btn, Field, Segmented, brandStyle, digits } from "@/components/bank/kit";
import { HostedWallet, type BankTab } from "./HostedWallet";

export type BankData = { site: { id: string; live: boolean; name: string; color: string | null; on_color: string | null; logo: string | null; signup: boolean; agent: string | null } | null; wallet: Wallet | null };

/** A business's own bank: the welcome screen (sign in or open an account), then the customer's account. `slug` is set on Quarter's own address only. */
export function BankPage({ data, slug, returned, tab, onTab }: { data: BankData; slug?: string; returned: boolean; tab?: string | undefined; onTab?: (t: BankTab) => void }) {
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
  if (data.wallet) return <HostedWallet token={null} {...(slug ? { slug } : {})} wallet={data.wallet} returned={returned} tab={tab} {...(onTab ? { onTab } : {})} />;
  return <Welcome site={data.site} {...(slug ? { slug } : {})} />;
}

type Step = "email" | "code" | "details" | "bank_code";
const STEPS: Step[] = ["email", "code", "details", "bank_code"];

function Welcome({ site, slug }: { site: NonNullable<BankData["site"]>; slug?: string }) {
  const router = useRouter();
  const request = useServerFn(bankRequestCode), verify = useServerFn(bankVerifyCode), details = useServerFn(bankSignupDetails), finish = useServerFn(bankSignupFinish);
  const scope = slug ? { slug } : {};
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [signup, setSignup] = useState<string | null>(null);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [phone, setPhone] = useState("");
  const [idType, setIdType] = useState<"BVN" | "NIN">("BVN");
  const [number, setNumber] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The business's own assistant can open sign-up with the details a person gave it; identity is still checked here.
  const assistant = useAssistant(site.agent);
  useGuideBridge({
    surface: "customer_bank", on: Boolean(site.agent), tools: site.signup ? ["start_signup"] : [],
    state: { partner_id: site.id, environment: site.live ? "live" : "test", signed_in: false, screen: step === "email" || step === "code" ? "sign_in" : "open_account", available_routes: site.signup ? ["sign_in", "open_account"] : ["sign_in"] },
    run: (req) => {
      const p = req.params, mail = typeof p["email"] === "string" ? p["email"] : "", name = typeof p["full_name"] === "string" ? p["full_name"].trim().split(/\s+/) : [];
      if (step === "email" && /^\S+@\S+\.\S+$/.test(mail)) setEmail(mail);
      if (name[0] && !first) setFirst(name[0].slice(0, 60));
      if (name.length > 1 && !last) setLast(name.slice(1).join(" ").slice(0, 60));
      const tel = p["phone"] === undefined ? "" : digits(String(p["phone"]).replace(/^\+?234/, "0"), 11);
      if (tel.length === 11 && !phone) setPhone(tel);
      return { stage: "shown", figures: { screen: step === "email" || step === "code" ? "sign_in" : "open_account" } };
    },
  });

  const restart = (message: string | null) => { setStep("email"); setSignup(null); setCode(""); setOtp(""); setNumber(""); setProblem(message); };
  async function run(work: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true); setProblem(null);
    try { await work(); } catch { setProblem(fallback); }
    setBusy(false);
  }
  const ask = (e?: FormEvent) => { e?.preventDefault(); void run(async () => {
    const r = await request({ data: { ...scope, email } });
    if (r.ok) { setStep("code"); setCode(""); } else setProblem("This isn't available right now. Please try again in a moment.");
  }, "Check the email address and your connection, then try again."); };
  const enter = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await verify({ data: { ...scope, email, code } });
    if (!r.ok) { setProblem("That code isn't right or has expired. Check it, or ask for a new one."); return; }
    if (r.signup) { setSignup(r.signup); setStep("details"); return; }
    await router.invalidate();
  }, "We couldn't check the code. Try again."); };
  const identify = (e: FormEvent) => { e.preventDefault(); if (!signup) return; void run(async () => {
    const r = await details({ data: { ...scope, signup, details: { first_name: first, last_name: last, phone, id_type: idType, number } } });
    if (r.ok) { setOtp(""); setStep("bank_code"); } else if ("restart" in r && r.restart) restart(r.message); else setProblem(r.message);
  }, "We couldn't check that. Check your connection and try again."); };
  const complete = (e: FormEvent) => { e.preventDefault(); if (!signup) return; void run(async () => {
    const r = await finish({ data: { ...scope, signup, details: { number, otp } } });
    if (r.ok) { await router.invalidate(); return; }
    if ("restart" in r && r.restart) restart(r.message); else setProblem(r.message);
  }, "We couldn't confirm that. Check your connection and try again."); };

  const opening = step === "details" || step === "bank_code";
  const heading: Record<Step, string> = {
    email: site.signup ? `Welcome to ${site.name}` : `Sign in to ${site.name}`, code: "Enter your code",
    details: "Open your account", bank_code: "Enter the code from your bank",
  };
  const sub: Record<Step, string> = {
    email: site.signup ? "Enter your email to sign in, or to open an account in about two minutes. There's no password to remember." : "Enter the email address on your account and we'll send you a code. There's no password to remember.",
    code: `We've sent a 6-digit code to ${email}. It expires in 10 minutes.`,
    details: "Your email is confirmed. Your bank account opens as soon as your BVN or NIN is checked.",
    bank_code: `Your bank has texted a code to the phone number linked to your ${idType}. Enter it to open your account.`,
  };

  return (
    <main className="qb min-h-dvh bg-background" style={brandStyle(site.color, site.on_color)}>
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
        <div className="flex h-11 items-center justify-between">
          {step !== "email" ? <button type="button" aria-label="Back" disabled={busy} onClick={() => { setProblem(null); setStep(step === "bank_code" ? "details" : "email"); }} className="qb-press flex h-10 w-10 items-center justify-center rounded-full bg-card text-foreground shadow-(--qb-shadow)"><ArrowLeft className="h-5 w-5" /></button> : <span />}
          {opening ? <div className="flex gap-1.5" role="img" aria-label={`Step ${step === "details" ? 2 : 3} of 3`}>{[0, 1, 2].map((i) => <span key={i} className={`h-1.5 rounded-full transition-all duration-500 ${i <= (step === "details" ? 1 : 2) ? "w-6 bg-primary" : "w-1.5 bg-foreground/15"}`} />)}</div> : null}
          {assistant.ready ? <button type="button" aria-label="Talk to us" onClick={() => { assistant.open(); }} className="qb-press flex h-10 w-10 items-center justify-center rounded-full bg-card text-foreground shadow-(--qb-shadow)"><Mic className="h-[18px] w-[18px]" /></button> : <span className="w-10" />}
        </div>

        <section key={step} className="qb-rise mt-6 flex flex-1 flex-col">
          {step === "email" && site.logo ? <img src={site.logo} alt={site.name} className="mb-7 h-12 w-auto max-w-[220px] self-start object-contain object-left" /> : null}
          {step === "email" && !site.logo ? <div aria-hidden="true" className="qb-card-face mb-7 flex h-16 w-16 items-center justify-center rounded-2xl text-[30px] font-extrabold shadow-(--qb-shadow)">{site.name.trim().charAt(0).toUpperCase()}</div> : null}
          <h1 className="text-[42px] font-extrabold leading-[1] tracking-[-0.05em] text-foreground">{heading[step]}</h1>
          <p className="mt-4 text-[18px] font-medium leading-snug text-muted-foreground">{sub[step]}</p>

          {step === "email" ? (
            <form onSubmit={ask} className="mt-7 flex flex-col gap-4">
              <Field label="Email address" type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Btn type="submit" busy={busy} disabled={!email.includes("@")}>Continue</Btn>
              {site.signup ? (
                <ul className="mt-6 flex flex-col gap-4">
                  {([[<Landmark key="a" className="h-5 w-5" />, "A bank account in your name", "Receive money from any Nigerian bank the moment it opens."], [<Zap key="b" className="h-5 w-5" />, "Pay for everything", "Transfers, airtime, data, TV and electricity, plus cards, crypto and dollars."], [<ShieldCheck key="c" className="h-5 w-5" />, "Only you can move money", "Every payment needs the PIN you choose."]] as [ReactNode, string, string][]).map(([icon, t, b], i) => (
                    <li key={t} className="qb-rise grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3.5" style={{ animationDelay: `${120 + i * 70}ms` }}>
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">{icon}</span>
                      <span><span className="block text-[17px] font-bold text-foreground">{t}</span><span className="block text-[15px] leading-snug text-muted-foreground">{b}</span></span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </form>
          ) : null}

          {step === "code" ? (
            <form onSubmit={enter} className="mt-7 flex flex-col gap-4">
              <Field label="6-digit code" required inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(digits(e.target.value, 6))} className="text-center text-[26px] font-bold tracking-[0.4em]" />
              <Btn type="submit" busy={busy} disabled={code.length !== 6}>Continue</Btn>
              <Btn tone="plain" className="h-10" disabled={busy} onClick={() => ask()}>Send a new code</Btn>
              {site.signup ? null : <p className="text-center text-[13px] text-muted-foreground">No code? Check the address is the one on your account.</p>}
            </form>
          ) : null}

          {step === "details" ? (
            <form onSubmit={identify} className="mt-7 flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="First name" required autoComplete="given-name" maxLength={60} value={first} onChange={(e) => setFirst(e.target.value)} />
                <Field label="Last name" required autoComplete="family-name" maxLength={60} value={last} onChange={(e) => setLast(e.target.value)} />
              </div>
              <Field label="Phone number" required inputMode="numeric" autoComplete="tel-national" maxLength={11} placeholder="08031234567" value={phone} onChange={(e) => setPhone(digits(e.target.value, 11))} />
              <Segmented label="Which number will you use?" value={idType} onChange={setIdType} options={[{ value: "BVN", label: "BVN" }, { value: "NIN", label: "NIN" }]} />
              <Field label={`Your ${idType}`} required inputMode="numeric" autoComplete="off" maxLength={11} value={number} onChange={(e) => setNumber(digits(e.target.value, 11))} hint={idType === "BVN" ? "11 digits. Dial *565*0# on the phone linked to your bank to see it." : "The 11 digits on your NIN slip or ID card."} />
              <Btn type="submit" busy={busy} disabled={first.trim().length < 2 || last.trim().length < 2 || phone.length !== 11 || number.length !== 11}>Check my {idType}</Btn>
              <p className="text-center text-[13px] leading-snug text-muted-foreground">Your {idType} is sent to the bank to confirm it's you. It isn't kept by {site.name}.</p>
            </form>
          ) : null}

          {step === "bank_code" ? (
            <form onSubmit={complete} className="mt-7 flex flex-col gap-4">
              <Field label="Code from your bank" required inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={10} value={otp} onChange={(e) => setOtp(digits(e.target.value, 10))} className="text-center text-[26px] font-bold tracking-[0.3em]" />
              <Btn type="submit" busy={busy} disabled={otp.length < 4}>Open my account</Btn>
            </form>
          ) : null}

          {problem ? <p role="alert" className="qb-rise mt-4 rounded-2xl bg-destructive/8 p-4 text-[14px] font-medium text-foreground">{problem}</p> : null}
        </section>
      </div>
    </main>
  );
}
