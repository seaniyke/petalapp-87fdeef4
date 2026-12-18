import { Link, useNavigate } from "@tanstack/react-router";
import { AI_TOOLS, quarterPrompt } from "./prompt";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, BatteryFull, Bell, Bitcoin, Check, Clock, Copy, CreditCard, Home, Mic, Pause, Play, Plus, Send, Signal, Wifi, X, Zap } from "lucide-react";
import heroImage from "@/assets/quarter-hero.webp.asset.json";
import heroVideo from "@/assets/quarter-hero.mp4.asset.json";
import { QUARTER_AGENT, toolNames } from "@/lib/guide-bridge";
import { useAssistant } from "@/lib/custard-widget";
import { useGuideBridge } from "@/lib/use-guide-bridge";
import { Copilot } from "./Ask";
import { Logo, QUARTER_LINKS } from "./brand";
import { CryptoStage, type CoinAsk } from "./Crypto";
import { Sectors } from "./Sectors";

export const QUARTER_TITLE = "Quarter | Launch financial services in Nigeria";
export const QUARTER_DESCRIPTION = "Say what you want to build and Quarter builds it: your website, your product and the money underneath. Accounts, cards, crypto and bills under your own name, or inside the product you already have.";
export { QUARTER_LINKS };

const PROMPT = quarterPrompt();
const TOOLS = AI_TOOLS;

// Illustrative moments from a customer's day, shown on the phone: they ask, approve, and it is done.
const START_BALANCE = "₦229,250.00";
const SCENES = [
  { tab: "Send money", line: "Say who and how much.", said: "Send 20,000 to Chidi.", title: "Send ₦20,000", detail: "Chidi Okafor", done: "Sent. Chidi has it.", balance: "₦209,250.00", row: { name: "Chidi Okafor", note: "Transfer", amount: "− ₦20,000", plus: false } },
  { tab: "Buy crypto", line: "Straight from the naira balance.", said: "Buy 30 dollars of USDT.", title: "Buy 30.00 USDT", detail: "Paid from naira", done: "Bought. It’s in your wallet.", balance: "₦162,750.00", row: { name: "USDT bought", note: "Crypto", amount: "+ 30.00 USDT", plus: true } },
  { tab: "Pay a bill", line: "Lights on. Token delivered.", said: "Top up my light, 5,000.", title: "Electricity ₦5,000", detail: "Home meter", done: "Paid. Token sent to you.", balance: "₦157,750.00", row: { name: "Electricity", note: "Bill", amount: "− ₦5,000", plus: false } },
  { tab: "Get help", line: "It finds the problem and fixes it.", said: "Why did my card decline?", title: "Add $20 to your card", detail: "It was empty. Paid from naira.", done: "Loaded. Try it again.", balance: "₦126,750.00", row: { name: "Dollar card", note: "Top up", amount: "+ $20.00", plus: true } },
] as const;
const FEED = [
  { name: "Tunde & Co", note: "Salary", amount: "+ ₦185,000", plus: true },
  { name: "Amaka Eze", note: "Transfer", amount: "+ ₦12,500", plus: true },
  { name: "Airtime", note: "Bill", amount: "− ₦2,000", plus: false },
  { name: "Streaming", note: "Dollar card", amount: "− $7.99", plus: false },
] as const;
// Home, listening, ready to approve, approved, back home with the result.
const PHASE_MS = [1200, 2100, 2000, 1400, 1900] as const;
const SCENE_MS = PHASE_MS.reduce((a, b) => a + b, 0);
const ACTIONS = [["Send", Send], ["Add", Plus], ["Cards", CreditCard], ["Crypto", Bitcoin], ["Bills", Zap]] as const;
const TABS = [["Home", Home], ["Cards", CreditCard], ["Crypto", Bitcoin], ["Activity", Clock]] as const;
const FINISHES = ["silver", "black", "sand", "green"] as const;

const CARD_COPY = {
  Naira: "For every day at home. Shops, online checkouts and everything in between.",
  Dollar: "For the rest of the world. Subscriptions, travel and shopping in dollars.",
} as const;
type CardKind = keyof typeof CARD_COPY;

const EVERYDAY = [
  ["Help that acts", "Your customers ask by voice or chat. It does the work. They only approve."],
  ["Accounts", "A real account number in each customer’s name, for getting paid and saving."],
  ["Transfers", "Send to any bank and get paid in seconds."],
  ["Dollars", "Hold dollars and spend them anywhere in the world."],
  ["Bills", "Airtime, data, electricity and TV in a few taps."],
  ] as const;

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

