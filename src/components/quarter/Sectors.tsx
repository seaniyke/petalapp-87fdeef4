import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, Bitcoin, Check, CreditCard, DollarSign, Headset, Landmark, ListChecks, Mic, Pause, Play, ScanFace, Send, Wallet, Zap, type LucideIcon } from "lucide-react";

/**
 * Who Quarter is for, and how it comes together for each one. Every entry is an example: what the owner
 * said, the parts that get set up, what the helper then brings the owner, and what their customer sees.
 */
export const SECTORS = [
  { name: "Neobanks", line: "A bank app for everyday people.", steps: ["Sign in and identity checks", "Accounts in each customer’s name", "Naira and dollar cards", "Customer support by voice and chat"], you: "Six people stopped at the identity step today. A reminder is ready.", act: "Send it", did: "Sent", title: "Money received", note: "Ada Okafor", amount: "+ ₦185,000", plus: true },
  { name: "Crypto apps", line: "A crypto app that works with naira.", steps: ["Sign in and identity checks", "A naira account to pay in", "Buy, hold and send crypto", "Customer support by voice and chat"], you: "Buying doubled this week. A note to customers who have not tried it is ready.", act: "Send it", did: "Sent", title: "Crypto bought", note: "USDT", amount: "+ 30.00 USDT", plus: true },
  { name: "Dollar cards", line: "Dollar cards for people who pay abroad.", steps: ["Sign in and identity checks", "A naira account to fund from", "Dollar cards and accounts", "Customer support by voice and chat"], you: "Nine cards ran empty today. Each customer was offered a top up.", act: "Got it", did: "Noted", title: "Dollar card", note: "Design tools", amount: "− $24.00", plus: false },
  { name: "Remittance", line: "Let people receive dollars and spend naira.", steps: ["Sign in and identity checks", "A dollar account for each customer", "Withdrawals to any Nigerian bank", "Customer support by voice and chat"], you: "Three dollar payments arrived overnight. Each customer has been told.", act: "Got it", did: "Noted", title: "Dollars received", note: "From a client abroad", amount: "+ $850.00", plus: true },
  { name: "Marketplaces", line: "Pay my sellers the moment they sell.", steps: ["Seller identity checks", "A wallet for every seller", "Earnings sent to any bank", "Support for sellers, built in"], you: "Friday payouts are lined up for 214 sellers.", act: "Approve", did: "Approved", title: "Sent to bank", note: "Seller earnings", amount: "− ₦62,400", plus: false },
  { name: "Payroll", line: "Salaries that land ready to spend.", steps: ["Staff identity checks", "An account for every employee", "Cards, bills and transfers", "Support for staff, built in"], you: "March salaries are ready for 86 staff. Two accounts need a second look.", act: "Review", did: "Opened for you", title: "Salary received", note: "March pay", amount: "+ ₦185,000", plus: true },
  { name: "Accounting", line: "Let my clients get paid inside my product.", steps: ["Identity checks", "An account to collect payments", "Money sent on to any bank", "Customer support by voice and chat"], you: "Four invoices were paid today. Each one is matched to its client.", act: "Got it", did: "Noted", title: "Invoice paid", note: "Okonkwo Supplies", amount: "+ ₦480,000", plus: true },
  { name: "Schools", line: "Collect fees without chasing parents.", steps: ["Identity checks", "An account number for every student", "Fees matched to the right child", "Support for parents, built in"], you: "Term fees are due on Monday. 38 parents have not paid. A reminder is ready.", act: "Send it", did: "Sent", title: "Fees paid", note: "Chidera, second term", amount: "+ ₦120,000", plus: true },
  { name: "Businesses", line: "Add money to what I already run.", steps: ["Customer identity checks", "Accounts and payments", "Airtime and bills", "Customer support by voice and chat"], you: "Customers paid you 52 times today. Your earnings are ready to cash out.", act: "Cash out", did: "On its way", title: "Payment received", note: "Customer payment", amount: "+ ₦15,000", plus: true },
  { name: "Your idea", line: "Something nobody has built yet.", steps: ["Sign in and identity checks", "Accounts and transfers", "Cards, crypto and bills", "Customer support by voice and chat"], you: "Tell it what changed in the business. It takes it from there.", act: "Talk", did: "Listening", title: "Account opened", note: "Ready to receive", amount: "₦0.00", plus: true },
] as const;

/** The three moments of every example, and how long each stays up while it plays. */
export const BEATS = ["You say", "It sets up", "It runs"] as const;
const BEAT_MS = [2600, 3400, 5600] as const;
/** While playing, the owner's yes is shown as a tap, a little after the result appears. */
const TAP_MS = 2300;
const PRESS_MS = 2900;

/** The turn that brings sector `to` to the front by the shortest spin from `turn`. */
export function nearestTurn(turn: number, to: number, count: number): number {
  const at = ((turn % count) + count) % count;
  let by = to - at;
  if (by > count / 2) by -= count;
  if (by < -count / 2) by += count;
  return turn + by;
}

/** The picture that goes with a part, read from its wording. */
export function partIcon(step: string): LucideIcon {
  const s = step.toLowerCase();
  if (s.includes("identity")) return ScanFace;
  if (s.includes("support")) return Headset;
  if (s.includes("crypto")) return Bitcoin;
  if (s.includes("card")) return CreditCard;
  if (s.includes("dollar")) return DollarSign;
  if (s.includes("airtime")) return Zap;
  if (s.includes("fees")) return ListChecks;
  if (s.includes("wallet")) return Wallet;
  if (s.includes("bank")) return Send;
  return Landmark;
}

