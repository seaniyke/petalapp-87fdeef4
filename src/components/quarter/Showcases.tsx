import { useEffect, useRef, useState } from "react";
import { BatteryFull, Bell, Bitcoin, Check, Clock, CreditCard, Home, Signal, Wifi } from "lucide-react";
import { reducedMotion } from "./Home";

/** One scene at a time, moving by itself while in view; a visitor's pick holds still on the finished step. */
const STEP_MS = [1300, 1900, 1700, 2100] as const;
const SCENE_MS = STEP_MS.reduce((a, b) => a + b, 0);
const LAST = STEP_MS.length - 1;
function useScenes(count: number) {
  const stage = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<number>(LAST);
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
      if (phase < LAST) setPhase(phase + 1);
      else { setPhase(0); setIndex((index + 1) % count); }
    }, STEP_MS[phase] ?? 1500);
    return () => clearTimeout(id);
  }, [running, phase, index, count]);
  const pick = (i: number) => { setIndex(i); setPhase(LAST); setPlaying(false); };
  return { stage, index, phase, running, pick };
}

function Steps({ scenes, index, running, pick }: { scenes: readonly { tab: string; line: string }[]; index: number; running: boolean; pick: (i: number) => void }) {
  return <div className="q-demo-list">{scenes.map((x, i) => <button key={x.tab} type="button" className="q-demo-step" aria-pressed={i === index} onClick={() => pick(i)}>
    <strong>{x.tab}</strong><span>{x.line}</span>
    <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${SCENE_MS}ms` }}/>}</i>
  </button>)}</div>;
}
function Status() {
  return <div className="q-ios-status"><span>9:41</span><i className="q-ios-island"/><span className="q-ios-icons"><Signal size={14} strokeWidth={3}/><Wifi size={14} strokeWidth={3}/><BatteryFull size={18} strokeWidth={2.4}/></span></div>;
}
function Pin({ on }: { on: boolean }) {
  return <span className="q-show-pin" data-on={on} aria-hidden="true"><i/><i/><i/><i/></span>;
}

// Illustrative moments in one customer's account. Amounts are examples, not earnings.
const MONEY = [
  { tab: "Money arrives", line: "Into an account in their own name.", note: ["Transfer received", "₦185,000 from Tunde & Co"], sheet: null, balance: "₦414,250.00", dollars: "$0.00", row: { name: "Tunde & Co", note: "Transfer in", amount: "+ ₦185,000" } },
  { tab: "They send it on", line: "Checked first, then approved with a PIN.", note: null, sheet: ["Send ₦20,000", "Chidi Okafor · name confirmed", "Sent"], balance: "₦394,250.00", dollars: "$0.00", row: { name: "Chidi Okafor", note: "Transfer out", amount: "− ₦20,000" } },
  { tab: "Dollars come in", line: "Paid from abroad, withdrawn in naira.", note: ["Dollar payment received", "$500.00 from Northwind Studio"], sheet: ["Withdraw $500.00", "To your own naira account", "On its way"], balance: "₦394,250.00", dollars: "$0.00", row: { name: "Dollar withdrawal", note: "Being processed", amount: "$500.00" } },
] as const;
const MONEY_START = { balance: "₦229,250.00", dollars: "$0.00" };
const MONEY_FEED = [
  { name: "Amaka Eze", note: "Transfer in", amount: "+ ₦12,500" },
  { name: "Electricity", note: "Bill", amount: "− ₦5,000" },
  { name: "Airtime", note: "Bill", amount: "− ₦2,000" },
] as const;
const MONEY_TABS = [["Home", Home], ["Cards", CreditCard], ["Crypto", Bitcoin], ["Activity", Clock]] as const;

export function AccountsStage() {
  const { stage, index, phase, running, pick } = useScenes(MONEY.length);
  const scene = MONEY[index] ?? MONEY[0];
  const noteOn = Boolean(scene.note) && (scene.sheet ? phase === 0 : phase <= 1);
  const sheetOn = Boolean(scene.sheet) && phase <= 2 && !(scene.note && phase === 0);
  const applied = scene.sheet ? phase >= 3 : phase >= 2;
  const done = index + (applied ? 1 : 0);
  const balance = MONEY[done - 1]?.balance ?? MONEY_START.balance;
  // The dollars sit in the dollar pocket between arriving and being withdrawn.
  const dollars = index === 2 && !applied ? "$500.00" : MONEY_START.dollars;
  const rows = [...MONEY.slice(0, done).map(x => x.row).reverse(), ...MONEY_FEED].slice(0, 4);
  return <div className="q-demo" ref={stage}>
    <Steps scenes={MONEY} index={index} running={running} pick={pick}/>
    <div className="q-phone" role="img" aria-label={`${scene.tab}. ${scene.line}`}>
      <div className="q-phone-screen" aria-hidden="true">
        <Status/>
        <div className="q-app-head"><span className="q-phone-brand"><b>YB</b><span><small>Good morning</small>Ada</span></span><span className="q-app-bell"><Bell size={16}/></span></div>
        <div className="q-app-balance">
          <span>Ada Okonkwo · naira account</span><strong key={balance}>{balance}</strong>
          <div className="q-app-pockets"><span><small>Account number</small>•••• 6789</span><span><small>Dollars</small><b key={dollars} className="q-show-tick">{dollars}</b></span></div>
        </div>
        <div className="q-app-feed">
          <h4>Today</h4>
          {rows.map(r => <div className="q-app-row" key={r.name}><i>{r.name.slice(0, 1)}</i><span><b>{r.name}</b><small>{r.note}</small></span><em>{r.amount}</em></div>)}
        </div>
        <div className="q-app-tabs">{MONEY_TABS.map(([label, Icon], i) => <span key={label} data-on={i === 0}><Icon size={19}/>{label}</span>)}</div>
        <div className="q-show-note" data-on={noteOn}><b>YB</b><span><strong>{scene.note?.[0]}</strong>{scene.note?.[1]}</span></div>
        <div className="q-show-sheet" data-on={sheetOn}>
          <i className="q-show-grab"/>
          <small>{phase >= 2 ? scene.sheet?.[2] : "Check before you send"}</small><strong>{scene.sheet?.[0]}</strong><span>{scene.sheet?.[1]}</span>
          <div className="q-show-pinrow"><small>Your PIN</small><Pin on={phase >= 1}/></div>
          <b className="q-helper-approve">{phase >= 2 ? <><Check size={15} strokeWidth={3}/> {scene.sheet?.[2]}</> : "Confirm"}</b>
        </div>
      </div>
    </div>
  </div>;
}

// The checks a customer passes, in the order they meet them.
const CHECKS = [
  { tab: "Sign in", line: "A code by email, then their own PIN.", title: "Enter your code", wait: "Sent to a•••@mail.com", done: "Signed in" },
  { tab: "BVN or NIN", line: "Confirmed before an account opens.", title: "Confirm your BVN", wait: "Checking your details", done: "Name confirmed" },
  { tab: "ID and selfie", line: "The face must match the document.", title: "Your ID and a selfie", wait: "Comparing the two", done: "They match" },
  { tab: "AML screening", line: "Screened against sanctions lists.", title: "Final checks", wait: "Screening", done: "All clear" },
  { tab: "A higher level", line: "More trust, higher limits.", title: "You moved up", wait: "Updating your level", done: "Level 2 · Verified" },
] as const;
const SCREENED = ["Document", "Face match", "Sanctions lists"] as const;
const LEVELS = ["Guest", "Starter", "Verified", "Full"] as const;

export function IdentityStage() {
  const { stage, index, phase, running, pick } = useScenes(CHECKS.length);
  const check = CHECKS[index] ?? CHECKS[0];
  const working = phase >= 1;
  const done = phase >= 2;
  return <div className="q-demo" ref={stage}>
    <Steps scenes={CHECKS} index={index} running={running} pick={pick}/>
    <div className="q-phone" role="img" aria-label={`${check.tab}. ${check.line} ${check.done}.`}>
      <div className="q-phone-screen q-check" aria-hidden="true">
        <Status/>
        <div className="q-check-top"><span className="q-phone-brand"><b>YB</b>Verify</span><small>Step {index + 1} of {CHECKS.length}</small></div>
        <div className="q-check-track">{CHECKS.map((x, i) => <i key={x.tab} data-on={i < index || (i === index && done)}/>)}</div>
        <div className="q-check-body" key={index} data-work={working} data-done={done}>
          <h4>{check.title}</h4>
          {index === 0 && <div className="q-check-code">{[0, 1, 2, 3, 4, 5].map(i => <i key={i} style={{ transitionDelay: `${i * 170}ms` }}/>)}</div>}
          {index === 1 && <div className="q-check-field"><small>BVN</small><span><b>•••• ••• 4471</b></span><em>Ada Okonkwo</em></div>}
          {index === 2 && <div className="q-check-match"><span className="q-check-id"><i/><b/><b/><b/><u/></span><span className="q-check-face"><i/></span></div>}
          {index === 3 && <div className="q-check-list">{SCREENED.map((x, i) => <span key={x} style={{ transitionDelay: `${i * 420}ms` }}>{x}<i style={{ transitionDelay: `${i * 420 + 200}ms` }}><Check size={13} strokeWidth={3.4}/></i></span>)}</div>}
          {index === 4 && <div className="q-check-levels">{LEVELS.map((x, i) => <span key={x} data-on={i <= (done ? 2 : 1)} data-now={i === (done ? 2 : 1)}><i/>{x}</span>)}<p><b>Higher limits</b><b>Crypto</b></p></div>}
        </div>
        <div className="q-check-foot">
          <small>{done ? "Done" : check.wait}</small>
          <b className="q-helper-approve" data-done={done}>{done ? <><Check size={15} strokeWidth={3}/> {check.done}</> : "Continue"}</b>
        </div>
      </div>
    </div>
  </div>;
}
