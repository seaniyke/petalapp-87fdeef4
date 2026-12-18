import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { ArrowUp, Mic, X } from "lucide-react";
import { askQuarterQuestion } from "@/lib/quarter-ask.functions";
import { heardText, speechListener, type Listener } from "@/lib/speech";

type Turn = { role: "user" | "assistant"; content: string; go?: string; failed?: boolean };
/** inline: sitting in the page. dock: moved to the bottom of the screen with the conversation. mini: a small button. */
type Mode = "inline" | "dock" | "mini";
/** Turns the page keeps and sends back with the next question. */
const KEEP = 8;
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Props = {
  surface: "landing" | "dashboard";
  /** True when the bar starts in the page (the front page). Otherwise it starts as the small button. */
  inline?: boolean;
  ideas: readonly string[];
  hint: string;
  placeholder: string;
  miniLabel: string;
  /** Takes the person to the place an answer points at. */
  onGo: (go: string) => void;
  /** Something to show under an answer, such as a button to sign up. */
  after?: (go: string, close: () => void) => ReactNode;
  /** Opens Custard AI's chat and voice. True when it opened; otherwise the bar answers itself. */
  assistant?: () => boolean;
  /** Lets a button elsewhere on the page start the helper: by voice, or open for typing. */
  control?: { current: { talk: () => void; chat: (start?: string) => void; ask: (question: string) => boolean } | null };
  /** True where the page has its own way in, so the small floating button stays away. */
  quiet?: boolean;
};

/**
 * The guide. A person types or says what they want; the bar moves to the bottom of the screen, answers there and
 * takes them to the right place, so nothing on the page is covered while they look.
 */
