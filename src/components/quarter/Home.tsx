import { Link, useNavigate } from "@tanstack/react-router";
import { quarterPrompt } from "./prompt";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, ArrowUpRight, BatteryFull, Bell, Bitcoin, Camera, Check, Clock, Copy, CreditCard, Home, Image as Picture, Mic, Paperclip, Pause, Play, Plus, Send, Signal, Wifi, X, Zap } from "lucide-react";
import { toolNames } from "@/lib/guide-bridge";
import { FILE_ACCEPT, fileRefusal, keepFiles } from "@/lib/quarter-files";
import { keepIdea } from "@/lib/quarter-idea";
import { heardText, speechListener, type Listener } from "@/lib/speech";
import { useGuideBridge } from "@/lib/use-guide-bridge";
import { Logo, QUARTER_LINKS } from "./brand";
import { CryptoStage, type CoinAsk } from "./Crypto";
import { Desk } from "./Desk";
import { Sectors } from "./Sectors";
import { Wallets } from "./Wallets";

export const QUARTER_TITLE = "Quarter | Launch financial services in Nigeria";
export const QUARTER_DESCRIPTION = "Launch financial services in Nigeria with founder assistance and customer support built in. Identity checks, accounts, cards, crypto, bills and dollar accounts, all under your brand.";
export { QUARTER_LINKS, QUARTER_SHARE_META } from "./brand";

const PROMPT = quarterPrompt();

// Illustrative moments from a customer's day, shown on the phone: they ask, approve, and it is done.
const START_BALANCE = "₦229,250.00";
const SCENES = [
  { tab: "Card declined", line: "It finds out why and fixes it.", first: false, said: "Why did my card decline?", title: "Add $20 to your card", detail: "It was short. Paid from naira.", done: "Loaded. Try it again.", balance: "₦198,250.00", row: { name: "Dollar card", note: "Top up", amount: "+ $20.00", plus: true } },
  { tab: "Send money", line: "They say who and how much.", first: false, said: "Send 20,000 to Chidi.", title: "Send ₦20,000", detail: "Chidi Okafor", done: "Sent. Chidi has it.", balance: "₦178,250.00", row: { name: "Chidi Okafor", note: "Transfer", amount: "− ₦20,000", plus: false } },
  { tab: "A reminder", line: "It speaks up before the lights go out.", first: true, said: "Your light is almost out. Top up 5,000?", title: "Electricity ₦5,000", detail: "Home meter", done: "Paid. Token sent to you.", balance: "₦173,250.00", row: { name: "Electricity", note: "Bill", amount: "− ₦5,000", plus: false } },
  { tab: "Buy crypto", line: "Straight from the naira balance.", first: false, said: "Buy 30 dollars of USDT.", title: "Buy 30.00 USDT", detail: "Paid from naira", done: "Bought. It’s in your wallet.", balance: "₦126,750.00", row: { name: "USDT bought", note: "Crypto", amount: "+ 30.00 USDT", plus: true } },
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
  Naira: "Give every customer a naira card for shops and online checkouts. You choose what it costs.",
  Dollar: "A dollar card for everything a naira card gets declined on. You choose what it costs.",
} as const;
type CardKind = keyof typeof CARD_COPY;

// What every business stands on, and what each one chooses to add.
const CORE = [
  ["Sign in", "Safe customer sign in with payment PINs."],
  ["Identity checks", "Levels 0 to 3. Identity, document, face and screening checks, already built in."],
  ["Accounts & transfers", "An account number in each customer’s name. Send and receive naira."],
  ["Bills", "Your customers pay for airtime, data, electricity and TV inside your app."],
  ["Customer support", "A voice and chat helper inside your app to answer questions and help resolve problems."],
] as const;
const EXTRAS = [
  ["Cards", "Naira cards that spend from the account balance, and dollar cards for paying abroad."],
  ["Crypto", "Your customers buy, hold and send crypto with naira. You add your fee and keep all of it."],
  ["Multicurrency wallets", "Coming soon. More currencies for your customers, in one place."],
] as const;

const STARTERS = [
  { label: "A neobank", idea: "Build a neobank with accounts, transfers, cards and customer support under my brand." },
  { label: "A crypto app", idea: "Build a crypto app where customers can buy, hold and send crypto, with naira accounts and customer support." },
  { label: "Dollar cards", idea: "Build an app for dollar accounts and dollar cards, with customer support included." },
  { label: "My own idea", idea: "I want to add financial services to my business. Help me shape the experience for my customers." },
] as const;

