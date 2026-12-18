import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, Pause, Play } from "lucide-react";

/**
 * Who Quarter is for, and how it comes together for each one. Every entry is an example: what the owner
 * said, the parts that get set up, what the helper then brings the owner, and what their customer sees.
 */
export const SECTORS = [
  { name: "Neobanks", line: "A bank app for everyday people.", steps: ["Sign in and identity checks", "Accounts in each customer’s name", "Naira and dollar cards", "Customer support by voice and chat"], you: "Six people stopped at the identity step today. A reminder is ready.", act: "Send it", title: "Money received", note: "Ada Okafor", amount: "+ ₦185,000", plus: true },
  { name: "Crypto apps", line: "A crypto app that works with naira.", steps: ["Sign in and identity checks", "A naira account to pay in", "Buy, hold and send crypto", "Customer support by voice and chat"], you: "Buying doubled this week. A note to customers who have not tried it is ready.", act: "Send it", title: "Crypto bought", note: "USDT", amount: "+ 30.00 USDT", plus: true },
  { name: "Dollar cards", line: "Dollar cards for people who pay abroad.", steps: ["Sign in and identity checks", "A naira account to fund from", "Dollar cards and accounts", "Customer support by voice and chat"], you: "Nine cards ran empty today. Each customer was offered a top up.", act: "Got it", title: "Dollar card", note: "Design tools", amount: "− $24.00", plus: false },
  { name: "Remittance", line: "Let people receive dollars and spend naira.", steps: ["Sign in and identity checks", "A dollar account for each customer", "Withdrawals to any Nigerian bank", "Customer support by voice and chat"], you: "Three dollar payments arrived overnight. Each customer has been told.", act: "Got it", title: "Dollars received", note: "From a client abroad", amount: "+ $850.00", plus: true },
  { name: "Marketplaces", line: "Pay my sellers the moment they sell.", steps: ["Seller identity checks", "A wallet for every seller", "Earnings sent to any bank", "Support for sellers, built in"], you: "Friday payouts are lined up for 214 sellers.", act: "Approve", title: "Sent to bank", note: "Seller earnings", amount: "− ₦62,400", plus: false },
  { name: "Payroll", line: "Salaries that land ready to spend.", steps: ["Staff identity checks", "An account for every employee", "Cards, bills and transfers", "Support for staff, built in"], you: "March salaries are ready for 86 staff. Two accounts need a second look.", act: "Review", title: "Salary received", note: "March pay", amount: "+ ₦185,000", plus: true },
  { name: "Accounting", line: "Let my clients get paid inside my product.", steps: ["Identity checks", "An account to collect payments", "Money sent on to any bank", "Customer support by voice and chat"], you: "Four invoices were paid today. Each one is matched to its client.", act: "Got it", title: "Invoice paid", note: "Okonkwo Supplies", amount: "+ ₦480,000", plus: true },
  { name: "Schools", line: "Collect fees without chasing parents.", steps: ["Identity checks", "An account number for every student", "Fees matched to the right child", "Support for parents, built in"], you: "Term fees are due on Monday. 38 parents have not paid. A reminder is ready.", act: "Send it", title: "Fees paid", note: "Chidera, second term", amount: "+ ₦120,000", plus: true },
  { name: "Businesses", line: "Add money to what I already run.", steps: ["Customer identity checks", "Accounts and payments", "Airtime and bills", "Customer support by voice and chat"], you: "Customers paid you 52 times today. Your earnings are ready to cash out.", act: "Cash out", title: "Payment received", note: "Customer payment", amount: "+ ₦15,000", plus: true },
  { name: "Your idea", line: "Something nobody has built yet.", steps: ["Sign in and identity checks", "Accounts and transfers", "Cards, crypto and bills", "Customer support by voice and chat"], you: "Tell it what changed in the business. It takes it from there.", act: "Talk", title: "Account opened", note: "Ready to receive", amount: "₦0.00", plus: true },
] as const;

/** Long enough for every part to tick and the result to land before the next one. */
const STEP_MS = 7200;
const FIRST_TICK_MS = 450;
const TICK_GAP_MS = 380;

/** The turn that brings sector `to` to the front by the shortest spin from `turn`. */
export function nearestTurn(turn: number, to: number, count: number): number {
  const at = ((turn % count) + count) % count;
  let by = to - at;
  if (by > count / 2) by -= count;
  if (by < -count / 2) by += count;
  return turn + by;
}

export function Sectors() {
  // Watches the panel, not the whole section: on a phone the section is taller than the screen.
  const box = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const count = SECTORS.length;
  const active = ((turn % count) + count) % count;
  const sector = SECTORS[active] ?? SECTORS[0];
  const done = FIRST_TICK_MS + sector.steps.length * TICK_GAP_MS;

  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => { setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: .25 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !seen) return;
    const id = setInterval(() => setTurn(t => t + 1), STEP_MS);
    return () => clearInterval(id);
  }, [playing, seen]);

  return <div className="q-for">
    <div className="q-wheel" style={{ "--q-turn": turn, "--q-a": `${360 / count}deg`, "--q-k": 0.5 / Math.tan(Math.PI / count) } as React.CSSProperties}>
      <div className="q-wheel-drum">
        {SECTORS.map((x, i) => <button key={x.name} type="button" style={{ "--q-i": i } as React.CSSProperties} data-on={i === active} aria-pressed={i === active} tabIndex={Math.min((i - active + count) % count, (active - i + count) % count) > 1 ? -1 : 0} onClick={() => { setPlaying(false); setTurn(t => nearestTurn(t, i, count)); }}>{x.name}</button>)}
      </div>
    </div>
    <div className="q-built q-dark" ref={box} data-live={seen} style={{ "--q-done": done } as React.CSSProperties}>
      <div className="q-built-top">
        <span className="q-built-state" key={`state-${active}`}><span>Setting up</span><span>Ready for customers</span></span>
        <span>{String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}</span>
      </div>
      <div className="q-built-bar" aria-hidden="true"><i key={`bar-${active}`}/></div>
      <p className="q-built-said" key={`line-${active}`}>“{sector.line}”</p>
      <ul className="q-built-list" key={`list-${active}`}>
        {sector.steps.map((step, i) => <li key={step} style={{ "--q-d": FIRST_TICK_MS + i * TICK_GAP_MS } as React.CSSProperties}><i aria-hidden="true"><Check size={15} strokeWidth={3.2}/></i>{step}</li>)}
      </ul>
      <div className="q-for-you" key={`you-${active}`}>
        <span><small>It brings you</small>{sector.you}</span>
        <b>{sector.act}</b>
      </div>
      <p className="q-for-cap" key={`cap-${active}`}>Your customer sees</p>
      <div className="q-for-note" key={`note-${active}`}>
        <b aria-hidden="true">Qtr</b>
        <span><strong>{sector.title}</strong><small>{sector.note}</small></span>
        <em className={sector.plus ? "q-plus-ink" : undefined}>{sector.amount}</em>
      </div>
      <div className="q-for-foot">
        <span>An example</span>
        <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause" : "Play"}</button>
      </div>
    </div>
    <div className="q-for-go">
      <Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link>
      <a href="#prompt" className="q-text-link">Already have an app? Get the prompt <ArrowRight size={18}/></a>
    </div>
  </div>;
}
