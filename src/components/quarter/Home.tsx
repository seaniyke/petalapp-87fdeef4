import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Bitcoin, Check, Copy, CreditCard, Pause, Play, Plus, Send, Zap } from "lucide-react";
import heroImage from "@/assets/quarter-hero.webp.asset.json";
import heroVideo from "@/assets/quarter-hero.mp4.asset.json";
import cardsImage from "@/assets/quarter-cards.webp.asset.json";
import coinsImage from "@/assets/quarter-coins.webp.asset.json";

export const QUARTER_TITLE = "Quarter | Your brand. Your bank.";
export const QUARTER_DESCRIPTION = "Launch a bank under your own name, or add banking to the product you already have. Accounts, cards, crypto and bills, ready in under an hour.";
export const QUARTER_LINKS = [
  { rel: "icon", type: "image/svg+xml", href: "/quarter-icon.svg" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..900&display=swap" },
];

const PROMPT = `Add Quarter banking to my product using the hosted customer experience.\n\nInclude accounts, transfers, naira and dollar cards, crypto buying and sending, bills and dollar accounts. Keep the experience under my brand.\n\nFirst ask me for my Quarter bank address from the business dashboard. Add a Banking entry to my product using that address. For an authenticated embed, follow the session instructions in Quarter's “Add to your app” screen. Create sessions on my server and never expose my partner key in browser code.\n\nPreserve my existing design and sign-in. Do not invent endpoints, credentials or a banking backend.`;

const TOOLS = ["Claude Code", "Cursor", "Lovable", "Bolt", "Windsurf"];

// Illustrative moments from a customer's day, shown on the phone.
const SCENES = [
  { tab: "Get paid", line: "Money lands in seconds.", label: "Naira balance", balance: "₦229,250.00", kicker: "Money received", amount: "+ ₦45,000", note: "Bank transfer", positive: true },
  { tab: "Buy crypto", line: "Straight from the naira balance.", label: "Naira balance", balance: "₦179,250.00", kicker: "USDT bought", amount: "+ 30.00 USDT", note: "Paid from naira", positive: true },
  { tab: "Pay bills", line: "Lights on. Token delivered.", label: "Naira balance", balance: "₦174,250.00", kicker: "Electricity paid", amount: "− ₦5,000", note: "Token sent to you", positive: false },
  { tab: "Spend anywhere", line: "A dollar card for the rest of the world.", label: "Dollar card", balance: "$88.00", kicker: "Card payment", amount: "− $12.00", note: "Online purchase", positive: false },
] as const;
const SCENE_MS = 3600;
const ACTIONS = [["Send", Send], ["Add", Plus], ["Cards", CreditCard], ["Crypto", Bitcoin], ["Bills", Zap]] as const;

const CARD_COPY = {
  Naira: "For every day at home. Shops, online checkouts and everything in between.",
  Dollar: "For the rest of the world. Subscriptions, travel and shopping in dollars.",
} as const;
type CardKind = keyof typeof CARD_COPY;

const EVERYDAY = [
  ["Accounts", "A real account number in each customer’s name."],
  ["Transfers", "Send to any bank and get paid in seconds."],
  ["Dollars", "Hold dollars and spend them anywhere."],
  ["Bills", "Airtime, data, electricity and TV in a few taps."],
  ["Built-in help", "An assistant that answers questions and gets things done."],
] as const;

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Logo({ tone }: { tone: "ink" | "white" }) {
  return <span className={`q-logo q-logo-${tone}`}><span className="q-logo-mark" aria-hidden="true">Qtr</span><span className="q-logo-word">Quarter</span></span>;
}

function Reveal({ children, className = "", delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reducedMotion()) { el.classList.add("q-in"); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { el.classList.add("q-in"); observer.disconnect(); }
    }, { threshold: .15 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className={`q-reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}

/** A picture that leans toward the pointer, like an object on a table. */
function Tilt({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  function move(e: React.PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || reducedMotion()) return;
    const box = el.getBoundingClientRect();
    el.style.setProperty("--q-rx", `${((e.clientY - box.top) / box.height - .5) * -5}deg`);
    el.style.setProperty("--q-ry", `${((e.clientX - box.left) / box.width - .5) * 7}deg`);
  }
  function rest() {
    ref.current?.style.setProperty("--q-rx", "0deg");
    ref.current?.style.setProperty("--q-ry", "0deg");
  }
  return <div ref={ref} className={`q-tilt ${className}`} onPointerMove={move} onPointerLeave={rest}>{children}</div>;
}

function Hero() {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const el = video.current;
    if (!el || reducedMotion()) return;
    el.play().catch(() => setPlaying(false));
  }, []);
  function toggle() {
    const el = video.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setPlaying(false)); else el.pause();
  }
  return <section className="q-hero">
    <div className="q-hero-media" aria-hidden="true">
      <img src={heroImage.url} alt="" width={1920} height={1080} fetchPriority="high"/>
      <video ref={video} src={heroVideo.url} muted loop playsInline preload="metadata" data-on={playing} onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}/>
    </div>
    <div className="q-hero-copy q-wrap">
      <h1><span className="q-line"><span>Your brand.</span></span><span className="q-line"><span>Your bank.</span></span></h1>
      <div className="q-hero-rule"/>
      <p>A complete bank under your own name. On your own address, or inside the product you already have. Ready in under an hour.</p>
      <div className="q-hero-cta">
        <Link to="/dashboard" className="q-button q-button-white">Launch your bank <ArrowUpRight size={20}/></Link>
        <a href="#prompt" className="q-button q-button-line">Copy a prompt <ArrowRight size={20}/></a>
        <button type="button" className="q-icon-button" onClick={toggle} aria-label={playing ? "Pause film" : "Play film"}>{playing ? <Pause size={18}/> : <Play size={18}/>}</button>
      </div>
    </div>
  </section>;
}

function Demo() {
  const stage = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => { setPlaying(!reducedMotion()); }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: .3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const running = playing && visible;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setIndex(i => (i + 1) % SCENES.length), SCENE_MS);
    return () => clearInterval(id);
  }, [running]);
  const scene = SCENES[index] ?? SCENES[0];
  return <div className="q-demo" ref={stage}>
    <div className="q-demo-list">
      {SCENES.map((x, i) => <button key={x.tab} type="button" className="q-demo-step" aria-pressed={i === index} onClick={() => { setIndex(i); setPlaying(false); }}>
        <strong>{x.tab}</strong><span>{x.line}</span>
        <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${SCENE_MS}ms` }}/>}</i>
      </button>)}
      <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause the tour" : "Play the tour"}</button>
    </div>
    <div className="q-phone" aria-live="off">
      <div className="q-phone-screen">
        <div className="q-phone-top"><span className="q-phone-brand"><b>YB</b> Your Brand</span><span>09:41</span></div>
        <div className="q-phone-balance" key={`b${index}`}><span>{scene.label}</span><strong>{scene.balance}</strong></div>
        <div className="q-receipt" key={`r${index}`}>
          <span className="q-receipt-tick"><Check size={22} strokeWidth={3}/></span>
          <span className="q-receipt-kicker">{scene.kicker}</span>
          <strong className={scene.positive ? "q-plus" : ""}>{scene.amount}</strong>
          <span className="q-receipt-note">{scene.note}</span>
        </div>
        <div className="q-phone-actions" aria-hidden="true">{ACTIONS.map(([label, Icon]) => <span key={label}><i><Icon size={18}/></i>{label}</span>)}</div>
      </div>
    </div>
  </div>;
}