// What the box writes by itself while it is empty: the products people in Nigeria ask for most.
const TYPED = [
  "A neobank with an account number in every customer’s name",
  "A crypto app to buy and sell USDT with naira",
  "Dollar cards that work on Netflix, Spotify and Apple",
  "A savings app where people put money aside every week",
  "A bills app for airtime, data, electricity and TV",
  "A payroll app that pays every staff salary on the 25th",
  "A dollar account for freelancers who get paid from abroad",
  "A school fees wallet that parents top up by transfer",
  "A wallet inside my delivery app so riders get paid at once",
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

const PARTS: Record<string, string> = { ways: "for", tour: "tour", cards: "cards", crypto: "crypto", prompt: "prompt" };
/** Brings the part of the page an answer is about into view. */
function showPart(go: string): boolean {
  const el = document.getElementById(PARTS[go] ?? "");
  el?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  return el !== null;
}

/** Writes each line a letter at a time, holds it, rubs it out and moves to the next, for as long as `on` is true. */
function useTyped(lines: readonly string[], on: boolean): string {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!on) { setText(""); return; }
    let line = 0, at = 0, back = false;
    let id: ReturnType<typeof setTimeout>;
    const step = () => {
      const full = lines[line] ?? "";
      if (!back) {
        at += 1; setText(full.slice(0, at));
        if (at >= full.length) { back = true; id = setTimeout(step, 1900); } else id = setTimeout(step, 30 + Math.random() * 38);
      } else {
        at = Math.max(0, at - 2); setText(full.slice(0, at));
        if (at === 0) { back = false; line = (line + 1) % lines.length; id = setTimeout(step, 420); } else id = setTimeout(step, 13);
      }
    };
    id = setTimeout(step, 900);
    return () => clearTimeout(id);
  }, [on, lines]);
  return text;
}

