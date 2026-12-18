import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

/** Who Quarter is for. Each moment is an example of what a customer sees, built only from what the bank does. */
export const SECTORS = [
  { name: "Accounting", line: "Every client gets an account in their own name. Invoices are paid straight into it.", title: "Invoice 1042 paid", note: "Okonkwo Supplies", amount: "+ ₦480,000", plus: true },
  { name: "Payroll", line: "Pay lands in an account your staff already hold, with a card to spend it.", title: "Salary received", note: "March pay", amount: "+ ₦185,000", plus: true },
  { name: "Marketplaces", line: "Sellers keep what they earn with you and send it to any bank in seconds.", title: "Sent to bank", note: "Seller earnings", amount: "− ₦62,400", plus: false },
  { name: "Logistics", line: "Riders hold their earnings, buy airtime and pay bills without leaving your app.", title: "Airtime bought", note: "Rider balance", amount: "− ₦2,000", plus: false },
  { name: "Schools", line: "Parents pay from an account in their own name and see it arrive.", title: "Fees paid", note: "Second term", amount: "− ₦120,000", plus: false },
  { name: "Creators", line: "Get paid, hold dollars and spend them anywhere on a dollar card.", title: "Dollar card", note: "Design tools", amount: "− $24.00", plus: false },
  { name: "Savings groups", line: "Ajo and esusu where every contribution sits in the member’s own account, not in one person’s hands.", title: "Savings added", note: "Weekly contribution", amount: "+ ₦10,000", plus: true },
  { name: "Retail", line: "Shop owners get paid, restock and keep the lights on from one balance.", title: "Electricity paid", note: "Shop meter", amount: "− ₦15,000", plus: false },
] as const;

const STEP_MS = 2800;

/** The turn that brings sector `to` to the front by the shortest spin from `turn`. */
export function nearestTurn(turn: number, to: number, count: number): number {
  const at = ((turn % count) + count) % count;
  let by = to - at;
  if (by > count / 2) by -= count;
  if (by < -count / 2) by += count;
  return turn + by;
}

export function Sectors() {
  const box = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const count = SECTORS.length;
  const active = ((turn % count) + count) % count;
  const sector = SECTORS[active] ?? SECTORS[0];

  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => { setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false), { threshold: .3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !seen) return;
    const id = setInterval(() => setTurn(t => t + 1), STEP_MS);
    return () => clearInterval(id);
  }, [playing, seen]);

  return <div className="q-for" ref={box}>
    <div className="q-wheel" style={{ "--q-turn": turn } as React.CSSProperties}>
      <div className="q-wheel-drum">
        {SECTORS.map((x, i) => <button key={x.name} type="button" style={{ "--q-i": i } as React.CSSProperties} data-on={i === active} aria-pressed={i === active} tabIndex={Math.min((i - active + count) % count, (active - i + count) % count) > 1 ? -1 : 0} onClick={() => { setPlaying(false); setTurn(t => nearestTurn(t, i, count)); }}>{x.name}</button>)}
      </div>
    </div>
    <div className="q-for-tile">
      <p className="q-for-line" key={`line-${active}`}>{sector.line}</p>
      <div className="q-for-note" key={`note-${active}`}>
        <b aria-hidden="true">Qtr</b>
        <span><strong>{sector.title}</strong><small>{sector.note}</small></span>
        <em className={sector.plus ? "q-plus-ink" : undefined}>{sector.amount}</em>
      </div>
      <div className="q-for-foot">
        <span>{String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}</span>
        <button type="button" className="q-demo-toggle" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause" : "Play"}</button>
      </div>
    </div>
  </div>;
}
