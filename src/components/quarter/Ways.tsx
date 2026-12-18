import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, ArrowUpRight, BatteryFull, Bell, Bitcoin, Check, Clock, CreditCard, Home, Plus, Send, Signal, Wifi, Zap } from "lucide-react";

/** The two ways in, told the way a person would say them. The pictures are examples, not real businesses. */
const WAYS = [
  {
    tab: "Your own fintech",
    title: "Say it. See it working.",
    text: "A neobank, a crypto app or something entirely yours. Describe the outcome. Get help shaping it, with banking and customer support connected.",
  },
  {
    tab: "Your existing app",
    title: "Keep your product. Add the money.",
    text: "Keep the experience you love. Add accounts, cards, crypto or payments where they belong. Use our ready made bank or connect your own design.",
  },
] as const;

const d = (ms: number) => ({ "--q-d": ms }) as CSSProperties;
const ACTIONS = [["Send", Send], ["Add", Plus], ["Cards", CreditCard], ["Crypto", Bitcoin], ["Bills", Zap]] as const;
const TABS = [["Home", Home], ["Cards", CreditCard], ["Crypto", Bitcoin], ["Activity", Clock]] as const;
const READY = [["Sign in and identity checks", "Customers verified"], ["Accounts and cards", "Naira and dollars"], ["Crypto", "Buy, hold and send"], ["Customer support", "Voice and chat"]] as const;
const STAFF = [["Ada Obi", "Salary", "₦320,000"], ["Tunde Bello", "Salary", "₦280,000"], ["Software", "Dollar card", "$49.00"]] as const;

/** A new fintech putting itself together from one sentence. */
function Made() {
  return <div className="q-make q-demo-compact">
    <p className="q-make-said q-pop" style={d(100)}>“A neobank for traders, with dollar cards and crypto.”</p>
    <div className="q-phone" role="img" aria-label="An example banking app putting itself together: balance, cards, crypto and customer support, each switched on.">
      <div className="q-phone-screen" aria-hidden="true">
        <div className="q-ios-status"><span>9:41</span><i className="q-ios-island"/><span className="q-ios-icons"><Signal size={14} strokeWidth={3}/><Wifi size={14} strokeWidth={3}/><BatteryFull size={18} strokeWidth={2.4}/></span></div>
        <div className="q-app-head q-pop" style={d(700)}><span className="q-phone-brand"><b>YB</b><span><small>Welcome to</small>Your brand</span></span><span className="q-app-bell"><Bell size={16}/></span></div>
        <div className="q-app-balance q-pop" style={d(1100)}>
          <span>Naira balance</span><strong>₦0.00</strong>
          <div className="q-app-pockets"><span><small>Dollar card</small>$0.00</span><span><small>USDT</small>0.00</span></div>
        </div>
        <div className="q-phone-actions q-pop" style={d(1500)}>{ACTIONS.map(([label, Icon]) => <span key={label}><i><Icon size={17}/></i>{label}</span>)}</div>
        <div className="q-app-feed q-pop" style={d(1900)}>
          <h4>Ready for your customers</h4>
          {READY.map(([name, note], i) => <div className="q-app-row q-pop" key={name} style={d(2300 + i * 450)}><i className="q-make-tick"><Check size={15} strokeWidth={3}/></i><span><b>{name}</b><small>{note}</small></span><em>On</em></div>)}
        </div>
        <div className="q-app-tabs">{TABS.map(([label, Icon], i) => <span key={label} data-on={i === 0}><Icon size={19}/>{label}</span>)}</div>
      </div>
    </div>
  </div>;
}

/** A product that already exists, with money added where it belongs. */
function Added() {
  return <div className="q-host" role="img" aria-label="An example payroll product with a wallet added: a company balance, an account number, and salaries paid.">
    <div className="q-host-bar" aria-hidden="true"><b>Payday</b><span>Staff</span><span>Payroll</span><span className="q-host-new q-pop" style={d(300)}>Wallet</span></div>
    <div className="q-host-body" aria-hidden="true">
      <div className="q-host-tile q-pop" style={d(700)}><small>Company wallet</small><strong>₦2,450,000.00</strong><span>Account number 012 345 6789</span></div>
      {STAFF.map(([name, note, amount], i) => <div className="q-host-row q-pop" key={name} style={d(1200 + i * 450)}><i>{name.slice(0, 1)}</i><span><b>{name}</b><small>{note}</small></span><em>{amount}</em></div>)}
      <div className="q-host-done q-pop" style={d(2700)}><i><Check size={15} strokeWidth={3}/></i>Everyone paid in seconds</div>
    </div>
  </div>;
}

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
        {at === 0
          ? <Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link>
          : <a href="#prompt" className="q-button q-button-ink">Get the prompt <ArrowRight size={20}/></a>}
      </div>
    </div>
    <div className="q-way-stage" ref={stage} data-live={live}>
      <div className="q-way-preview" key={at}>{at === 0 ? <Made/> : <Added/>}</div>
    </div>
  </div>;
}
