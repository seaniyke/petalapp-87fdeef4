import { Link, useHydrated } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ArrowDownLeft, ArrowRight, Check, Copy, CreditCard, Globe2, Layers, Plus, Send, Smartphone, Zap } from "lucide-react";

export const QUARTER_TITLE = "Quarter | Your brand. Your bank.";
export const QUARTER_DESCRIPTION = "Launch or embed your own digital bank with Quarter. Banking, cards, crypto and bills in one experience, on your domain or inside your product.";

const PROMPT = `Add Quarter banking to my product using the hosted customer experience.\n\nInclude accounts, transfers, naira and dollar cards, crypto buying and sending, bills and dollar accounts. Keep the experience under my brand.\n\nFirst ask me for my Quarter bank address from the business dashboard. Add a Banking entry to my product using that address. For an authenticated embed, follow the session instructions in Quarter's “Add to your app” screen. Create sessions on my server and never expose my partner key in browser code.\n\nPreserve my existing design and sign-in. Do not invent endpoints, credentials or a banking backend.`;
const VIEWS = ["Overview", "Cards", "Crypto", "Bills"] as const;
type View = typeof VIEWS[number];

function Mark({ className = "" }: { className?: string }) {
  return <svg className={className} width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M2 15A13 13 0 0 1 15 2v13H2Z" fill="currentColor"/><path d="M17 2h13v13H17V2Z" fill="currentColor" opacity=".38"/><path d="M2 17h13v13H2V17Z" fill="var(--q-accent)"/><path d="M17 17h13a13 13 0 0 1-13 13V17Z" fill="currentColor"/></svg>;
}

function Reveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { el.classList.add("q-enter"); observer.disconnect(); }
    }, { threshold: .12 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className={`q-reveal ${className}`}>{children}</div>;
}

function BankStage() {
  const [view, setView] = useState<View>("Overview");
  const [finish, setFinish] = useState("Titanium");
  const hydrated = useHydrated();
  return <div className="q-console" id="experience">
    <div className="q-console-bar"><span><Mark /> YOUR BRAND</span><span className="q-micro">THE CUSTOMER EXPERIENCE</span><span className="q-console-address">banking.yourbrand.com</span></div>
    <div className="q-console-grid">
      <div className="q-treasury"><span className="q-micro">TOTAL BALANCE</span><div className="q-balance">₦184,250<span>.00</span></div><span className="q-balance-note">Everything, in one place.</span>
        <div className={`q-metal-card q-finish-${finish.toLowerCase()}`}><div className="q-card-top"><Mark /><span>YOUR BRAND</span></div><div className="q-chip"/><span className="q-card-number">•••• &nbsp; •••• &nbsp; •••• &nbsp; 8824</span><div className="q-card-bottom"><span>THE EVERYDAY CARD</span><span>12/29</span></div></div>
        <div className="q-finishes" aria-label="Card finish">{["Titanium", "Carbon", "Sand"].map(x => <button key={x} aria-label={`${x} card finish`} aria-pressed={finish === x} onClick={() => setFinish(x)} className={`q-swatch q-swatch-${x.toLowerCase()}`}/>)}<span>{finish}</span></div>
      </div>
      <div className="q-operations"><div className="q-tabs" aria-label="Explore banking features">{VIEWS.map(x => <button key={x} type="button" aria-pressed={view === x} disabled={!hydrated} onClick={() => setView(x)}>{x}</button>)}</div>
        <div key={view} className="q-view">
          {view === "Overview" && <><div className="q-view-heading"><span className="q-micro">GOOD MORNING, ALEX</span><h3>A little more freedom.</h3></div><div className="q-action-row"><span><Send size={18}/>Send</span><span><Plus size={18}/>Add money</span><span><CreditCard size={18}/>Cards</span></div><div className="q-mini-grid"><div><Globe2/><h4>Across currencies.</h4><p>Naira, dollars and crypto. Together.</p></div><div><Zap/><h4>Everyday, sorted.</h4><p>Pay bills without changing apps.</p></div></div></>}
          {view === "Cards" && <><div className="q-view-heading"><span className="q-micro">MADE FOR THE WAY YOU LIVE</span><h3>Your name. On every card.</h3></div><div className="q-currency-card"><CreditCard/><div><h4>Naira card</h4><p>For the everyday.</p></div><span>NGN</span></div><div className="q-currency-card"><Globe2/><div><h4>Dollar card</h4><p>For a world of possibilities.</p></div><span>USD</span></div><p className="q-view-foot">Choose a finish on the left. Make it yours.</p></>}
          {view === "Crypto" && <><div className="q-view-heading"><span className="q-micro">CASH MEETS CRYPTO</span><h3>Buy it. Hold it. Send it.</h3></div><div className="q-coin-row"><b className="q-coin">₮</b><div><h4>USDT</h4><p>Digital dollars</p></div><strong>240.00 <small>USDT</small></strong></div><div className="q-coin-row"><b className="q-coin">₿</b><div><h4>Bitcoin</h4><p>BTC</p></div><strong>0.0024 <small>BTC</small></strong></div><div className="q-crypto-note"><Check size={17}/><p>Buy from your naira balance.<br/>Send to another wallet.</p></div></>}
          {view === "Bills" && <><div className="q-view-heading"><span className="q-micro">LESS LIFE ADMIN</span><h3>The essentials. Handled.</h3></div><div className="q-bill-grid">{["Airtime", "Mobile data", "Electricity", "TV"].map((x, i) => <div key={x}>{i < 2 ? <Smartphone/> : <Zap/>}<h4>{x}</h4></div>)}</div><p className="q-view-foot">Keep life moving, all from your account.</p></>}
        </div>
      </div>
      <div className="q-activity"><span className="q-micro">A DAY IN YOUR ACCOUNT</span>{[{ title: "Money received", sub: "Bank transfer", amount: "+ ₦45,000", incoming: true }, { title: "Dollar card", sub: "Online purchase", amount: "− $12.00", incoming: false }, { title: "USDT bought", sub: "From naira balance", amount: "+ 240 USDT", incoming: true }, { title: "Electricity", sub: "Home, taken care of", amount: "− ₦5,000", incoming: false }].map(x => <div className="q-activity-item" key={x.title}><span className="q-activity-icon">{x.incoming ? <ArrowDownLeft size={15}/> : <ArrowUpRight size={15}/>}</span><div><h4>{x.title}</h4><p>{x.sub}</p><strong className={x.incoming ? "q-positive" : ""}>{x.amount}</strong></div></div>)}<span className="q-activity-bottom">Your money. Your next move.</span></div>
    </div>
  </div>;
}

