import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, RotateCcw, Wallet } from "lucide-react";
import btc from "@/assets/quarter-coin-btc.webp.asset.json";
import usdt from "@/assets/quarter-coin-usdt.webp.asset.json";
import ngn from "@/assets/quarter-coin-ngn.webp.asset.json";
import usd from "@/assets/quarter-coin-usd.webp.asset.json";

// Example prices for the try-it panel only; a real bank shows the live price.
const COINS = {
  USDT: { name: "USDT", image: usdt.url, price: 1_625, places: 2, to: "TQ7v…x9Lp" },
  Bitcoin: { name: "BTC", image: btc.url, price: 168_400_000, places: 6, to: "bc1q…7k2m" },
} as const;
type CoinKey = keyof typeof COINS;
const AMOUNTS = [20_000, 50_000, 200_000] as const;
/** The business’s own fee in this example. Each business sets its own. */
const FEE = .01;
const ROW = [
  { key: "Bitcoin", image: btc.url, label: "Bitcoin" },
  { key: "USDT", image: usdt.url, label: "USDT" },
  { key: "naira", image: ngn.url, label: "Naira" },
  { key: "dollar", image: usd.url, label: "Dollar" },
] as const;
/** Ready, paying, in the wallet, sending, sent. */
type Step = 0 | 1 | 2 | 3 | 4;
const WAIT: Partial<Record<Step, number>> = { 1: 2000, 3: 2000 };
/** The example customer's naira before they buy. */
const BALANCE = 229_250;
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A number that runs to its new value instead of jumping there. */
function useRun(target: number, ms = 1500): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target) return;
    if (reducedMotion()) { from.current = target; setShown(target); return; }
    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / ms), eased = 1 - (1 - t) ** 3;
      from.current = start + (target - start) * eased;
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return shown;
}

/** The example the assistant asked to play: which coin, how much naira, and how far to take it. */
export type CoinAsk = { seq: number; asset?: string; amount?: number; stage?: string };

