import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

type Bar = { label: string; value: number; on?: boolean };
/** Examples of what a business owner sees and does about their earnings: today's money, a question answered, their own price. */
export const DESK = [
  { kind: "Today", text: "Customers paid you 52 times today.", did: "Your share is in your earnings, ready to cash out.", act: "Cash out", done: "On its way to your bank", shape: "week", cap: "Earnings this week",
    bars: [{ label: "M", value: 52 }, { label: "T", value: 60 }, { label: "W", value: 66 }, { label: "T", value: 74 }, { label: "F", value: 90, on: true }, { label: "S", value: 0 }, { label: "S", value: 0 }] },
  { kind: "You asked", text: "“What earned the most this week?”", did: "Bills came first and cards second. The full report is open.", act: "See it", done: "Opened for you", shape: "rows", cap: "Where it came from",
    bars: [{ label: "Bills", value: 100, on: true }, { label: "Cards", value: 64 }, { label: "Transfers", value: 48 }, { label: "Crypto", value: 30 }] },
  { kind: "Your price", text: "You choose what a card costs.", did: "Quarter keeps its base price. What you add is yours.", act: "Save", done: "New price set", shape: "rows", cap: "What your customer pays",
    bars: [{ label: "Base", value: 46 }, { label: "Yours", value: 82, on: true }] },
] as const satisfies readonly { kind: string; text: string; did: string; act: string; done: string; shape: "rows" | "week"; cap: string; bars: readonly Bar[] }[];

/** How long each one stays up while it plays, and when the yes is shown as a tap. */
const SHOW_MS = 6400;
const TAP_MS = 2900;
const PRESS_MS = 3500;

export function Desk() {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const [tap, setTap] = useState(false);
  const [yes, setYes] = useState(false);
  const item = DESK[at] ?? DESK[0];
  const running = playing && seen;

  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => { setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: .35 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setYes(false); setTap(false); }, [at]);
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setAt(a => (a + 1) % DESK.length), SHOW_MS);
    return () => clearTimeout(id);
  }, [running, at]);
  useEffect(() => {
    if (!running || yes) return;
    const a = setTimeout(() => setTap(true), TAP_MS);
    const b = setTimeout(() => { setTap(false); setYes(true); }, PRESS_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [running, yes, at]);

  return <div className="q-desk q-stage" ref={box} data-live={seen}>
    <div className="q-beats" role="group" aria-label="Three examples">
      {DESK.map((x, i) => <button key={x.kind} type="button" aria-pressed={i === at} data-past={i < at} onClick={() => { setPlaying(false); setAt(i); }}>
        <i aria-hidden="true"><b key={`${at}-${running}`} data-running={running && i === at} style={{ animationDuration: `${SHOW_MS}ms` }}/></i>{x.kind}
      </button>)}
    </div>
    <div className="q-desk-card" key={at}>
      <strong>{item.text}</strong>
      <div className="q-chart q-glass" role="img" aria-label={item.cap}>
        <small>{item.cap}</small>
        {item.shape === "week"
          ? <div className="q-chart-week" aria-hidden="true">{item.bars.map((b, i) => <span key={i} data-on={"on" in b}><i style={{ "--q-v": b.value, "--q-i": i } as React.CSSProperties}/>{b.label}</span>)}</div>
          : <div className="q-chart-rows" aria-hidden="true">{item.bars.map((b, i) => <span key={i} data-on={"on" in b}>{b.label}<i style={{ "--q-v": b.value, "--q-i": i } as React.CSSProperties}/></span>)}</div>}
      </div>
      <div className="q-run-card q-glass">
        <small>{yes ? "Done" : "Your move"}</small>
        <p>{item.did}</p>
        <button type="button" className="q-run-act" data-tap={tap} data-done={yes} onClick={() => { setTap(false); setYes(true); }}>{yes ? <><Check size={16} strokeWidth={3}/> {item.done}</> : item.act}</button>
      </div>
    </div>
    <div className="q-for-foot">
      <span>Examples of a business dashboard.</span>
    </div>
  </div>;
}