/** Loop plays every example in turn, once plays the chosen one through and rests on its result. */
type Auto = "loop" | "once" | "off";

export function Sectors() {
  // Watches the panel, not the whole section: on a phone the section is taller than the screen.
  const box = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState(0);
  const [beat, setBeat] = useState(0);
  const [auto, setAuto] = useState<Auto>("off");
  const [seen, setSeen] = useState(false);
  const [tap, setTap] = useState(false);
  const [yes, setYes] = useState(false);
  const count = SECTORS.length;
  const active = ((turn % count) + count) % count;
  const sector = SECTORS[active] ?? SECTORS[0];
  const running = auto !== "off" && seen;

  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setBeat(2);
    else setAuto("loop");
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: .25 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => {
      if (beat < BEATS.length - 1) setBeat(beat + 1);
      else if (auto === "loop") { setBeat(0); setTurn(t => t + 1); }
      else setAuto("off");
    }, BEAT_MS[beat] ?? 3000);
    return () => clearTimeout(id);
  }, [running, auto, beat, turn]);
  // A new example starts unanswered.
  useEffect(() => { setYes(false); setTap(false); }, [turn]);
  useEffect(() => {
    if (!running || beat !== 2 || yes) return;
    const a = setTimeout(() => setTap(true), TAP_MS);
    const b = setTimeout(() => { setTap(false); setYes(true); }, PRESS_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [running, beat, yes, turn]);

  function choose(i: number) {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTurn(t => nearestTurn(t, i, count));
    setBeat(still ? 2 : 0);
    setAuto(still ? "off" : "once");
  }
  function toggle() {
    if (auto !== "off") { setAuto("off"); return; }
    if (beat === BEATS.length - 1) { setBeat(0); setTurn(t => t + 1); }
    setAuto("loop");
  }

  return <div className="q-for">
    <div className="q-wheel" style={{ "--q-turn": turn, "--q-a": `${360 / count}deg`, "--q-k": 0.5 / Math.tan(Math.PI / count) } as React.CSSProperties}>
      <div className="q-wheel-drum">
        {SECTORS.map((x, i) => <button key={x.name} type="button" style={{ "--q-i": i } as React.CSSProperties} data-on={i === active} aria-pressed={i === active} tabIndex={Math.min((i - active + count) % count, (active - i + count) % count) > 1 ? -1 : 0} onClick={() => choose(i)}>{x.name}</button>)}
      </div>
    </div>
    <div className="q-built q-stage" ref={box} data-live={seen}>
      <div className="q-beats" role="group" aria-label="The three moments">
        {BEATS.map((x, i) => <button key={x} type="button" aria-pressed={i === beat} data-past={i < beat} onClick={() => { setAuto("off"); setBeat(i); }}>
          <i aria-hidden="true"><b key={`${turn}-${beat}-${running}`} data-running={running && i === beat} style={{ animationDuration: `${BEAT_MS[i] ?? 3000}ms` }}/></i>{x}
        </button>)}
      </div>
      <div className="q-scene" key={active}>
        <div data-on={beat === 0} inert={beat !== 0}>
          <div className="q-say q-glass">
            <p aria-label={sector.line}>{sector.line.split(" ").map((w, i) => <span key={i} aria-hidden="true" style={{ "--q-w": i } as React.CSSProperties}>{w}</span>)}</p>
            <div className="q-say-row" aria-hidden="true"><span><Mic size={17}/></span><span><ArrowUp size={18} strokeWidth={2.6}/></span></div>
          </div>
          <p className="q-scene-hint">One sentence is the whole brief.</p>
        </div>
        <div data-on={beat === 1} inert={beat !== 1}>
          <ul className="q-parts">
            {sector.steps.map((step, i) => { const Icon = partIcon(step); return <li key={step} className="q-glass" style={{ "--q-i": i } as React.CSSProperties}><i aria-hidden="true"><Icon size={18}/></i>{step}<b aria-hidden="true"/></li>; })}
          </ul>
          <p className="q-scene-hint">Each part switches on for you.</p>
        </div>
        <div data-on={beat === 2} inert={beat !== 2}>
          <div className="q-run-card q-glass">
            <small>It brings you</small>
            <p>{sector.you}</p>
            <button type="button" className="q-run-act" data-tap={tap} data-done={yes} onClick={() => { setTap(false); setYes(true); }}>{yes ? <><Check size={16} strokeWidth={3}/> {sector.did}</> : sector.act}</button>
          </div>
          <p className="q-scene-hint q-scene-cap">Your customer sees</p>
          <div className="q-note q-glass">
            <b aria-hidden="true">Qtr</b>
            <span><strong>{sector.title}</strong><small>{sector.note}</small></span>
            <em>{sector.amount}</em>
          </div>
        </div>
      </div>
      <div className="q-for-foot">
        <span>Example {String(active + 1).padStart(2, "0")} of {count}</span>
        <button type="button" className="q-demo-toggle" onClick={toggle}>{auto !== "off" ? <Pause size={16}/> : <Play size={16}/>} {auto !== "off" ? "Pause" : "Play"}</button>
      </div>
    </div>
    <div className="q-for-go">
      <Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link>
      <a href="#prompt" className="q-text-link">Already have an app? Get the prompt <ArrowRight size={18}/></a>
    </div>
  </div>;
}
