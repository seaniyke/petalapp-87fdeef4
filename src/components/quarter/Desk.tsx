import { useEffect, useRef, useState } from "react";
import { Check, Pause, Play } from "lucide-react";

type Bar = { label: string; value: number; on?: boolean };
/** Examples of what the helper brings a business owner: it noticed, it was asked, it remembered. */
export const DESK = [
  { kind: "It noticed", text: "Sign ups slowed at the identity step.", did: "Clearer photo guidance is ready for new customers.", act: "Use it", done: "Live for new customers", shape: "rows", cap: "Where new customers stop",
    bars: [{ label: "Signed up", value: 100 }, { label: "Phone", value: 88 }, { label: "Identity", value: 41, on: true }, { label: "First deposit", value: 36 }] },
  { kind: "You asked", text: "“Why did earnings dip on Tuesday?”", did: "Card loads were down a third. A weekend offer is drafted.", act: "Send it", done: "Going out on Saturday", shape: "week", cap: "Earnings this week",
    bars: [{ label: "M", value: 72 }, { label: "T", value: 40, on: true }, { label: "W", value: 66 }, { label: "T", value: 74 }, { label: "F", value: 82 }, { label: "S", value: 60 }, { label: "S", value: 54 }] },
  { kind: "It remembered", text: "Monday is price check day.", did: "Your dollar card costs less than three others. A new price is ready.", act: "Approve", done: "New price set", shape: "rows", cap: "What a dollar card costs",
    bars: [{ label: "Yours", value: 52, on: true }, { label: "Another", value: 70 }, { label: "Another", value: 78 }, { label: "Another", value: 92 }] },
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
        <small>{yes ? "Done" : "Ready for your yes"}</small>
        <p>{item.did}</p>
        <button type="button" className="q-run-act" data-tap={tap} data-done={yes} onClick={() => { setTap(false); setYes(true); }}>{yes ? <><Check size={16} strokeWidth={3}/> {item.done}</> : item.act}</button>
      </div>
    </div>
    <div className="q-for-foot">
      <span>Examples. Nothing happens without your yes.</span>
      <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause" : "Play"}</button>
    </div>
  </div>;
}
