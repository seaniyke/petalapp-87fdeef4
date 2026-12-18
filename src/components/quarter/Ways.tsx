import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import { AI_TOOLS } from "./prompt";

/** The two ways in, told the way a person would say them. The pictures are examples, not real businesses. */
const WAYS = [
  {
    tab: "Starting fresh",
    title: "Say it. See it working.",
    text: "Maybe it is an ajo group where no contribution ever goes missing. Maybe a wallet for people paid from abroad, or a bank with your name on it. Tell us in your own words. We build the website and the product, and you see it working before you pay for anything.",
  },
  {
    tab: "Already running",
    title: "Keep your product. Add the money.",
    text: "A clinic, a school, a payroll tool, a marketplace. Your customers get an account number in their own name, then pay, save and get paid without ever leaving you. Copy one prompt into the tool you already build with and it is in.",
  },
] as const;

const d = (ms: number) => ({ "--q-d": ms }) as React.CSSProperties;

/** One section for both ways in. The picture builds itself when it comes into view and again on each switch. */
export function Ways() {
  const stage = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) { setLive(true); observer.disconnect(); } }, { threshold: .3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const way = WAYS[at] ?? WAYS[0];
  return <div className="q-way">
    <div className="q-way-copy">
      <div className="q-segment" role="group" aria-label="Where you are today">{WAYS.map((x, i) => <button key={x.tab} type="button" aria-pressed={i === at} onClick={() => setAt(i)}>{x.tab}</button>)}</div>
      <div className="q-way-text" key={at}>
        <h3>{way.title}</h3>
        <p>{way.text}</p>
        {at === 1 ? <div className="q-tools">{AI_TOOLS.map(x => <span key={x}>{x}</span>)}</div> : null}
        {at === 0
          ? <Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link>
          : <a href="#prompt" className="q-button q-button-ink">Get the prompt <ArrowRight size={20}/></a>}
      </div>
    </div>
    <div className="q-way-stage" ref={stage} data-live={live} aria-hidden="true">
      {at === 0 ? <div className="q-win" key="new">
        <div className="q-win-bar"><span className="q-win-type"><b>yourbrand</b>.com</span></div>
        <div className="q-win-body">
          <strong className="q-pop" style={d(900)}>Save together.<br/>Collect on your turn.</strong>
          <div className="q-win-tile q-pop" style={d(1250)}><small>This month’s pot</small><b>₦480,000</b><span>12 members</span></div>
          <div className="q-win-row q-pop" style={d(1600)}><i>N</i><span>Ngozi paid in</span><em>+ ₦40,000</em></div>
          <div className="q-win-row q-pop" style={d(1850)}><i>T</i><span>Tunde paid in</span><em>+ ₦40,000</em></div>
        </div>
      </div> : <div className="q-win" key="have">
        <div className="q-win-bar"><b>Sunrise Clinic</b></div>
        <div className="q-win-body">
          <div className="q-win-row q-win-row-plain q-pop" style={d(250)}><span>Consultation</span><em>₦15,000</em></div>
          <div className="q-win-tile q-pop" style={d(800)}><small>Pay into your account</small><b>012 345 6789</b><span>Ada Obi</span></div>
          <div className="q-win-row q-pop" style={d(1500)}><i className="q-win-tick"><Check size={15} strokeWidth={3}/></i><span>Paid in seconds</span><em>₦15,000</em></div>
        </div>
      </div>}
    </div>
  </div>;
}
