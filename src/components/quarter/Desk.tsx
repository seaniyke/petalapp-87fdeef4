import { useEffect, useRef, useState, type CSSProperties } from "react";
import { START_VOLUME, STREAMS, VOLUMES, count, earned, money, short, type Money } from "@/lib/quarter-earn-example";

const STRIP = [9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;
const SIGN: Record<Money, [string, string]> = { ngn: ["₦", ""], usd: ["$", ""], usdt: ["", "USDT"] };

/** A counter whose digits each turn on their own drum, right to left. Places are kept by their distance from the right so a growing number never re-spins. */
function Odometer({ value, kind }: { value: number; kind: Money }) {
  const text = count(value), [before, after] = SIGN[kind];
  const places = [...text].reverse().map((c, i) => c === ","
    ? <span className="q-odo-gap" key={`c${i}`}>,</span>
    : <span className="q-odo-digit" key={`d${i}`} style={{ "--d": Number(c) + 1, "--i": i } as CSSProperties}><span>{STRIP.map((n, j) => <span key={j}>{n}</span>)}</span></span>).reverse();
  return <div className="q-odo" data-testid="example-earnings" data-value={money(value, kind)} style={{ "--n": text.length + (before ? .8 : 0) + (after ? 3.4 : 0) } as CSSProperties}>
    <span className="q-co-sr">{money(value, kind)}</span>
    <span className="q-odo-row" aria-hidden="true">{before && <span className="q-odo-sign">{before}</span>}{places}{after && <span className="q-odo-tail">{after}</span>}</span>
  </div>;
}

/** Earnings example: one service at a time, two things to drag. It plays by itself until someone touches it. */
export function Desk() {
  const box = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [vol, setVol] = useState<number>(START_VOLUME);
  const [knobs, setKnobs] = useState<number[]>(() => STREAMS.map(s => s.knob.start));
  const [auto, setAuto] = useState(false);
  const [seen, setSeen] = useState(false);
  const [ink, setInk] = useState<{ x: number; w: number } | null>(null);
  const stream = STREAMS[at] ?? STREAMS[0]!;
  const volume = VOLUMES[vol] ?? VOLUMES[0];
  const step = knobs[at] ?? stream.knob.start;
  const knob = stream.knob.values[step] ?? 0;
  const last = VOLUMES.length - 1, top = stream.knob.values.length - 1;

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    setAuto(!motion.matches);
    const calm = () => { if (motion.matches) setAuto(false); };
    motion.addEventListener("change", calm);
    const observer = new IntersectionObserver(([entry]) => setSeen(Boolean(entry?.isIntersecting)), { threshold: .4 });
    if (box.current) observer.observe(box.current);
    return () => { observer.disconnect(); motion.removeEventListener("change", calm); };
  }, []);
  // Climb to a million, then move to the next service.
  useEffect(() => {
    if (!auto || !seen) return;
    const id = window.setTimeout(() => {
      if (vol < last) setVol(vol + 1); else { setAt((at + 1) % STREAMS.length); setVol(1); }
    }, vol === last ? 2600 : 1500);
    return () => window.clearTimeout(id);
  }, [auto, seen, vol, at, last]);
  // The line under the chosen service slides to it, and the row brings it into view without moving the page.
  useEffect(() => {
    const strip = row.current;
    if (!strip) return;
    function place() {
      const tab = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!strip || !tab) return;
      setInk({ x: tab.offsetLeft, w: tab.offsetWidth });
      strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
    }
    place();
    void document.fonts?.ready.then(place);
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [at]);

  function pick(i: number) { setAuto(false); setAt(i); }
  function turn(i: number) { setAuto(false); setKnobs(all => all.map((v, j) => j === at ? i : v)); }
  return <div className="q-earn" ref={box} data-playing={auto && seen}>
    <div className="q-earn-tabs" role="tablist" aria-label="Choose a service" ref={row}>
      {STREAMS.map((s, i) => <button key={s.id} type="button" role="tab" aria-selected={i === at} onClick={() => pick(i)}>{s.name}{s.soon && <small>Soon</small>}</button>)}
      <i className="q-earn-ink" aria-hidden="true" style={ink ? { "--x": `${ink.x}px`, "--w": ink.w, opacity: 1 } as CSSProperties : undefined}/>
    </div>
    <div className="q-earn-body" role="tabpanel" aria-label={stream.name}>
      <div className="q-earn-main">
        <p className="q-earn-say"><b>{count(volume)}</b> {stream.unit}</p>
        <Odometer value={earned(stream, volume, knob)} kind={stream.money}/>
        <p className="q-earn-each">You make <b>{money(stream.each(knob), stream.money)}</b> on each one{stream.soon ? ". Coming soon." : "."}</p>
      </div>
      <div className="q-earn-set">
        <div className="q-earn-field">
          <div><label htmlFor="earn-volume">How many</label><output htmlFor="earn-volume">{count(volume)}</output></div>
          <input id="earn-volume" type="range" min={0} max={last} step={1} value={vol} aria-valuetext={count(volume)} style={{ "--p": `${vol / last * 100}%` } as CSSProperties} onChange={e => { setAuto(false); setVol(Number(e.target.value)); }}/>
          <div className="q-earn-marks" aria-hidden="true">{VOLUMES.map((v, i) => <span key={v} data-on={i <= vol}>{short(v)}</span>)}</div>
        </div>
        <div className="q-earn-field">
          <div><label htmlFor="earn-knob">{stream.knob.label}</label><output htmlFor="earn-knob">{money(knob, stream.knob.money)}</output></div>
          <input id="earn-knob" type="range" min={0} max={top} step={1} value={step} aria-valuetext={money(knob, stream.knob.money)} style={{ "--p": `${step / top * 100}%` } as CSSProperties} onChange={e => turn(Number(e.target.value))}/>
        </div>
      </div>
    </div>
    <p className="q-earn-foot">An example, not a promise. Your prices and your customers decide what you make.</p>
  </div>;
}
