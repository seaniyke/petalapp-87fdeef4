import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Check } from "lucide-react";
import { keepIdea } from "@/lib/quarter-idea";
import { COLLECT_IDEA } from "@/lib/quarter-plan";

/** The three moments of a payment taken through a link: paid, shared out, paid on. */
export const PAID_STEPS = [
  { name: "They pay", title: "Your customer pays by bank transfer.", detail: "Your customer opens it and pays by bank transfer. No app to download and no card machine." },
  { name: "It is shared", title: "Split the payment using your rules.", detail: "You decide who gets what before anyone pays. Quarter does the sums on each payment." },
  { name: "Everyone is paid", title: "Pay each seller to their bank account.", detail: "Each share is held for a day unless you choose otherwise, then paid out. A refund goes back to the person who paid." },
] as const;
const STEP_MS = 4800;
const SIZE = 21;

/** A drawn code for the picture: three corner squares and a fixed scatter. It opens nothing. */
function cells(): boolean[] {
  const corner = (r: number, c: number) => {
    const edge = r === 0 || r === 6 || c === 0 || c === 6, core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
    return edge || core;
  };
  const out: boolean[] = [];
  for (let r = 0; r < SIZE; r += 1) for (let c = 0; c < SIZE; c += 1) {
    if (r < 7 && c < 7) out.push(corner(r, c));
    else if (r < 7 && c >= SIZE - 7) out.push(corner(r, c - (SIZE - 7)));
    else if (r >= SIZE - 7 && c < 7) out.push(corner(r - (SIZE - 7), c));
    else if ((r === 7 && c < 8) || (c === 7 && r < 8) || (r === 7 && c > SIZE - 9) || (c === 7 && r > SIZE - 9) || (r === SIZE - 8 && c < 8) || (c === SIZE - 8 && r < 8)) out.push(false);
    else out.push(((r * 31 + c * 17 + r * c * 7) % 11) < 5);
  }
  return out;
}
const CODE = cells();

/** An animated picture of how a business gets paid through Quarter. An explanation, never a live payment. */
export function GetPaid() {
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const running = playing && seen;
  const now = PAID_STEPS[step] ?? PAID_STEPS[0];
  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => { setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: .3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setStep((s) => (s + 1) % PAID_STEPS.length), STEP_MS);
    return () => clearTimeout(id);
  }, [running, step]);
  function start() { keepIdea(COLLECT_IDEA); void navigate({ to: "/dashboard" }); }

  return <section className="q-band q-paper q-paid" id="paid" aria-labelledby="q-paid-title"><div className="q-wrap q-run">
    <div>
      <p className="q-paid-eyebrow">Payment links, QR codes and Quarter Connect</p>
      <h2 id="q-paid-title">Get paid.<br/>Share every sale.</h2>
      <p className="q-lead">Let customers pay from anywhere with a branded payment link or QR code. Collect each payment for your business and automatically share it with your sellers. You decide who receives what and when it is paid out.</p>
    </div>
    <div className="q-paid-preview"><div className="q-paid-stage q-stage" ref={box} data-live={seen}>
      <div className="q-beats" role="group" aria-label="How a payment moves">
        {PAID_STEPS.map((x, i) => <button key={x.name} type="button" aria-pressed={i === step} data-past={i < step} onClick={() => { setPlaying(false); setStep(i); }}>
          <i aria-hidden="true"><b key={`${step}-${running}`} data-running={running && i === step} style={{ animationDuration: `${STEP_MS}ms` }}/></i>{x.name}
        </button>)}
      </div>
      <div className="q-paid-scene" key={step}>
        {step === 0 && <div className="q-paid-check q-glass">
          <div className="q-paid-who"><b>TK</b><span><small>You are paying</small>Tola’s Kitchen</span></div>
          <div className="q-paid-row">
            <span><small>Party tray of jollof</small><strong>₦20,000</strong></span>
            <i className="q-paid-code">{CODE.map((on, i) => <u key={i} data-on={on}/>)}</i>
          </div>
          <button type="button" className="q-paid-btn" onClick={() => { setStep(1); setPlaying(false); }}>Pay by bank transfer</button>
        </div>}
        {step === 1 && <div className="q-paid-split">
          <div className="q-paid-total q-glass"><small>Payment received</small><strong>₦20,000</strong></div>
          <div className="q-paid-shares">
            <div className="q-glass" style={{ "--q-i": 0 } as React.CSSProperties}><span><small>The seller</small>Tola’s Kitchen</span><em>85%</em><i style={{ "--q-v": 85 } as React.CSSProperties}/></div>
            <div className="q-glass" style={{ "--q-i": 1 } as React.CSSProperties}><span><small>You</small>Your platform</span><em>15%</em><i style={{ "--q-v": 15 } as React.CSSProperties}/></div>
          </div>
          <button type="button" className="q-paid-btn" onClick={() => { setStep(2); setPlaying(false); }}>See everyone paid</button>
        </div>}
        {step === 2 && <div className="q-paid-outs">
          <div className="q-glass" style={{ "--q-i": 0 } as React.CSSProperties}><b><Check size={16} strokeWidth={3}/></b><span><small>Tola’s Kitchen</small>Sent to the seller’s bank</span></div>
          <div className="q-glass" style={{ "--q-i": 1 } as React.CSSProperties}><b><Check size={16} strokeWidth={3}/></b><span><small>Your platform</small>Ready to cash out</span></div>
          <div className="q-glass" style={{ "--q-i": 2 } as React.CSSProperties}><b><Check size={16} strokeWidth={3}/></b><span><small>Your business</small>Notified when it arrived</span></div>
        </div>}
      </div>
      {step === 2 && <button type="button" className="q-paid-replay" onClick={() => { setStep(0); setPlaying(false); }}>Try again</button>}
      <div className="q-paid-caption" aria-live={playing ? "off" : "polite"}><strong>{now.title}</strong><p>{now.detail}</p></div>
    </div>
    <button type="button" className="q-button q-button-ink q-paid-go" onClick={start}>Explore payments <ArrowUpRight size={20}/></button>
    </div>
  </div></section>;
}
