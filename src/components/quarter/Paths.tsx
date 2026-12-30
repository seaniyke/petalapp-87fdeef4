import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Check, Lock } from "lucide-react";

const WAYS = [
  { id: "launch", tab: "Launch", title: "Launch a ready-made app", text: "Launch a complete financial app under your brand. Choose your services, test the customer experience in sandbox mode and apply for live activation." },
  { id: "build", tab: "Build", title: "Build a custom financial product", text: "Develop a financial product around your business model. Shape the customer experience with your business intelligence, approve the brief and bring it to market with Quarter’s financial services." },
  { id: "embed", tab: "Embed", title: "Embed services into your existing product", text: "Add accounts, payments, cards, crypto or rewards to your existing software, app or marketplace. Your team connects the services while you retain control of your product." },
] as const;
type Way = (typeof WAYS)[number]["id"];

function Art({ way }: { way: Way }) {
  if (way === "launch") return <div className="q-way-art" data-way="launch" aria-hidden="true">
    <div className="q-art-bar"><Lock size={11} strokeWidth={2.4}/> app.yourbusiness.com</div>
    <div className="q-art-brand"><b>YB</b><span>Your business<small>Your financial app</small></span></div>
    <div className="q-art-live"><div className="q-art-live-track">
      {["Payment received|₦250,000", "Airtime bought|₦5,000", "Card payment|₦45,000", "Payment received|₦250,000"].map((row, i) => <div key={i}><span><Check size={12}/>{row.split("|")[0]}</span><strong>{row.split("|")[1]}</strong></div>)}
    </div></div>
    <div className="q-art-tiles">{["Accounts", "Cards", "Crypto", "Help"].map((x, i) => <span key={x} style={{ "--i": i } as CSSProperties}>{x}</span>)}</div>
  </div>;
  if (way === "build") return <div className="q-way-art" data-way="build" aria-hidden="true">
    <p className="q-art-say"><span>A savings app for market traders</span></p>
    <ul className="q-art-list">{["Identity checks", "Accounts", "Payments", "Cards"].map((x, i) => <li key={x} style={{ "--i": i } as CSSProperties}><Check size={13} strokeWidth={3}/>{x}</li>)}</ul>
  </div>;
  return <div className="q-way-art" data-way="embed" aria-hidden="true">
    <div className="q-art-bar"><Lock size={11} strokeWidth={2.4}/> yourwebsite.com</div>
    <div className="q-art-host"><span>Your existing product</span><div className="q-art-page"><i/><i/></div>
      <div className="q-art-services"><div className="q-art-services-head"><b>Qtr</b><span>Financial services</span></div>
        <div className="q-art-service-grid">{["Accounts", "Payments", "Bills", "Cards", "Crypto", "Help"].map((x, i) => <span key={x} style={{ "--i": i } as CSSProperties}>{x}</span>)}</div>
      </div>
    </div>
  </div>;
}

/** The three ways in as one switcher: three words, one stage. It moves on by itself until someone chooses. */
export function Paths({ initial = "launch", locked = false }: { initial?: Way; locked?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(() => Math.max(0, WAYS.findIndex(w => w.id === initial)));
  const [auto, setAuto] = useState(false);
  const [seen, setSeen] = useState(false);
  const way = WAYS[at] ?? WAYS[0];
  useEffect(() => {
    setAuto(!locked && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const observer = new IntersectionObserver(([entry]) => setSeen(Boolean(entry?.isIntersecting)), { threshold: .35 });
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, [locked]);
  return <div className="q-ways" ref={box} data-playing={auto && seen}>
    {!locked && <div className="q-ways-tabs" role="tablist" aria-label="Ways to start">
      {WAYS.map((w, i) => <button key={w.id} type="button" role="tab" aria-selected={i === at} onClick={() => { setAuto(false); setAt(i); }}>
        {w.tab}<i aria-hidden="true" onAnimationEnd={() => setAt((i + 1) % WAYS.length)}/>
      </button>)}
    </div>}
    <div className="q-way" role="tabpanel" aria-label={way.tab} key={way.id}>
      <div className="q-way-copy">
        <h3>{way.title}</h3>
        <p>{way.text}</p>
        {way.id === "launch" && <Link to="/launch" className="q-text-link">Explore Launch <ArrowUpRight size={18}/></Link>}
        {way.id === "build" && <Link to="/build" className="q-text-link">Explore Build <ArrowUpRight size={18}/></Link>}
        {way.id === "embed" && <Link to={locked ? "/dashboard/install" : "/embed-services"} className="q-text-link">{locked ? "Add financial services" : "Explore Embed"} <ArrowUpRight size={18}/></Link>}
      </div>
      <Art way={way.id}/>
    </div>
  </div>;
}