function Cards() {
  const [kind, setKind] = useState<CardKind>("Naira");
  return <section className="q-band q-dark q-cards">
    <div className="q-wrap">
      <Reveal><h2>Cards that carry<br/>your name.</h2></Reveal>
      <Reveal delay={90} className="q-lead-row">
        <p className="q-lead" key={kind}>{CARD_COPY[kind]}</p>
        <div className="q-segment" aria-label="Card type">{(Object.keys(CARD_COPY) as CardKind[]).map(x => <button key={x} type="button" aria-pressed={kind === x} onClick={() => setKind(x)}>{x} card</button>)}</div>
      </Reveal>
    </div>
    <Reveal className="q-wide"><Tilt><img src={cardsImage.url} alt="Four metal cards in silver, black, sand and green standing in a brushed aluminium tray" width={1600} height={1200} loading="lazy"/></Tilt></Reveal>
  </section>;
}

export function QuarterHome() {
  const root = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      el.style.setProperty("--q-scroll", String(Math.min(window.scrollY, 1400)));
      el.toggleAttribute("data-scrolled", window.scrollY > 24);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, []);
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(PROMPT); setCopied(true); setCopyError(false); }
    catch { setCopyError(true); }
  }
  const close = () => setMenu(false);
  return <div className="q-site" ref={root}>
    <a className="q-skip" href="#main">Skip to content</a>
    <header className="q-header">
      <Link to="/quarter" className="q-plate q-plate-logo" aria-label="Quarter home"><Logo tone="ink"/></Link>
      <div className="q-plate q-plate-actions">
        <nav className="q-nav" aria-label="Main"><a href="#tour">The bank</a><a href="#cards">Cards</a><a href="#crypto">Crypto</a><a href="#prompt">Copy a prompt</a></nav>
        <Link to="/dashboard" className="q-signin">Sign in</Link>
        <Link to="/dashboard" className="q-button q-button-ink q-header-launch">Get started</Link>
        <button type="button" className="q-menu" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu(!menu)}><i/><i/></button>
      </div>
      {menu && <nav className="q-drawer" aria-label="Menu"><a href="#tour" onClick={close}>The bank</a><a href="#cards" onClick={close}>Cards</a><a href="#crypto" onClick={close}>Crypto</a><a href="#prompt" onClick={close}>Copy a prompt</a><Link to="/dashboard" onClick={close}>Sign in</Link></nav>}
    </header>
    <main id="main">
      <Hero/>

      <section className="q-partners q-dark" aria-label="Businesses using Quarter"><div className="q-wrap"><p>Already building with Quarter</p><div className="q-partner-marks"><span className="q-monex">monex</span><span className="q-paynaija">PayNaija</span><span className="q-keshpay">KeshPay</span></div></div></section>

      <section className="q-band q-paper" id="your-way"><div className="q-wrap">
        <Reveal><h2>You bring the name.<br/>We bring the bank.</h2></Reveal>
        <div className="q-ways">
          <Reveal delay={60}><article><h3>Start a bank of your own.</h3><p>No app? No problem. Your logo, your colours, your address. Customers open an account and start banking the same day.</p><div className="q-address">banking.<b>yourbrand</b>.com</div><Link to="/dashboard" className="q-button q-button-ink">Make it yours <ArrowUpRight size={20}/></Link></article></Reveal>
          <Reveal delay={160}><article><h3>Add it to what you’ve built.</h3><p>Already have a product? Paste one prompt into your AI coding tool and your customers can bank without ever leaving you.</p><div className="q-tools">{TOOLS.map(x => <span key={x}>{x}</span>)}</div><a href="#prompt" className="q-button q-button-ink">Get the prompt <ArrowRight size={20}/></a></article></Reveal>
        </div>
      </div></section>

      <section className="q-band q-dark" id="tour"><div className="q-wrap">
        <Reveal><h2>This is what your<br/>customers get.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">One home for their money. Naira, dollars and crypto, side by side.</p></Reveal>
        <Reveal delay={140}><Demo/></Reveal>
      </div></section>

      <div id="cards"><Cards/></div>

      <section className="q-band q-dark q-crypto" id="crypto">
        <div className="q-wrap">
          <Reveal><h2>Buy it. Hold it.<br/>Send it.</h2></Reveal>
          <Reveal delay={90}><p className="q-lead">Crypto lives right next to the naira. No second app. No exchange to juggle.</p></Reveal>
        </div>
        <Reveal className="q-wide"><Tilt><img src={coinsImage.url} alt="Four minted metal coins showing Bitcoin, Tether, naira and dollar symbols" width={1920} height={1080} loading="lazy"/></Tilt></Reveal>
        <div className="q-wrap q-trio">
          <Reveal><article><h3>Buy</h3><p>Pay with naira and own crypto in minutes, at the price you were shown.</p></article></Reveal>
          <Reveal delay={90}><article><h3>Hold</h3><p>Bitcoin and digital dollars, kept safely beside the everyday balance.</p></article></Reveal>
          <Reveal delay={180}><article><h3>Send</h3><p>Move it to any wallet in the world whenever it’s needed.</p></article></Reveal>
        </div>
      </section>

      <section className="q-band q-paper"><div className="q-wrap">
        <Reveal><h2>Everyday money,<br/>handled.</h2></Reveal>
        <div className="q-everyday">{EVERYDAY.map(([title, text], i) => <Reveal key={title} delay={i * 60}><div className="q-everyday-row"><h3>{title}</h3><p>{text}</p></div></Reveal>)}</div>
      </div></section>

      <section className="q-band q-dark" id="prompt"><div className="q-wrap q-prompt">
        <Reveal className="q-prompt-info">
          <h2>Already building?<br/>Keep going.</h2>
          <p className="q-lead">Copy this prompt into {TOOLS.slice(0, -1).join(", ")} or {TOOLS[TOOLS.length - 1]}. Add your Quarter bank address and let your tool do the rest.</p>
          <button type="button" className="q-button q-button-white" onClick={() => { void copyPrompt(); }}>{copied ? <Check size={20}/> : <Copy size={20}/>} {copied ? "Prompt copied" : "Copy the prompt"}</button>
          <p className="q-copy-status" role="status">{copyError ? "Copying isn’t available here. Select the prompt and copy it yourself." : copied ? "Ready to paste into your AI coding tool." : "Your bank address and setup guide are in your dashboard."}</p>
          <Link to="/dashboard/install" className="q-text-link">Open the setup guide <ArrowUpRight size={18}/></Link>
        </Reveal>
        <Reveal delay={120} className="q-prompt-code"><pre tabIndex={0} aria-label="Quarter integration prompt">{PROMPT}</pre></Reveal>
      </div></section>

      <section className="q-band q-paper q-last"><div className="q-wrap">
        <Reveal><h2>Your brand.<br/>Your customers.<br/>Your fees.</h2></Reveal>
        <Reveal delay={90} className="q-last-row"><p className="q-lead">You set the prices. You keep what you add. Start today and be open for business within the hour.</p><Link to="/dashboard" className="q-button q-button-ink">Launch your bank <ArrowUpRight size={20}/></Link></Reveal>
      </div></section>
    </main>
    <footer className="q-footer q-dark"><div className="q-wrap">
      <div className="q-footer-top"><Link to="/quarter" aria-label="Quarter home"><Logo tone="white"/></Link><Link to="/dashboard" className="q-text-link">Business dashboard <ArrowUpRight size={18}/></Link></div>
      <div className="q-footer-bottom"><span>© 2026 Quarter</span><span>Your brand. Your bank.</span></div>
    </div></footer>
  </div>;
}