function Hero() {
  const navigate = useNavigate();
  const [idea, setIdea] = useState("");
  // The mic only types what is said into the box, using the visitor's own browser. Nothing answers back.
  const [canHear, setCanHear] = useState(false);
  const [hearing, setHearing] = useState(false);
  const ear = useRef<Listener | null>(null);
  const before = useRef("");
  useEffect(() => { setCanHear(speechListener() !== null); return () => ear.current?.abort(); }, []);
  function listen() {
    if (ear.current) { ear.current.stop(); return; }
    const Make = speechListener();
    if (!Make) return;
    const l = new Make();
    l.lang = "en-NG"; l.interimResults = true; l.continuous = false;
    before.current = idea.trim();
    l.onresult = (e) => setIdea(`${before.current} ${heardText(e)}`.trim().slice(0, 600));
    const over = () => { ear.current = null; setHearing(false); };
    l.onend = over; l.onerror = over;
    ear.current = l; setHearing(true);
    try { l.start(); } catch { over(); }
  }
  // The box writes ideas by itself until the visitor touches it. Touching the box is what stops it.
  const [auto, setAuto] = useState(false);
  useEffect(() => { setAuto(!reducedMotion()); }, []);
  const typed = useTyped(TYPED, auto && idea === "" && !hearing);
  const writing = auto && idea === "" && !hearing;

  // Pictures and files chosen here stay in this browser and go with the visitor to their dashboard.
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const camera = useRef<HTMLInputElement>(null), photos = useRef<HTMLInputElement>(null), docs = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (e.target instanceof Node && !box.current?.contains(e.target)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [menu]);
  function add(input: HTMLInputElement) {
    const next = [...files];
    let refused: string | null = null;
    for (const f of Array.from(input.files ?? [])) {
      if (next.some((x) => x.name === f.name && x.size === f.size)) continue;
      const no = fileRefusal(f, next.length);
      if (no) refused = no; else next.push(f);
    }
    input.value = "";
    setFiles(next); setNote(refused); setMenu(false); setAuto(false);
  }
  const SOURCES = [["Camera", Camera, camera], ["Photos", Picture, photos], ["Files", Paperclip, docs]] as const;

  // What they typed and attached goes with them to sign up, and is waiting in their dashboard afterwards.
  const leaving = useRef(false);
  function go() {
    if (leaving.current) return;
    leaving.current = true;
    ear.current?.abort(); keepIdea(idea);
    void keepFiles(files).finally(() => { void navigate({ to: "/dashboard" }); });
  }
  function start(e: FormEvent) { e.preventDefault(); go(); }
  const ready = idea.trim().length > 1 || files.length > 0;
  return <section className="q-hero">
    <div className="q-hero-sky" aria-hidden="true"><i/><i/></div>
    <div className="q-hero-copy q-wrap">
      <h1>Build intelligent financial products.</h1>
      <form className="q-console" onSubmit={start} ref={box}>
        {menu && <div className="q-console-menu" role="menu" aria-label="Attach">
          {SOURCES.map(([label, Icon, input]) => <button key={label} type="button" role="menuitem" onClick={() => input.current?.click()}><i><Icon size={21} strokeWidth={1.8}/></i>{label}</button>)}
        </div>}
        <div className="q-console-field">
          <label className="q-co-sr" htmlFor="q-idea">Describe what you want to build</label>
          <textarea id="q-idea" rows={2} value={idea} maxLength={600} autoComplete="off" enterKeyHint="go" placeholder={hearing ? "Listening. Say what you want to build" : writing ? "" : "Describe what you want to build"} onChange={(e) => setIdea(e.target.value)} onFocus={() => setAuto(false)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } }}/>
          {writing && <span className="q-console-typed" aria-hidden="true">{typed}<i/></span>}
        </div>
        {files.length > 0 && <ul className="q-console-files" aria-label="Attached">
          {files.map((f) => <li key={`${f.name}-${f.size}`}><Paperclip size={14}/><span>{f.name}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => { setFiles(files.filter((x) => x !== f)); setNote(null); }}><X size={14}/></button></li>)}
        </ul>}
        {note && <p className="q-console-note" role="status">{note}</p>}
        <div className="q-console-row">
          <button type="button" className="q-console-round q-console-add" aria-haspopup="menu" aria-expanded={menu} aria-label={menu ? "Close" : "Attach a picture or a file"} onClick={() => setMenu((m) => !m)}><Plus size={22} strokeWidth={1.9}/></button>
          {canHear && <button type="button" className="q-console-round" aria-pressed={hearing} aria-label={hearing ? "Stop listening" : "Speak your idea"} onClick={listen}>{hearing ? <span className="q-co-bars" aria-hidden="true"><i/><i/><i/><i/><i/></span> : <Mic size={19}/>}</button>}
          <button type="submit" className="q-console-round q-console-go" data-ready={ready} aria-label="Start building"><ArrowUp size={20} strokeWidth={2.5}/></button>
        </div>
        <input ref={camera} className="q-co-sr" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.currentTarget)}/>
        <input ref={photos} className="q-co-sr" type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/gif" multiple tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.currentTarget)}/>
        <input ref={docs} className="q-co-sr" type="file" accept={FILE_ACCEPT} multiple tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.currentTarget)}/>
      </form>
      <div className="q-starters" role="group" aria-label="Ideas to start with">{STARTERS.map(x => <button key={x.label} type="button" onClick={() => { setIdea(x.idea); document.getElementById("q-idea")?.focus(); }}>{x.label}</button>)}</div>
      <Link to="/dashboard" className="q-hero-free">Or use the ready made bank</Link>
    </div>
  </section>;
}