const ASK_IDEAS = ["What can I build?", "I want to start a savings app", "Add payments to my product", "How do I earn?"] as const;
const PARTS: Record<string, string> = { ways: "your-way", tour: "tour", cards: "cards", crypto: "crypto", prompt: "prompt" };
/** Brings the part of the page an answer is about into view. */
function showPart(go: string): boolean {
  const el = document.getElementById(PARTS[go] ?? "");
  el?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  return el !== null;
}

function Hero({ talk }: { talk: () => boolean }) {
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
      <h1><span className="q-line"><span>Your idea.</span></span><span className="q-line"><span>Your fintech.</span></span></h1>
      <Copilot surface="landing" inline ideas={ASK_IDEAS} hint="Tell us what you want to build." placeholder="Describe your idea" miniLabel="Ask Quarter" onGo={showPart} assistant={talk} after={(go) => go === "start" ? <Link to="/dashboard" className="q-co-go">Create your account <ArrowRight size={16}/></Link> : null}/>
      <p>Say what you want to build. Quarter designs it, builds it and runs the money underneath, all under your own name. Start something new, or add it to the product you already have.</p>
      <div className="q-hero-cta">
        <Link to="/dashboard" className="q-button q-button-white">Start building <ArrowUpRight size={20}/></Link>
        <button type="button" className="q-icon-button" onClick={toggle} aria-label={playing ? "Pause film" : "Play film"}>{playing ? <Pause size={18}/> : <Play size={18}/>}</button>
      </div>
    </div>
  </section>;
}

