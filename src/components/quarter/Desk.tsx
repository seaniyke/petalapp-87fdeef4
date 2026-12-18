import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

/** Examples of what the helper brings a business owner: it noticed, it was asked, it remembered. */
export const DESK = [
  { kind: "It noticed", text: "Sign ups slowed at the identity step.", did: "Clearer photo guidance is ready for new customers.", act: "Use it", done: "Live for new customers" },
  { kind: "You asked", text: "“Why did earnings dip on Tuesday?”", did: "Card loads were down a third. A weekend offer is drafted.", act: "Send it", done: "Going out on Saturday" },
  { kind: "It remembered", text: "Monday is price check day.", did: "Your dollar card costs less than three others. A new price is ready.", act: "Approve", done: "New price set" },
] as const;

/** The first two are approved by themselves, once, so a visitor sees it happen. The last waits for a tap. */
const SHOW_MS = [1700, 3600] as const;

export function Desk() {
  const box = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState<readonly boolean[]>(DESK.map(() => false));
  const played = useRef(false);
  const yes = (i: number) => setDone(d => d.map((x, j) => x || j === i));
  useEffect(() => {
    const el = box.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || played.current) return;
      played.current = true; observer.disconnect();
      SHOW_MS.forEach((ms, i) => timers.push(setTimeout(() => yes(i), ms)));
    }, { threshold: .45 });
    observer.observe(el);
    return () => { observer.disconnect(); timers.forEach(clearTimeout); };
  }, []);
  return <div className="q-desk" ref={box}>
    {DESK.map((x, i) => <div className="q-desk-row" key={x.kind} data-done={done[i] ?? false}>
      <small>{x.kind}</small>
      <strong>{x.text}</strong>
      <p>{x.did}</p>
      {done[i] ? <span className="q-desk-done" role="status"><Check size={17} strokeWidth={3.2}/> {x.done}</span>
        : <button type="button" className="q-desk-act" onClick={() => yes(i)}>{x.act}</button>}
    </div>)}
    <p className="q-desk-cap">Examples. Nothing happens without your yes.</p>
  </div>;
}
