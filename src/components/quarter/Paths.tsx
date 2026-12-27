import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Check, Lock } from "lucide-react";

const WAYS = [
  { id: "launch", tab: "Launch", title: "Go live with the ready made app.", text: "Your name, your colours and your domain. Accounts, payments and customer help already work." },
  { id: "build", tab: "Build", title: "Describe it. Quarter builds it.", text: "Tell Quarter your idea and get a product with the financial services it needs connected." },
  { id: "embed", tab: "Embed", title: "Add it to what you already run.", text: "Put accounts, payments, bills, cards or crypto inside your website or app, without starting again." },
] as const;
type Way = (typeof WAYS)[number]["id"];

function Art({ way }: { way: Way }) {
  if (way === "launch") return <div className="q-way-art" data-way="launch" aria-hidden="true">
    <div className="q-art-bar"><Lock size={11} strokeWidth={2.4}/> app.yourbusiness.com</div>
    <div className="q-art-brand"><b>YB</b><span>Your business</span></div>
    <div className="q-art-tiles">{["Accounts", "Payments", "Cards", "Help"].map((x, i) => <span key={x} style={{ "--i": i } as CSSProperties}>{x}</span>)}</div>
  </div>;
  if (way === "build") return <div className="q-way-art" data-way="build" aria-hidden="true">
    <p className="q-art-say"><span>A savings app for market traders</span></p>
    <ul className="q-art-list">{["Identity checks", "Accounts", "Payments", "Cards"].map((x, i) => <li key={x} style={{ "--i": i } as CSSProperties}><Check size={13} strokeWidth={3}/>{x}</li>)}</ul>
  </div>;
  return <div className="q-way-art" data-way="embed" aria-hidden="true">
    <div className="q-art-bar"><Lock size={11} strokeWidth={2.4}/> yourwebsite.com</div>
    <div className="q-art-page"><i/><i/><i/></div>
    <div className="q-art-slot"><b>Qtr</b><span>Pay by transfer</span><ArrowUpRight size={16}/></div>
  </div>;
}

/** The three ways in as one switcher: three words, one stage. It moves on by itself until someone chooses. */
export function Paths() {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(false);
  const [seen, setSeen] = useState(false);
  const way = WAYS[at] ?? WAYS[0];
  useEffect(() => {
    setAuto(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const observer = new IntersectionObserver(([entry]) => setSeen(Boolean(entry?.isIntersecting)), { threshold: .35 });
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  return <div className="q-ways" ref={box} data-playing={auto && seen}>
    <div className="q-ways-tabs" role="tablist" aria-label="Ways to start">
      {WAYS.map((w, i) => <button key={w.id} type="button" role="tab" aria-selected={i === at} onClick={() => { setAuto(false); setAt(i); }}>
        {w.tab}<i aria-hidden="true" onAnimationEnd={() => setAt((i + 1) % WAYS.length)}/>
      </button>)}
    </div>
    <div className="q-way" role="tabpanel" aria-label={way.tab} key={way.id}>
      <div className="q-way-copy">
        <h3>{way.title}</h3>
        <p>{way.text}</p>
        {way.id === "launch" && <Link to="/dashboard" className="q-text-link">Explore the app <ArrowUpRight size={18}/></Link>}
        {way.id === "build" && <a href="#q-idea" className="q-text-link">Describe your idea <ArrowUpRight size={18}/></a>}
        {way.id === "embed" && <Link to="/dashboard/install" className="q-text-link">Add financial services <ArrowUpRight size={18}/></Link>}
      </div>
      <Art way={way.id}/>
    </div>
  </div>;
}