export function Copilot({ surface, inline = false, ideas, hint, placeholder, miniLabel, onGo, after, assistant, control, quiet = false }: Props) {
  const ask = useServerFn(askQuarterQuestion);
  const [mode, setMode] = useState<Mode>(inline ? "inline" : "mini");
  const [mounted, setMounted] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const listener = useRef<Listener | null>(null);
  const heard = useRef("");
  const thread = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const dockInput = useRef<HTMLInputElement>(null);
  const inView = useRef(true);
  /** Goes up when the person closes or starts again, so an answer still on its way is dropped. */
  const round = useRef(0);
  const modeNow = useRef(mode);
  modeNow.current = mode;

  // Stops listening without asking what was heard so far.
  function drop() { const r = listener.current; if (!r) return; r.onend = null; r.onresult = null; r.onerror = null; heard.current = ""; listener.current = null; r.abort(); }
  useEffect(() => { setMounted(true); setCanListen(speechListener() !== null); return drop; }, []);
  useEffect(() => { const el = thread.current; if (el) el.scrollTop = el.scrollHeight; }, [turns, busy, mode]);

  // Once the bar in the page scrolls away, the small button takes its place; it steps back when the bar returns.
  useEffect(() => {
    const el = slot.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      inView.current = Boolean(e?.isIntersecting);
      if (modeNow.current === "inline" && !inView.current) setMode("mini");
      else if (modeNow.current === "mini" && inView.current) setMode("inline");
    }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (mode !== "dock") return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  /** Moves the bar to the bottom of the screen, gliding from where it sat in the page. */
  function toDock(focus = false) {
    if (modeNow.current === "dock") { if (focus) dockInput.current?.focus(); return; }
    const from = modeNow.current === "inline" ? slot.current?.querySelector(".q-co-box")?.getBoundingClientRect() : null;
    flushSync(() => setMode("dock"));
    const el = dock.current;
    const to = el?.querySelector(".q-co-box")?.getBoundingClientRect();
    if (el && from && to && !calm()) {
      el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }], { duration: 640, easing: "cubic-bezier(.16, 1, .3, 1)" });
    }
    if (focus) dockInput.current?.focus();
  }

  async function send(question: string) {
    const q = question.trim().slice(0, 600);
    if (busy || q.length < 2) return;
    const next: Turn[] = [...turns, { role: "user", content: q }];
    setTurns(next); setText(""); setBusy(true);
    toDock();
    const mine = round.current;
    try {
      const messages = next.filter((t) => !t.failed).slice(-KEEP).map((t) => ({ role: t.role, content: t.content.slice(0, 600) }));
      // The conversation sent always starts with the person asking.
      while (messages[0] && messages[0].role !== "user") messages.shift();
      const r = await ask({ data: { surface, messages } });
      if (round.current !== mine) return;
      setTurns((t) => [...t, r.ok ? { role: "assistant", content: r.reply, go: r.go } : { role: "assistant", content: r.message, failed: true }]);
      if (r.ok && r.go !== "none") onGo(r.go);
    } catch {
      if (round.current !== mine) return;
      setTurns((t) => [...t, { role: "assistant", content: "I can't answer right now. Check your connection and ask again.", failed: true }]);
    }
    setBusy(false);
  }

  function listen() {
    if (listening) { listener.current?.stop(); return; }
    // Talking goes to Custard AI's assistant when it is there: it listens and speaks back.
    if (assistant?.()) return;
    const Make = speechListener();
    if (!Make) return;
    const rec = new Make();
    rec.lang = "en-NG"; rec.interimResults = true; rec.continuous = false;
    heard.current = "";
    rec.onresult = (e) => { const said = heardText(e); heard.current = said; setText(said); };
    rec.onerror = () => setListening(false);
    rec.onend = () => { setListening(false); listener.current = null; if (heard.current.trim().length > 1) void send(heard.current); };
    listener.current = rec;
    toDock(); setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }

  function close() {
    drop();
    round.current += 1; setBusy(false);
    setListening(false); setText("");
    setMode(inline && inView.current ? "inline" : "mini");
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text); };
  // The page's own mic and chat buttons. Without a microphone the mic opens the bar for typing instead of doing nothing.
  useEffect(() => {
    if (!control) return;
    control.current = {
      talk: () => { if (listening) listen(); else if (!assistant?.()) { if (speechListener()) listen(); else toDock(true); } },
      // Words to start from are put in the bar, ready to send; they never go anywhere on their own.
      chat: (start) => { if (start) { setText(start.slice(0, 600)); toDock(true); } else if (!assistant?.()) toDock(true); },
      // A request the person typed and sent themselves, from a box elsewhere on the page.
      // False while an earlier answer is still on its way, so the asker keeps the words.
      ask: (question) => { if (busy) return false; void send(question); return true; },
    };
    return () => { control.current = null; };
  });

  const box = (id: string, docked: boolean) => (
    <form className="q-co-box" onSubmit={submit} data-listening={listening}>
      <label className="q-co-sr" htmlFor={id}>{placeholder}</label>
      <input id={id} ref={docked ? dockInput : undefined} value={text} maxLength={600} autoComplete="off" enterKeyHint="send" placeholder={listening ? "Listening…" : placeholder} onChange={(e) => setText(e.target.value)}/>
      <div className="q-co-row">
        <span className="q-co-pair">
          {canListen || assistant ? <button type="button" className="q-co-round q-co-mic" onClick={listen} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Ask by voice"}>
            {listening ? <span className="q-co-bars" aria-hidden="true"><i/><i/><i/><i/><i/></span> : <Mic size={19}/>}
          </button> : null}
          <button type="submit" className="q-co-round q-co-send" disabled={busy || text.trim().length < 2} aria-label="Ask"><ArrowUp size={20} strokeWidth={2.4}/></button>
        </span>
      </div>
    </form>
  );

  const fresh = turns.length === 0 && !busy;
  return <>
    {inline ? <div className="q-co q-co-slot" ref={slot} data-away={mode !== "inline"} inert={mode !== "inline"}>{box("q-co-in", false)}</div> : null}
    {mounted && mode === "dock" ? createPortal(
      <div className="q-co q-co-dock" ref={dock} role="dialog" aria-label="Ask Quarter">
        <div className="q-co-card">
          <button type="button" className="q-co-close" onClick={close} aria-label="Close"><X size={17}/></button>
          <div className="q-co-thread" ref={thread} role="log" aria-live="polite">
            {fresh ? <p className="q-co-hint">{listening ? "Listening. Say what you’d like." : hint}</p> : null}
            {turns.map((t, i) => t.role === "user"
              ? <p key={i} className="q-co-me">{t.content}</p>
              : <div key={i} className="q-co-them"><p>{t.content}</p>{t.go && i === turns.length - 1 ? after?.(t.go, close) : null}</div>)}
            {busy ? <p className="q-co-wait" role="status"><span className="q-co-bars" aria-hidden="true"><i/><i/><i/><i/><i/></span><span className="q-co-sr">Quarter is answering</span></p> : null}
          </div>
          {fresh && !listening ? <div className="q-co-ideas">{ideas.map((x) => <button key={x} type="button" onClick={() => { void send(x); }}>{x}</button>)}</div> : null}
        </div>
        {box("q-co-dock-in", true)}
      </div>, document.body) : null}
    {mounted && mode === "mini" && !quiet ? createPortal(
      <button type="button" className="q-co q-co-mini" onClick={() => { if (!assistant?.()) toDock(true); }}><Mic size={18}/>{miniLabel}</button>, document.body) : null}
  </>;
}
