import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUp, Mic, X } from "lucide-react";
import { askQuarterQuestion } from "@/lib/quarter-ask.functions";
import { heardText, speechListener, type Listener } from "@/lib/speech";

type Go = "none" | "ways" | "tour" | "cards" | "crypto" | "prompt" | "start";
type Turn = { role: "user" | "assistant"; content: string; go?: Go; failed?: boolean };

const IDEAS = ["What is Quarter?", "How do I add it to my app?", "How does crypto work?", "How do I earn?"] as const;
const GO: Record<Exclude<Go, "none" | "start">, { label: string; href: string }> = {
  ways: { label: "See both ways to launch", href: "#your-way" },
  tour: { label: "Watch the helper work", href: "#tour" },
  cards: { label: "See the cards", href: "#cards" },
  crypto: { label: "Try the crypto", href: "#crypto" },
  prompt: { label: "Get the prompt", href: "#prompt" },
};
/** Turns the page keeps and sends back with the next question. */
const KEEP = 8;

/**
 * The bar under the headline. A visitor types or says a question and Quarter answers right there,
 * then points to the part of the page that shows it. `onOpen` tells the hero to make room.
 */
export function HeroAsk({ onOpen }: { onOpen: (open: boolean) => void }) {
  const ask = useServerFn(askQuarterQuestion);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const listener = useRef<Listener | null>(null);
  const heard = useRef("");
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Stops listening without asking what was heard so far.
  function drop() { const r = listener.current; if (!r) return; r.onend = null; r.onresult = null; r.onerror = null; heard.current = ""; listener.current = null; r.abort(); }
  useEffect(() => { setCanListen(speechListener() !== null); return drop; }, []);
  useEffect(() => { onOpen(open); }, [open, onOpen]);
  useEffect(() => { const el = thread.current; if (el) el.scrollTop = el.scrollHeight; }, [turns, busy]);

  async function send(question: string) {
    const q = question.trim().slice(0, 600);
    if (busy || q.length < 2) return;
    const next: Turn[] = [...turns, { role: "user", content: q }];
    setTurns(next); setText(""); setBusy(true); setOpen(true);
    try {
      const messages = next.filter((t) => !t.failed).slice(-KEEP).map((t) => ({ role: t.role, content: t.content.slice(0, 600) }));
      // The conversation sent always starts with the visitor.
      while (messages[0] && messages[0].role !== "user") messages.shift();
      const r = await ask({ data: { messages } });
      setTurns((t) => [...t, r.ok ? { role: "assistant", content: r.reply, go: r.go } : { role: "assistant", content: r.message, failed: true }]);
    } catch {
      setTurns((t) => [...t, { role: "assistant", content: "I can't answer right now. Check your connection and ask again.", failed: true }]);
    }
    setBusy(false);
  }

  function listen() {
    if (listening) { listener.current?.stop(); return; }
    const Make = speechListener();
    if (!Make) return;
    const rec = new Make();
    rec.lang = "en-NG"; rec.interimResults = true; rec.continuous = false;
    heard.current = "";
    rec.onresult = (e) => { const said = heardText(e); heard.current = said; setText(said); };
    rec.onerror = () => setListening(false);
    rec.onend = () => { setListening(false); listener.current = null; if (heard.current.trim().length > 1) void send(heard.current); };
    listener.current = rec;
    setOpen(true); setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }

  function close() {
    drop();
    setOpen(false); setListening(false); setText("");
    input.current?.blur();
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text); };

  return <div className="q-ask" data-open={open}>
    {open ? <div className="q-ask-panel">
      <div className="q-ask-thread" ref={thread} role="log" aria-live="polite" aria-label="Your conversation with Quarter">
        {turns.length === 0 && !busy ? <p className="q-ask-hint">{listening ? "Listening. Say what you’d like to know." : "Ask anything about launching your own bank, or pick one."}</p> : null}
        {turns.map((t, i) => t.role === "user"
          ? <p key={i} className="q-ask-me">{t.content}</p>
          : <div key={i} className="q-ask-them">
              <p>{t.content}</p>
              {t.go === "start" ? <Link to="/dashboard" className="q-ask-go">Create your account <ArrowRight size={17}/></Link>
                : t.go && t.go !== "none" ? <a href={GO[t.go].href} className="q-ask-go" onClick={close}>{GO[t.go].label} <ArrowRight size={17}/></a> : null}
            </div>)}
        {busy ? <p className="q-ask-wait" role="status"><span className="q-voice" aria-hidden="true"><i/><i/><i/><i/><i/></span><span className="q-sr">Quarter is answering</span></p> : null}
      </div>
      {turns.length === 0 && !busy ? <div className="q-ask-ideas">{IDEAS.map((x) => <button key={x} type="button" onClick={() => { void send(x); }}>{x}</button>)}</div> : null}
    </div> : null}
    <form className="q-ask-bar" onSubmit={submit} data-listening={listening}>
      {canListen ? <button type="button" className="q-ask-mic" onClick={listen} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Ask by voice"}>
        {listening ? <span className="q-voice" aria-hidden="true"><i/><i/><i/><i/><i/></span> : <Mic size={20}/>}
      </button> : null}
      <label className="q-sr" htmlFor="q-ask-input">Ask Quarter a question</label>
      <input id="q-ask-input" ref={input} value={text} maxLength={600} autoComplete="off" enterKeyHint="send" placeholder={listening ? "Listening…" : "Ask Quarter anything"} onFocus={() => setOpen(true)} onChange={(e) => setText(e.target.value)}/>
      {open ? <button type="button" className="q-ask-close" onClick={close} aria-label="Close the conversation"><X size={18}/></button> : null}
      <button type="submit" className="q-ask-send" disabled={busy || text.trim().length < 2} aria-label="Ask"><ArrowUp size={20} strokeWidth={2.6}/></button>
    </form>
  </div>;
}