function Demo() {
  const stage = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState(3);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => { if (!reducedMotion()) { setPlaying(true); setPhase(0); } }, []);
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
    const id = setTimeout(() => {
      if (phase < PHASE_MS.length - 1) setPhase(phase + 1);
      else { setPhase(0); setIndex((index + 1) % SCENES.length); }
    }, PHASE_MS[phase] ?? 1500);
    return () => clearTimeout(id);
  }, [running, phase, index]);
  const scene = SCENES[index] ?? SCENES[0];
  const done = index + (phase >= 4 ? 1 : 0);
  const balance = SCENES[done - 1]?.balance ?? START_BALANCE;
  const rows = [...SCENES.slice(0, done).map(x => x.row).reverse(), ...FEED].slice(0, 4);
  const open = phase >= 1 && phase <= 3;
  return <div className="q-demo" ref={stage}>
    <div className="q-demo-list">
      {SCENES.map((x, i) => <button key={x.tab} type="button" className="q-demo-step" aria-pressed={i === index} onClick={() => { setIndex(i); setPhase(playing ? 0 : 3); }}>
        <strong>{x.tab}</strong><span>{x.line}</span>
        <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${SCENE_MS}ms` }}/>}</i>
      </button>)}
      <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause the tour" : "Play the tour"}</button>
    </div>
    <div className="q-phone" role="img" aria-label={`${scene.tab}. The customer says “${scene.said}”, approves, and it is done.`}>
      <div className="q-phone-screen" aria-hidden="true">
        <div className="q-ios-status"><span>9:41</span><i className="q-ios-island"/><span className="q-ios-icons"><Signal size={14} strokeWidth={3}/><Wifi size={14} strokeWidth={3}/><BatteryFull size={18} strokeWidth={2.4}/></span></div>
        <div className="q-app-head"><span className="q-phone-brand"><b>YB</b><span><small>Good morning</small>Ada</span></span><span className="q-app-bell"><Bell size={16}/></span></div>
        <div className="q-app-balance">
          <span>Naira balance</span><strong key={balance}>{balance}</strong>
          <div className="q-app-pockets"><span><small>Dollar card</small>{done > 3 ? "$88.00" : "$68.00"}</span><span><small>USDT</small>{done > 1 ? "30.00" : "0.00"}</span></div>
        </div>
        <div className="q-phone-actions">{ACTIONS.map(([label, Icon]) => <span key={label}><i><Icon size={17}/></i>{label}</span>)}</div>
        <div className="q-app-feed">
          <h4>Today</h4>
          {rows.map(r => <div className="q-app-row" key={r.name}><i>{r.name.slice(0, 1)}</i><span><b>{r.name}</b><small>{r.note}</small></span><em className={r.plus ? "q-plus-ink" : ""}>{r.amount}</em></div>)}
        </div>
        <div className="q-app-tabs">{TABS.map(([label, Icon], i) => <span key={label} data-on={i === 0}><Icon size={19}/>{label}</span>)}</div>
        <div className="q-talk" data-show={!open}><Mic size={15}/> Talk to us</div>
        <div className="q-helper" data-open={open}>
          <div className="q-helper-top"><span className="q-helper-who"><b>Z</b>Zuri</span><i><X size={14}/></i></div>
          <div className="q-helper-orb" data-small={phase >= 2}>{phase <= 1 ? <span className="q-voice"><i/><i/><i/><i/><i/></span> : phase >= 3 ? <Check size={22} strokeWidth={3}/> : <Mic size={20}/>}</div>
          <p className="q-helper-said" key={`s${index}`}>“{scene.said}”</p>
          {phase >= 2 && <div className="q-helper-card">
            <small>{phase >= 3 ? scene.done : "Ready when you are"}</small><strong>{scene.title}</strong><span>{scene.detail}</span>
            <b className="q-helper-approve" data-done={phase >= 3}>{phase >= 3 ? <><Check size={15} strokeWidth={3}/> Approved</> : "Approve"}</b>
          </div>}
        </div>
      </div>
    </div>
  </div>;
}

/** Custard AI's names for the four finishes. */
const FINISH_OF: Record<string, (typeof FINISHES)[number]> = { titanium: "silver", carbon: "black", sand: "sand", emerald: "green" };
type CardAsk = { seq: number; finish?: string; currency?: string };
function Cards({ ask }: { ask: CardAsk | null }) {
  const stage = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<CardKind>("Naira");
  const [turn, setTurn] = useState(0);
  const [visible, setVisible] = useState(false);
  /** A finish the assistant brought forward stays in front. */
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!ask) return;
    if (ask.currency) setKind(ask.currency === "USD" ? "Dollar" : "Naira");
    const at = FINISHES.indexOf(FINISH_OF[ask.finish ?? ""] ?? "silver");
    if (ask.finish && at >= 0) { setTurn(at); setHeld(true); }
  }, [ask]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: .25 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || held || reducedMotion()) return;
    const id = setInterval(() => setTurn(t => t + 1), 3400);
    return () => clearInterval(id);
  }, [visible, held]);
  return <section className="q-band q-dark q-cards">
    <div className="q-wrap">
      <Reveal><h2>Cards that carry<br/>your name.</h2></Reveal>
      <Reveal delay={90} className="q-lead-row">
        <p className="q-lead" key={kind}>{CARD_COPY[kind]}</p>
        <div className="q-segment" aria-label="Card type">{(Object.keys(CARD_COPY) as CardKind[]).map(x => <button key={x} type="button" aria-pressed={kind === x} onClick={() => setKind(x)}>{x} card</button>)}</div>
      </Reveal>
    </div>
    <Reveal className="q-deck"><div ref={stage}><Tilt><div className="q-deck-stack">
      {FINISHES.map((finish, i) => {
        const slot = (((i - turn) % FINISHES.length) + FINISHES.length) % FINISHES.length;
        return <button key={finish} type="button" className={`q-card q-card-${finish}`} data-slot={slot} data-moved={turn > 0 && slot === FINISHES.length - 1} onClick={() => setTurn(t => t + slot)} aria-label={`Bring the ${finish} card forward`}>
          <span className="q-card-mark">Qtr</span>
          <span className="q-card-kind" key={kind}>{kind}</span>
          <i className="q-card-chip"/>
          <span className="q-card-name">Ada Okonkwo</span>
          <span className="q-card-digits">•••• 4471</span>
        </button>;
      })}
    </div></Tilt></div></Reveal>
  </section>;
}

export function QuarterHome() {
  const root = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reading, setReading] = useState(false);
  const navigate = useNavigate();
  const assistant = useAssistant(QUARTER_AGENT);
  const [cardAsk, setCardAsk] = useState<CardAsk | null>(null);
  const [coinAsk, setCoinAsk] = useState<CoinAsk | null>(null);
  const asks = useRef(0);
  // Quarter's assistant may bring a part of this page into view, open sign-up, or play the card and crypto
  // examples, and hears whether it happened.
  useGuideBridge({
    surface: "landing", on: true, tools: toolNames("landing"),
    state: { environment: "live", screen: "front_page", available_routes: ["hero", ...Object.keys(PARTS), "dashboard", "signup"] },
    run: async (req) => {
      const p = req.params, seen = (part: string) => (showPart(part) ? { stage: "shown" as const, figures: { screen: part } } : { stage: "rejected" as const, reason: "unavailable" as const });
      asks.current += 1;
      if (req.tool === "quarter_select_card_finish") {
        setCardAsk({ seq: asks.current, ...(typeof p["finish"] === "string" ? { finish: p["finish"] } : {}), ...(typeof p["currency"] === "string" ? { currency: p["currency"] } : {}) });
        return seen("cards");
      }
      if (req.tool === "quarter_simulate_crypto") {
        setCoinAsk({ seq: asks.current, ...(typeof p["asset"] === "string" ? { asset: p["asset"] } : {}), ...(typeof p["amount_ngn"] === "number" ? { amount: p["amount_ngn"] } : {}), ...(typeof p["stage"] === "string" ? { stage: p["stage"] } : {}) });
        return seen("crypto");
      }
      const target = String(p["target"] ?? "");
      if (target === "dashboard" || target === "signup") { await navigate({ to: "/dashboard" }); return { stage: "shown", figures: { screen: target } }; }
      if (target === "hero") { window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" }); return { stage: "shown", figures: { screen: "hero" } }; }
      return seen(target);
    },
  });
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
    catch { setCopyError(true); setReading(true); }
  }
  const close = () => setMenu(false);
  return <div className="q-site" ref={root}>
    <a className="q-skip" href="#main">Skip to content</a>
    <header className="q-header">
      <Link to="/quarter" className="q-plate q-plate-logo" aria-label="Quarter home"><Logo tone="white"/></Link>
      <div className="q-plate q-plate-actions">
        <nav className="q-nav" aria-label="Main"><a href="#tour">The helper</a><a href="#cards">Cards</a><a href="#crypto">Crypto</a><a href="#prompt">Copy a prompt</a></nav>
        <Link to="/dashboard" className="q-signin">Sign in</Link>
        <Link to="/dashboard" className="q-button q-button-white q-header-launch">Get started</Link>
        <button type="button" className="q-menu" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu(!menu)}><i/><i/></button>
      </div>
      {menu && <nav className="q-drawer" aria-label="Menu"><a href="#tour" onClick={close}>The helper</a><a href="#cards" onClick={close}>Cards</a><a href="#crypto" onClick={close}>Crypto</a><a href="#prompt" onClick={close}>Copy a prompt</a><Link to="/dashboard" onClick={close}>Sign in</Link></nav>}
    </header>
    <main id="main">
      <Hero talk={assistant.open}/>

      <section className="q-partners q-dark" aria-label="Businesses using Quarter"><div className="q-wrap"><p>Already building with Quarter</p><div className="q-partner-marks"><span className="q-keshpay">KeshPay</span><span className="q-monex">monex</span><span className="q-paynaija">PayNaija</span></div></div></section>

      <section className="q-band q-paper" id="your-way"><div className="q-wrap">
        <Reveal><h2>You bring the idea.<br/>We build the rest.</h2></Reveal>
        <div className="q-ways">
          <Reveal delay={60}><article><h3>Start something new.</h3><p>No app and no team? Say what you have in mind. A savings group, a wallet for people paid from abroad, a bank of your own. Quarter builds the website and the product around it, and you see it working before you pay for anything.</p><div className="q-address"><b>yourbrand</b>.com</div><Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link></article></Reveal>
          <Reveal delay={160}><article><h3>Add it to what you’ve built.</h3><p>Already have a product? A clinic, a school, a payroll tool. Paste one prompt into your AI coding tool and your customers can pay, save and get paid without ever leaving you.</p><div className="q-tools">{TOOLS.map(x => <span key={x}>{x}</span>)}</div><a href="#prompt" className="q-button q-button-ink">Get the prompt <ArrowRight size={20}/></a></article></Reveal>
        </div>
      </div></section>

      <section className="q-band q-dark" id="tour"><div className="q-wrap">
        <Reveal><h2>They ask.<br/>They approve.<br/>It’s done.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">Whatever you build comes with a helper that does the work. Your customers say what they want, by voice or by chat. All they ever do is approve.</p></Reveal>
        <Reveal delay={140}><Demo/></Reveal>
        <div className="q-trio q-trio-flat">
          <Reveal><article><h3>By voice</h3><p>They talk the way they talk to a person. It listens, understands and gets it ready.</p></article></Reveal>
          <Reveal delay={90}><article><h3>By chat</h3><p>A quick message works just as well, from any screen, without hunting through menus.</p></article></Reveal>
          <Reveal delay={180}><article><h3>Always their call</h3><p>Nothing moves until they approve it. Help that sorts the problem out, not a queue.</p></article></Reveal>
        </div>
      </div></section>

      <div id="cards"><Cards ask={cardAsk}/></div>

      <section className="q-band q-dark q-crypto" id="crypto">
        <div className="q-wrap">
          <Reveal><h2>Buy it. Hold it.<br/>Send it.</h2></Reveal>
          <Reveal delay={90}><p className="q-lead">Crypto lives right next to the naira. No second app. No exchange to juggle.</p></Reveal>
        </div>
        <CryptoStage ask={coinAsk}/>
        <div className="q-wrap q-trio">
          <Reveal><article><h3>Buy</h3><p>Pay with naira and own crypto in minutes, at the price you were shown.</p></article></Reveal>
          <Reveal delay={90}><article><h3>Hold</h3><p>Bitcoin and digital dollars, kept safely beside the everyday balance.</p></article></Reveal>
          <Reveal delay={180}><article><h3>Send</h3><p>Move it to any wallet in the world whenever it’s needed.</p></article></Reveal>
        </div>
      </section>

      <section className="q-band q-paper"><div className="q-wrap">
        <Reveal><h2>Take the parts<br/>you need.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">Every piece is ready and they all work together. Use one, or use them all.</p></Reveal>
        <div className="q-everyday">{EVERYDAY.map(([title, text], i) => <Reveal key={title} delay={i * 60}><div className="q-everyday-row"><h3>{title}</h3><p>{text}</p></div></Reveal>)}</div>
      </div></section>

      <section className="q-band q-dark" id="for"><div className="q-wrap">
        <Reveal><h2>Built for what<br/>you’re building.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">No two are the same. Whatever yours does, the money side fits inside it. Pick yours.</p></Reveal>
        <Reveal delay={140}><Sectors/></Reveal>
        <Reveal className="q-dock"><div id="prompt">
          <div className="q-dock-row">
            <div>
              <h3>Already building? Keep going.</h3>
              <p className="q-dock-sub">One prompt for {TOOLS.slice(0, -1).join(", ")} or {TOOLS[TOOLS.length - 1]}. Paste it, add your bank address, and your tool does the rest.</p>
            </div>
            <div className="q-dock-actions">
              <button type="button" className="q-button q-button-white" onClick={() => { void copyPrompt(); }}>{copied ? <Check size={20}/> : <Copy size={20}/>} {copied ? "Prompt copied" : "Copy the prompt"}</button>
              <button type="button" className="q-dock-read" aria-expanded={reading} aria-controls="prompt-text" onClick={() => setReading(r => !r)}>{reading ? "Hide it" : "Read it"}</button>
            </div>
          </div>
          <p className="q-copy-status" role="status">{copyError ? "Copying isn’t available here. Open the prompt and copy it yourself." : copied ? "Ready to paste into your AI coding tool." : ""}</p>
          <div className="q-dock-more" id="prompt-text" data-open={reading} inert={!reading}><div><div className="q-prompt-code"><pre tabIndex={0} aria-label="Quarter integration prompt">{PROMPT}</pre></div></div></div>
          <Link to="/dashboard/install" className="q-text-link">Open the setup guide <ArrowUpRight size={18}/></Link>
        </div></Reveal>
      </div></section>

      <section className="q-band q-paper q-last"><div className="q-wrap">
        <Reveal><h2>Your idea.<br/>Your customers.<br/>Your fees.</h2></Reveal>
        <Reveal delay={90} className="q-last-row"><p className="q-lead">You set the prices. You keep what you add. See it working first, then go live under your own name.</p><Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link></Reveal>
      </div></section>
    </main>
    <footer className="q-footer q-dark"><div className="q-wrap">
      <div className="q-footer-top"><Link to="/quarter" aria-label="Quarter home"><Logo tone="white"/></Link><Link to="/dashboard" className="q-text-link">Business dashboard <ArrowUpRight size={18}/></Link></div>
      <div className="q-footer-bottom"><span>© 2026 HashIT App Limited</span><span className="q-footer-legal"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></span></div>
      <p className="q-footer-note">Quarter is a financial technology company, not a bank. Quarter does not itself hold a banking or payments licence. Accounts, cards, payments and crypto offered through Quarter are provided by licensed, regulated financial institutions that Quarter works with.</p>
    </div></footer>
  </div>;
}