function Demo({ compact = false }: { compact?: boolean }) {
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
  return <div className={`q-demo${compact ? " q-demo-compact" : ""}`} ref={stage}>
    {!compact && <div className="q-demo-list">
      {SCENES.map((x, i) => <button key={x.tab} type="button" className="q-demo-step" aria-pressed={i === index} onClick={() => { setIndex(i); setPhase(playing ? 0 : 3); }}>
        <strong>{x.tab}</strong><span>{x.line}</span>
        <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${SCENE_MS}ms` }}/>}</i>
      </button>)}
      <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause the tour" : "Play the tour"}</button>
    </div>}
    <div className="q-phone" role="img" aria-label={scene.first ? `${scene.tab}. The helper says “${scene.said}”, the customer approves, and it is done.` : `${scene.tab}. The customer says “${scene.said}”, approves, and it is done.`}>
      <div className="q-phone-screen" aria-hidden="true">
        <div className="q-ios-status"><span>9:41</span><i className="q-ios-island"/><span className="q-ios-icons"><Signal size={14} strokeWidth={3}/><Wifi size={14} strokeWidth={3}/><BatteryFull size={18} strokeWidth={2.4}/></span></div>
        <div className="q-app-head"><span className="q-phone-brand"><b>YB</b><span><small>Good morning</small>Ada</span></span><span className="q-app-bell"><Bell size={16}/></span></div>
        <div className="q-app-balance">
          <span>Naira balance</span><strong key={balance}>{balance}</strong>
          <div className="q-app-pockets"><span><small>Dollar card</small>{done > 0 ? "$24.00" : "$4.00"}</span><span><small>USDT</small>{done > 3 ? "30.00" : "0.00"}</span></div>
        </div>
        <div className="q-phone-actions">{ACTIONS.map(([label, Icon]) => <span key={label}><i><Icon size={17}/></i>{label}</span>)}</div>
        <div className="q-app-feed">
          <h4>Today</h4>
          {rows.map(r => <div className="q-app-row" key={r.name}><i>{r.name.slice(0, 1)}</i><span><b>{r.name}</b><small>{r.note}</small></span><em>{r.amount}</em></div>)}
        </div>
        <div className="q-app-tabs">{TABS.map(([label, Icon], i) => <span key={label} data-on={i === 0}><Icon size={19}/>{label}</span>)}</div>
        <div className="q-talk" data-show={!open}><Mic size={15}/> Talk to us</div>
        <div className="q-helper" data-open={open}>
          <div className="q-helper-top"><span className="q-helper-who"><b>Z</b>Zuri</span><i><X size={14}/></i></div>
          <div className="q-helper-orb" data-small={phase >= 2}>{phase <= 1 ? <span className="q-voice"><i/><i/><i/><i/><i/></span> : phase >= 3 ? <Check size={22} strokeWidth={3}/> : <Mic size={20}/>}</div>
          <p className="q-helper-said" key={`s${index}`}>{scene.first ? scene.said : `“${scene.said}”`}</p>
          {phase >= 2 && <div className="q-helper-card">
            <small>{phase >= 3 ? scene.done : "Ready when you are"}</small><strong>{scene.title}</strong><span>{scene.detail}</span>
            <b className="q-helper-approve" data-done={phase >= 3}>{phase >= 3 ? <><Check size={15} strokeWidth={3}/> Approved</> : "Approve"}</b>
          </div>}
        </div>
      </div>
    </div>
    {compact && <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause preview" : "Play preview"}</button>}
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
  const [held, setHeld] = useState(true);
  useEffect(() => { setHeld(reducedMotion()); }, []);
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
  return <section className="q-band q-dark q-cards" data-paused={held}>
    <div className="q-wrap">
      <Reveal><h2>Cards for your<br/>customers.</h2></Reveal>
      <Reveal delay={90} className="q-lead-row">
        <p className="q-lead" key={kind}>{CARD_COPY[kind]}</p>
        <div className="q-segment" aria-label="Card type">{(Object.keys(CARD_COPY) as CardKind[]).map(x => <button key={x} type="button" aria-pressed={kind === x} onClick={() => setKind(x)}>{x === "Dollar" ? "USD" : x} card{x === "Dollar" && <small className="q-coming">Coming soon</small>}</button>)}</div>
      </Reveal>
      <button type="button" className="q-motion-control" onClick={() => setHeld(h => !h)}>{held ? <Play size={16}/> : <Pause size={16}/>} {held ? "Play cards" : "Pause cards"}</button>
    </div>
    <Reveal className="q-deck"><div ref={stage}><Tilt><div className="q-deck-stack">
      {FINISHES.map((finish, i) => {
        const slot = (((i - turn) % FINISHES.length) + FINISHES.length) % FINISHES.length;
        return <button key={finish} type="button" className={`q-card q-card-${finish}`} data-slot={slot} data-moved={turn > 0 && slot === FINISHES.length - 1} onClick={() => { setTurn(t => t + slot); setHeld(true); }} aria-label={`Bring the ${finish} card forward`}>
          <span className="q-card-mark">Qtr</span>
          <span className="q-card-kind" key={kind}>{kind === "Dollar" ? "USD" : kind}{kind === "Dollar" && <small>Coming soon</small>}</span>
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
        <nav className="q-nav" aria-label="Main"><a href="#cards">Cards</a><a href="#crypto">Crypto</a><a href="#wallets">Wallets</a><a href="#tour">The helper</a></nav>
        <Link to="/dashboard" className="q-signin">Sign in</Link>
        <Link to="/dashboard" className="q-button q-button-white q-header-launch">Start building</Link>
        <button type="button" className="q-menu" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu(!menu)}><i/><i/></button>
      </div>
      {menu && <nav className="q-drawer" aria-label="Menu"><a href="#cards" onClick={close}>Cards</a><a href="#crypto" onClick={close}>Crypto</a><a href="#wallets" onClick={close}>Wallets</a><a href="#tour" onClick={close}>The helper</a><Link to="/dashboard" onClick={close}>Sign in</Link></nav>}
    </header>
    <main id="main">
      <Hero/>

      <section className="q-partners q-dark" aria-label="Businesses using Quarter"><div className="q-wrap"><p>Products built on regulated infrastructure</p><div className="q-partner-marks"><span className="q-keshpay">KeshPay</span><span className="q-monex">monex</span><span className="q-paynaija">PayNaija</span></div></div></section>

      <section className="q-band q-paper" id="for"><div className="q-wrap">
        <Reveal><h2>Regulated infrastructure.<br/>Built into your product.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">Describe what you need. Quarter builds the software and plugs in licensed accounts, cards, crypto, identity, and liquidity to match.</p></Reveal>
        <Reveal delay={140}><Sectors/></Reveal>
      </div></section>

      <div id="cards"><Cards ask={cardAsk}/></div>

      <section className="q-band q-dark q-crypto" id="crypto">
        <div className="q-wrap">
          <Reveal><h2>Crypto, inside<br/>your app.</h2></Reveal>
          <Reveal delay={90}><p className="q-lead">Your customers buy, hold and send without leaving you. You add your fee and keep all of it.</p></Reveal>
        </div>
        <CryptoStage ask={coinAsk}/>
        <div className="q-wrap q-trio">
          <Reveal><article><h3>In your app</h3><p>No second app and no exchange to send them to.</p></article></Reveal>
          <Reveal delay={90}><article><h3>Paid in naira</h3><p>Straight from their balance, at the price they were shown.</p></article></Reveal>
          <Reveal delay={180}><article><h3>You earn on it</h3><p>Add your own fee to every exchange. It is all yours.</p></article></Reveal>
        </div>
      </section>

      <Wallets/>

      <section className="q-band q-dark" id="run"><div className="q-wrap q-run">
        <div>
          <Reveal><h2>It doesn’t wait<br/>to be asked.</h2></Reveal>
          <Reveal delay={90}><p className="q-lead">A cofounder that knows your business. It spots what needs attention, gets the next step ready and waits for your yes.</p></Reveal>
        </div>
        <Reveal delay={140}><Desk/></Reveal>
      </div></section>

      <section className="q-band q-paper" id="tour"><div className="q-wrap">
        <Reveal><h2>Your customers<br/>get one too.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">A helper inside your app. It finds the problem and gets the fix ready. They only approve.</p></Reveal>
        <Reveal delay={140}><Demo/></Reveal>
      </div></section>

      <section className="q-band q-paper"><div className="q-wrap">
        <Reveal><h2>One foundation.<br/>Your pick on top.</h2></Reveal>
        <Reveal delay={90}><p className="q-lead">Every business stands on the same ground. Then you add what yours needs.</p></Reveal>
        {([["Comes with everything", CORE], ["Add what fits", EXTRAS]] as const).map(([cap, rows]) => <div key={cap}>
          <Reveal><p className="q-everyday-cap">{cap}</p></Reveal>
          <div className="q-everyday">{rows.map(([title, text], i) => <Reveal key={title} delay={i * 60}><div className="q-everyday-row"><h3>{title}</h3><p>{text}</p></div></Reveal>)}</div>
        </div>)}
      </div></section>

      <section className="q-band q-dark"><div className="q-wrap">
        <Reveal className="q-dock q-dock-own"><div id="prompt">
          <div className="q-dock-row">
            <div>
              <h3>Already building? Keep going.</h3>
              <p className="q-dock-sub">Keep your app. Copy the prompt into the tool you already use.</p>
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
        <Reveal><h2>You lead.<br/>We help you run it.</h2></Reveal>
        <Reveal delay={90} className="q-last-row"><p className="q-lead">Help for you. Support for your customers. Your brand, your prices, your business.</p><Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link></Reveal>
      </div></section>
    </main>
    <footer className="q-footer q-dark"><div className="q-wrap">
      <div className="q-footer-top"><Link to="/quarter" aria-label="Quarter home"><Logo tone="white"/></Link><Link to="/dashboard" className="q-text-link">Business dashboard <ArrowUpRight size={18}/></Link></div>
      <div className="q-footer-bottom"><span>© 2026 HashIT App Limited</span><span className="q-footer-legal"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></span></div>
      <p className="q-footer-note">Quarter is a financial technology company, not a bank. Quarter does not itself hold a banking or payments licence. Accounts, cards, payments and crypto offered through Quarter are provided by licensed, regulated financial institutions that Quarter works with.</p>
    </div></footer>
  </div>;
}
