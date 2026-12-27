import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CreditCard, QrCode, Bitcoin, Zap } from "lucide-react";

// These are illustrative dashboard figures, never prices or projected customer returns.
const SOURCES = [
  { name: "Cards", description: "Your added fee", amount: 4800, Icon: CreditCard },
  { name: "Payment links", description: "Your share of each sale", amount: 9200, Icon: QrCode },
  { name: "Crypto", description: "Your exchange fee", amount: 3600, Icon: Bitcoin },
  { name: "Airtime and data", description: "Shared commission", amount: 800, Icon: Zap },
] as const;
const ACTIVITY = [25, 50, 75, 100] as const;
const TOTAL = SOURCES.reduce((sum, source) => sum + source.amount, 0);
const MONEY = new Intl.NumberFormat("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A damped spring, with frame time bounded after a tab has been in the background. */
function useMoneySpring(target: number, reduced: boolean) {
  const [value, setValue] = useState(target);
  const position = useRef(target), velocity = useRef(0);
  useEffect(() => {
    if (reduced) { position.current = target; velocity.current = 0; setValue(target); return; }
    let frame = 0, last = 0;
    function tick(now: number) {
      const dt = last ? Math.min((now - last) / 1000, .032) : 1 / 60;
      last = now;
      velocity.current += ((target - position.current) * 110 - velocity.current * 21) * dt;
      position.current += velocity.current * dt;
      if (Math.abs(target - position.current) < .1 && Math.abs(velocity.current) < .1) {
        position.current = target; velocity.current = 0; setValue(target); return;
      }
      setValue(position.current);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, reduced]);
  return value;
}

/** A tactile earnings illustration; choosing an activity level stops automatic playback. */
export function Desk() {
  const box = useRef<HTMLDivElement>(null);
  const [activity, setActivity] = useState(50);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const [reduced, setReduced] = useState(true);
  const earned = useMoneySpring(TOTAL * activity / 100, reduced);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { setReduced(motion.matches); setPlaying(!motion.matches); };
    update(); motion.addEventListener("change", update);
    const observer = new IntersectionObserver(([entry]) => setSeen(Boolean(entry?.isIntersecting)), { threshold: .25 });
    if (box.current) observer.observe(box.current);
    return () => { observer.disconnect(); motion.removeEventListener("change", update); };
  }, []);
  useEffect(() => {
    if (!playing || !seen || reduced) return;
    const id = window.setTimeout(() => setActivity(a => a >= 100 ? 25 : Math.min(100, (Math.floor(a / 25) + 1) * 25)), 5200);
    return () => window.clearTimeout(id);
  }, [activity, playing, seen, reduced]);
  function choose(value: number) { setPlaying(false); setActivity(value); }
  function lean(e: React.PointerEvent<HTMLDivElement>) {
    if (reduced || e.pointerType !== "mouse") return;
    const bounds = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--revenue-x", `${((e.clientX - bounds.left) / bounds.width - .5) * 2}deg`);
    e.currentTarget.style.setProperty("--revenue-y", `${((e.clientY - bounds.top) / bounds.height - .5) * -2}deg`);
  }
  function rest() { box.current?.style.setProperty("--revenue-x", "0deg"); box.current?.style.setProperty("--revenue-y", "0deg"); }
  return <div className="q-revenue" ref={box} onPointerMove={lean} onPointerLeave={rest} data-playing={playing && seen}>
    <div className="q-revenue-top"><span><b>Qtr</b> Your business</span><span>Earnings overview <ArrowUpRight size={17}/></span></div>
    <div className="q-revenue-body">
      <div className="q-revenue-main">
        <p className="q-revenue-caption">Example earnings</p>
        <div className="q-revenue-amount" data-testid="example-earnings"><span>₦</span>{MONEY.format(earned)}</div>
        <p className="q-revenue-note">From the services your customers use.</p>
        <div className="q-revenue-track" role="img" aria-label="Illustration of earnings from cards, payments, crypto and shared commission">
          {SOURCES.map(source => <span key={source.name} style={{ flexGrow: source.amount, "--revenue-fill": activity / 100 } as CSSProperties}/>)}
        </div>
        <div className="q-revenue-key"><span><i/> Your fees and shares</span><span><i/> Shared commission</span></div>
        <div className="q-revenue-control">
          <div><label htmlFor="revenue-activity">Explore customer activity</label><output htmlFor="revenue-activity">{activity} payments</output></div>
          <input id="revenue-activity" type="range" min="25" max="100" step="1" value={activity} onChange={e => choose(Number(e.target.value))}/>
          <div className="q-revenue-levels" role="group" aria-label="Choose an earnings example">{ACTIVITY.map(value => <button key={value} type="button" aria-pressed={activity === value} onClick={() => choose(value)}>{value} payments</button>)}</div>
        </div>
      </div>
      <div className="q-revenue-ledger">
        <div className="q-revenue-ledger-head"><span>Where you earn</span><span>Your earnings</span></div>
        {SOURCES.map((source, i) => <div className="q-revenue-entry" key={source.name} style={{ "--revenue-i": i } as CSSProperties}>
          <i><source.Icon size={20} strokeWidth={1.5}/></i><span><strong>{source.name}</strong><small>{source.description}</small></span><b>₦{MONEY.format(source.amount * earned / TOTAL)}</b>
        </div>)}
        <div className="q-revenue-bank"><span>Your earnings.<br/><strong>Your bank account.</strong></span><Link to="/dashboard" aria-label="See earnings in your dashboard"><ArrowUpRight size={24}/></Link></div>
      </div>
    </div>
    <div className="q-revenue-foot"><span>Illustrative figures, not an earnings forecast.</span><span>{playing ? "Choose an example to explore" : "Your example"}</span></div>
  </div>;
}