/** The coins, and a panel where a visitor buys and sends crypto the way a customer would. */
export function CryptoStage({ ask = null }: { ask?: CoinAsk | null }) {
  const panel = useRef<HTMLDivElement>(null);
  const [coin, setCoin] = useState<CoinKey>("USDT");
  const [amount, setAmount] = useState<number>(50_000);
  const [step, setStep] = useState<Step>(0);
  const [spun, setSpun] = useState<Record<string, number>>({});
  const played = useRef(false);

  // Paying and sending finish by themselves.
  useEffect(() => {
    const ms = WAIT[step];
    if (!ms) return;
    const id = setTimeout(() => setStep((s) => (s === 1 ? 2 : s === 3 ? 4 : s)), ms);
    return () => clearTimeout(id);
  }, [step]);
  // The first time it scrolls into view, it buys once so the visitor sees it happen.
  useEffect(() => {
    const el = panel.current;
    if (!el || reducedMotion()) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || played.current) return;
      played.current = true; observer.disconnect();
      setStep((s) => (s === 0 ? 1 : s));
    }, { threshold: .6 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The assistant plays the example for the visitor: the coin and amount they named, as far as they asked.
  useEffect(() => {
    if (!ask) return;
    played.current = true;
    if (ask.asset) setCoin(ask.asset === "BTC" ? "Bitcoin" : "USDT");
    if (ask.amount) setAmount(Math.min(10_000_000, Math.max(1_000, Math.round(ask.amount))));
    setStep(ask.stage === "quote" ? 0 : ask.stage === "send" ? 3 : 1);
  }, [ask]);

  const c = COINS[coin];
  const label = ROW.find((x) => x.key === coin)?.label ?? c.name;
  const bought = amount / c.price;
  const got = bought.toFixed(c.places);
  const start = Math.max(BALANCE, amount * 2);
  const idle = step === 0;
  const busy = step === 1 || step === 3;
  const sending = step >= 3;
  const nairaLeft = useRun(step >= 1 ? start - amount : start);
  const held = useRun(step === 1 || step === 2 ? bought : 0);
  function pick(next: CoinKey) { played.current = true; setCoin(next); setStep(0); }
  function tap(key: string) {
    setSpun((s) => ({ ...s, [key]: (s[key] ?? 0) + 1 }));
    if (key === "Bitcoin" || key === "USDT") { pick(key); panel.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" }); }
  }
  const status = step === 0 ? "Price held while they pay" : step === 1 ? "Paying from naira" : step === 2 ? "Bought" : step === 3 ? "On its way" : "Delivered";
  const track = sending ? ["Confirmed", "On its way", "Delivered"] : ["Price held", "Paid", "In the wallet"];
  const reached = sending ? (step === 4 ? 3 : 1) : step === 0 ? 1 : step === 1 ? 1 : 3;

  return <>
    <div className="q-mint" role="group" aria-label="Tap a coin">
      {ROW.map((x, i) => <button key={x.key} type="button" className="q-mint-coin" style={{ animationDelay: `${i * -1.3}s` }} onClick={() => tap(x.key)} aria-label={x.key === "Bitcoin" || x.key === "USDT" ? `Try buying ${x.label}` : `Spin the ${x.label} coin`}>
        <span className="q-mint-turn" style={{ transform: `rotateY(${(spun[x.key] ?? 0) * 360}deg)` }}>
          <img src={x.image} alt="" width={640} height={640} loading="lazy" style={{ animationDelay: `${i * -1.7}s` }}/>
        </span>
      </button>)}
    </div>

    <div className="q-wrap"><div className="q-swap">
      <div className="q-swap-pick">
        <p className="q-swap-kicker">Try it as your customer</p>
        <div className="q-segment" aria-label="Coin to buy">{(Object.keys(COINS) as CoinKey[]).map((k) => <button key={k} type="button" aria-pressed={coin === k} onClick={() => pick(k)}>{k}</button>)}</div>
        <div className="q-swap-amounts" aria-label="Amount to pay">{AMOUNTS.map((a) => <button key={a} type="button" aria-pressed={amount === a} disabled={!idle} onClick={() => { played.current = true; setAmount(a); }}>{naira(a)}</button>)}</div>
      </div>

      <div className="q-xs q-stage" ref={panel}>
        <div className="q-xs-top"><strong>{sending ? "Send" : "Exchange"}</strong><p role="status" key={step}>{status}</p></div>
        <div className="q-xs-rows" data-busy={busy} key={sending ? "send" : "buy"}>
          <div className="q-xs-row q-glass">
            <img src={sending ? c.image : ngn.url} alt="" width={640} height={640} loading="lazy"/>
            <span><b>{sending ? label : "Naira"}</b><small>{sending ? `Wallet ${held.toFixed(c.places)} ${c.name}` : `Balance ${naira(nairaLeft)}`}</small></span>
            <em>− {sending ? `${got} ${c.name}` : naira(amount)}</em>
          </div>
          <div className="q-xs-row q-glass">
            {sending ? <i aria-hidden="true"><Wallet size={20}/></i> : <img src={c.image} alt="" width={640} height={640} loading="lazy"/>}
            <span><b>{sending ? "Outside wallet" : label}</b><small>{sending ? c.to : `Wallet ${held.toFixed(c.places)} ${c.name}`}</small></span>
            <em>+ {got}</em>
          </div>
          <span className="q-xs-mid" aria-hidden="true"><ArrowDown size={16} strokeWidth={2.6}/></span>
          <span className="q-xs-fly" aria-hidden="true"><img src={sending ? c.image : ngn.url} alt=""/><img src={c.image} alt=""/></span>
        </div>
        <ol className="q-xs-track" key={sending ? "t-send" : "t-buy"}>{track.map((x, i) => <li key={x} data-state={i < reached ? "on" : busy && i === reached ? "go" : "off"}><i aria-hidden="true"><b/></i>{x}</li>)}</ol>
        {step === 0 ? <button type="button" className="q-button q-button-white" onClick={() => { played.current = true; setStep(1); }}>Buy {c.name} <ArrowRight size={20}/></button>
          : step === 2 ? <button type="button" className="q-button q-button-white" onClick={() => setStep(3)}>Send it to a wallet <ArrowRight size={20}/></button>
          : step === 4 ? <button type="button" className="q-button q-button-line" onClick={() => setStep(0)}><RotateCcw size={18}/> Go again</button>
          : <button type="button" className="q-button q-button-white" disabled>{step === 1 ? "Buying…" : "Sending…"}</button>}
      </div>

      <div className="q-swap-earn">
        <small>You keep</small>
        <strong key={`fee-${amount}`}>{naira(amount * FEE)}</strong>
        <span data-on={step >= 2} key={step >= 2 ? "in" : "wait"}>{step >= 2 ? "Added to your earnings" : "Each time they buy"}</span>
        <p className="q-swap-note">Example amounts and fee. Your customers see the live price.</p>
      </div>
    </div></div>
  </>;
}
