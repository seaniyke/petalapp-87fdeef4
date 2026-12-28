import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, Bitcoin, Check, CreditCard, DollarSign, Headset, Landmark, ListChecks, Mic, QrCode, ScanFace, Split, Send, Wallet, Zap, type LucideIcon } from "lucide-react";

/**
 * Who Quarter is for, and how it comes together for each one. Every entry is an example: what the owner
 * said, the parts that get set up, what the owner then sees on their dashboard, and what their customer sees.
 */
export const SECTORS = [
  { name: "Marketplaces", line: "Take the payment and pay my sellers their share.", steps: ["Seller identity checks", "Payment links and QR codes", "Every payment shared out for you", "Support for sellers, built in"], you: "214 sellers are due their share on Friday. The payouts are lined up.", act: "Pay them", did: "On its way", title: "Paid to your bank", note: "Your share of 1,200 orders", amount: "+ ₦6,240,000", plus: true },
  { name: "Creator apps", line: "Let my creators sell and get paid in naira.", steps: ["Creator identity checks", "A payment link for every product", "Earnings held, then paid to their bank", "Support for creators, built in"], you: "Creators sold 96 times today. Your cut is ready to cash out.", act: "Cash out", did: "On its way", title: "You made a sale", note: "Creator collection", amount: "+ ₦850,000", plus: true },
  { name: "Schools", line: "Collect fees without chasing parents.", steps: ["Identity checks", "A payment link or QR code for each term", "Fees matched to the right child", "Support for parents, built in"], you: "312 parents have paid this term. 38 have not yet.", act: "See who", did: "Opened for you", title: "Fees paid", note: "Chidera, second term", amount: "+ ₦1,200,000", plus: true },
  { name: "Businesses", line: "Add money to what I already run.", steps: ["Customer identity checks", "Payment links and QR codes", "Airtime and bills", "Customer support by voice and chat"], you: "Customers paid you 52 times today. Your earnings are ready to cash out.", act: "Cash out", did: "On its way", title: "Payment received", note: "Customer payment", amount: "+ ₦1,500,000", plus: true },
  { name: "Accounting", line: "Let my clients get paid inside my product.", steps: ["Identity checks", "A payment link on every invoice", "Money sent on to any bank", "Customer support by voice and chat"], you: "Four invoices were paid today. Each one is matched to its client.", act: "Got it", did: "Noted", title: "Invoice paid", note: "Okonkwo Supplies", amount: "+ ₦4,800,000", plus: true },
  { name: "Payroll", line: "Salaries that land ready to spend.", steps: ["Staff identity checks", "An account for every employee", "Cards, bills and transfers", "Support for staff, built in"], you: "86 staff were paid this morning. Each one has been told.", act: "Got it", did: "Noted", title: "Salary received", note: "March pay", amount: "+ ₦1,850,000", plus: true },
  { name: "Financial apps", line: "An app for everyday spending, payments and transfers.", steps: ["Sign in and identity checks", "Accounts in each customer’s name", "Naira cards, bills and transfers", "Customer support by voice and chat"], you: "42 people opened an account this week. 31 finished their identity check.", act: "See them", did: "Opened for you", title: "Money received", note: "Ada Okafor", amount: "+ ₦1,850,000", plus: true },
  { name: "Crypto apps", line: "A crypto app that works with naira.", steps: ["Sign in and identity checks", "A naira account to pay in", "Buy, hold and send crypto", "Customer support by voice and chat"], you: "Customers exchanged crypto 120 times this week. Your fee on each one is in your earnings.", act: "See earnings", did: "Opened for you", title: "Crypto bought", note: "USDT", amount: "+ 3,000.00 USDT", plus: true },
  { name: "Remittance", line: "Let people receive dollars and spend naira.", steps: ["Sign in and identity checks", "A dollar account for each customer", "Withdrawals to any Nigerian bank", "Customer support by voice and chat"], you: "Three dollar payments arrived overnight. Each customer has been told.", act: "Got it", did: "Noted", title: "Dollars received", note: "From a client abroad", amount: "+ $8,500.00", plus: true },
  { name: "Your idea", line: "Something nobody has built yet.", steps: ["Sign in and identity checks", "Accounts and transfers", "Payments, cards, crypto and bills", "Customer support by voice and chat"], you: "Say what you want to offer next. Switch it on when you are ready.", act: "Talk", did: "Listening", title: "Account opened", note: "Ready to receive", amount: "₦0.00", plus: true },
] as const;

/** The three moments of every example, and how long each stays up while it plays. */
export const BEATS = ["You say", "Quarter builds it", "Intelligence runs it"] as const;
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
  if (s.includes("link") || s.includes("qr")) return QrCode;
  if (s.includes("shared out") || s.includes("held")) return Split;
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
  // The wheel itself: its width decides how large the names may be drawn.
  const wheel = useRef<HTMLDivElement>(null);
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

  /** How far an example sits from the one in front, so the wheel can fade and shrink the rest. */
  function near(i: number): number {
    const away = Math.min(((i - active) + count) % count, ((active - i) + count) % count);
    return Math.min(away, 3);
  }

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
  // The longest name must fit the wheel on every screen: measure it and scale the type down to suit.
  useEffect(() => {
    const el = wheel.current;
    if (!el) return;
    let last = 0;
    const fit = (force = false) => {
      const wide = el.clientWidth;
      if (!wide || (!force && wide === last)) return;
      last = wide;
      el.style.setProperty("--q-fit", "1");
      let widest = 0;
      for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>("button"))) widest = Math.max(widest, b.offsetWidth);
      if (widest > 0) el.style.setProperty("--q-fit", String(Math.min(1, (wide - 8) / widest)));
    };
    fit(true);
    const observer = new ResizeObserver(() => fit());
    observer.observe(el);
    // The names are drawn in Quarter's own font, which arrives after the first paint.
    if (document.fonts) void document.fonts.ready.then(() => fit(true));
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

  return <div className="q-for">
    <div className="q-wheel" ref={wheel} style={{ "--q-turn": turn, "--q-a": `${360 / count}deg`, "--q-k": 0.5 / Math.tan(Math.PI / count) } as React.CSSProperties}>
      <div className="q-wheel-drum">
        {SECTORS.map((x, i) => <button key={x.name} type="button" style={{ "--q-i": i } as React.CSSProperties} data-on={i === active} data-near={near(i)} aria-pressed={i === active} tabIndex={Math.min((i - active + count) % count, (active - i + count) % count) > 1 ? -1 : 0} onClick={() => choose(i)}>{x.name}</button>)}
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
            <small>On your dashboard</small>
            <p>{sector.you}</p>
            <button type="button" className="q-run-act" data-tap={tap} data-done={yes} onClick={() => { setTap(false); setYes(true); }}>{yes ? <><Check size={16} strokeWidth={3}/> {sector.did}</> : sector.act}</button>
          </div>
          <p className="q-scene-hint">Your business intelligence tells you when a payout fails, a payment is late, or something needs your decision.</p>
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
      </div>
    </div>
    <div className="q-for-go">
      <Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link>
    </div>
  </div>;
}