export function QuarterHome() {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [menu, setMenu] = useState(false);
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(PROMPT); setCopied(true); setCopyError(false); }
    catch { setCopyError(true); }
  }
  return <div className="q-site">
    <a className="q-skip" href="#main">Skip to content</a>
    <header className="q-header"><div className="q-wrap q-header-inner"><Link to="/quarter" className="q-wordmark" aria-label="Quarter home"><Mark/><span>QUARTER</span></Link><nav className={menu ? "q-nav q-nav-open" : "q-nav"} aria-label="Main"><a href="#experience" onClick={() => setMenu(false)}>The experience</a><a href="#your-way" onClick={() => setMenu(false)}>Your way</a><a href="#prompt" onClick={() => setMenu(false)}>Copy a prompt</a></nav><div className="q-header-actions"><Link to="/dashboard" className="q-signin">Sign in</Link><Link to="/dashboard" className="q-button q-button-light q-header-launch">Get started <ArrowUpRight size={14}/></Link><button className="q-menu" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? "Close" : "Menu"}</button></div></div></header>
    <main id="main">
      <section className="q-hero q-wrap"><div className="q-hero-top"><span className="q-eyebrow">FINANCE. WITH YOUR NAME ON IT.</span><span className="q-edition">01 / A NEW WAY TO BANK</span></div><h1>Your brand.<br/>Your bank.<br/><span>One hour away.</span></h1><div className="q-hero-bottom"><p>A bank on your own domain. Banking inside the product you’re building. Accounts, cards, crypto and bills, ready to make your own.</p><div className="q-hero-cta"><Link to="/dashboard" className="q-button q-button-light">Launch your bank <ArrowUpRight size={18}/></Link><a href="#prompt" className="q-text-link">Building with AI? Copy a prompt <ArrowRight size={16}/></a></div></div><Reveal><BankStage/></Reveal></section>
      <section className="q-partners" aria-label="Businesses using Quarter"><div className="q-wrap"><p className="q-micro">GOOD COMPANY. SHARED AMBITION.</p><div className="q-partner-marks"><span className="q-monex">monex<span>↗</span></span><span className="q-paynaija">paynaija.</span><span className="q-keshpay">KeshPay</span><span className="q-custard">custard ai</span></div></div></section>
      <section className="q-section q-wrap" id="your-way"><Reveal><div className="q-section-label"><span className="q-eyebrow">01 / MAKE IT YOURS</span><span className="q-micro">NO BANKING TEAM REQUIRED</span></div><div className="q-section-heading"><h2>You bring the ambition.<br/>We bring the bank.</h2><p>Start something new or add more to what you’ve already built. Same Quarter. Your choice.</p></div><div className="q-way-grid"><article><span className="q-large-index">01</span><Globe2 className="q-way-icon"/><h3>A bank of your own.</h3><p>Your logo. Your colours. Your address. Give customers a place to open an account and do their everyday banking, even if you don’t have an app.</p><div className="q-domain">banking.<strong>yourbrand</strong>.com</div><Link to="/dashboard" className="q-text-link">Make it yours <ArrowUpRight size={16}/></Link></article><article><span className="q-large-index">02</span><Layers className="q-way-icon"/><h3>Part of your product.</h3><p>Let customers bank where they already spend their time. Copy a prompt into your AI coding tool or use the setup guide in your dashboard.</p><div className="q-tool-list">Claude Code · Cursor · Lovable · Bolt · Windsurf</div><a href="#prompt" className="q-text-link">Get the prompt <ArrowUpRight size={16}/></a></article></div></Reveal></section>
      <section className="q-features"><div className="q-wrap"><Reveal><div className="q-section-label"><span className="q-eyebrow">02 / THE WHOLE PICTURE</span><span className="q-micro">ONE EXPERIENCE. MORE POSSIBILITIES.</span></div><div className="q-section-heading"><h2>Not just an account.<br/>A reason to stay.</h2><p>The things your customers need. Together, under your name.</p></div><div className="q-feature-grid"><article className="q-feature q-feature-crypto"><span className="q-micro">01 / CRYPTO</span><div className="q-coin-art" aria-hidden="true"><span>₿</span><span>₮</span><span>Ξ</span></div><h3>From naira.<br/>To what’s next.</h3><p>Buy crypto from a naira balance. Hold it. Send it to another wallet. No separate exchange to juggle.</p><span className="q-feature-caption">BUY · HOLD · SEND</span></article><article className="q-feature q-feature-bank"><span className="q-micro">02 / BANKING</span><div className="q-transfer-art"><ArrowDownLeft/><span>Money, received.</span><strong>+ ₦45,000</strong></div><h3>Everyday money.<br/>Without the detour.</h3><p>Open an account, receive money and make transfers. Right where your customers already are.</p><span className="q-feature-caption">ACCOUNTS · TRANSFERS · DOLLARS</span></article><article className="q-feature q-feature-cards"><span className="q-micro">03 / CARDS</span><div className="q-card-art" aria-hidden="true"><Mark/><span>YOUR BRAND</span><CreditCard/></div><h3>Your brand.<br/>Their spending power.</h3><p>Naira and dollar cards for everyday spending, subscriptions and the things they love.</p><span className="q-feature-caption">NAIRA · DOLLAR</span></article><article className="q-feature q-feature-bills"><span className="q-micro">04 / LIFE, CONNECTED</span><div className="q-utilities-art" aria-hidden="true"><Smartphone/><Zap/><Globe2/></div><h3>Keep the lights on.<br/>And life moving.</h3><p>Airtime, data, electricity and TV. With a built-in assistant to help customers find their next step.</p><span className="q-feature-caption">BILLS · BUILT-IN HELP</span></article></div></Reveal></div></section>
      <section className="q-section q-wrap" id="prompt"><Reveal><div className="q-prompt-dock"><div className="q-prompt-info"><span className="q-eyebrow">03 / FROM IDEA TO YOUR PRODUCT</span><h2>Already building?<br/>Keep going.</h2><p>Claude Code, Cursor, Lovable, Bolt or Windsurf. Copy the prompt, add your Quarter bank address and let your coding tool help put banking in your product.</p><button type="button" className="q-button q-button-light" onClick={() => { void copyPrompt(); }}>{copied ? <Check size={17}/> : <Copy size={17}/>} {copied ? "Prompt copied" : "Copy the prompt"}</button><p className="q-copy-status" role="status">{copyError ? "Copy is unavailable here. Select the prompt beside this message and copy it." : copied ? "Ready to paste into your AI coding tool." : "Your bank address and setup guide are in your dashboard."}</p><Link to="/dashboard/install" className="q-text-link">Open the setup guide <ArrowUpRight size={16}/></Link></div><div className="q-prompt-code"><div className="q-code-bar"><span>quarter-integration.txt</span><Copy size={14}/></div><pre tabIndex={0} aria-label="Quarter integration prompt">{PROMPT}</pre><div className="q-code-footer">ONE PROMPT. YOUR EXISTING PRODUCT.</div></div></div></Reveal></section>
      <section className="q-last q-wrap"><Reveal><span className="q-eyebrow">THE NEXT CHAPTER IS YOURS.</span><div className="q-last-row"><h2>Make money<br/>move your way.</h2><div><p>Your brand. Your customers. Your fees.<br/>Make Quarter your own.</p><Link to="/dashboard" className="q-button q-button-light">Let’s get started <ArrowUpRight size={18}/></Link></div></div></Reveal></section>
    </main><footer className="q-footer q-wrap"><div className="q-footer-top"><Link to="/quarter" className="q-wordmark" aria-label="Quarter home"><Mark/><span>QUARTER</span></Link><span>Finance, made yours.</span><Link to="/dashboard" className="q-text-link">Business dashboard <ArrowUpRight size={15}/></Link></div><div className="q-footer-bottom"><span>© 2026 Quarter</span><span>YOUR BRAND. YOUR BANK.</span></div></footer>
  </div>;
}
