import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, RotateCcw } from "lucide-react";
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
const WAIT: Partial<Record<Step, number>> = { 1: 1500, 3: 1500 };
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  const got = (amount / c.price).toFixed(c.places);
  const idle = step === 0;
  function pick(next: CoinKey) { played.current = true; setCoin(next); setStep(0); }
  function tap(key: string) {
    setSpun((s) => ({ ...s, [key]: (s[key] ?? 0) + 1 }));
    if (key === "Bitcoin" || key === "USDT") { pick(key); panel.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" }); }
  }
  const status = step === 0 ? "The price is held the moment they pay." : step === 1 ? "Paying from the naira balance…" : step === 2 ? `${got} ${c.name} is in the wallet.` : step === 3 ? "Sending to the wallet address…" : "Sent. Your fee is in your earnings.";

  return <>
    <div className="q-mint" role="group" aria-label="Tap a coin">
      {ROW.map((x, i) => <button key={x.key} type="button" className="q-mint-coin" style={{ animationDelay: `${i * -1.3}s` }} onClick={() => tap(x.key)} aria-label={x.key === "Bitcoin" || x.key === "USDT" ? `Try buying ${x.label}` : `Spin the ${x.label} coin`}>
        <span className="q-mint-turn" style={{ transform: `rotateY(${(spun[x.key] ?? 0) * 360}deg)` }}>
          <img src={x.image} alt="" width={640} height={640} loading="lazy" style={{ animationDelay: `${i * -1.7}s` }}/>
        </span>
      </button>)}
    </div>

    <div className="q-wrap"><div className="q-swap" ref={panel}>
      <div className="q-swap-stage" aria-hidden="true">
        <div className="q-flip" data-step={step}>
          <img src={ngn.url} alt="" width={640} height={640} loading="lazy"/>
          <img src={c.image} alt="" width={640} height={640} loading="lazy" key={coin}/>
        </div>
        <div className="q-swap-slip" data-on={step >= 3}>
          <div><span>To wallet</span><b>{c.to}</b></div>
          <div><span>Amount</span><b>{got} {c.name}</b></div>
          <div><span>{step === 4 ? "Delivered" : "On its way"}</span><i data-done={step === 4}>{step === 4 ? <Check size={14} strokeWidth={3.4}/> : null}</i></div>
        </div>
      </div>
      <div className="q-swap-form">
        <p className="q-swap-kicker">Try it</p>
        <div className="q-segment" aria-label="Coin to buy">{(Object.keys(COINS) as CoinKey[]).map((k) => <button key={k} type="button" aria-pressed={coin === k} onClick={() => pick(k)}>{k}</button>)}</div>
        <div className="q-swap-amounts" aria-label="Amount to pay">{AMOUNTS.map((a) => <button key={a} type="button" aria-pressed={amount === a} disabled={!idle} onClick={() => { played.current = true; setAmount(a); }}>{naira(a)}</button>)}</div>
        <dl className="q-swap-lines">
          <div><dt>They pay</dt><dd>{naira(amount)}</dd></div>
          <div><dt>They get</dt><dd key={`${coin}-${amount}`}>{got} {c.name}</dd></div>
          <div><dt>You keep</dt><dd key={`fee-${amount}`}>{naira(Math.round(amount * FEE))}</dd></div>
        </dl>
        <ol className="q-swap-steps" aria-hidden="true">{["Paid", "In the wallet", "Sent"].map((x, i) => {
          const reached = i === 0 ? step >= 2 : i === 1 ? step >= 2 : step >= 4;
          const working = (i <= 1 && step === 1) || (i === 2 && step === 3);
          return <li key={x} data-done={reached} data-working={working}><i>{reached ? <Check size={14} strokeWidth={3.4}/> : null}</i>{x}</li>;
        })}</ol>
        <p className="q-swap-status" role="status">{status}</p>
        {step === 0 ? <button type="button" className="q-button q-button-white" onClick={() => { played.current = true; setStep(1); }}>Buy {c.name} <ArrowRight size={20}/></button>
          : step === 2 ? <button type="button" className="q-button q-button-white" onClick={() => setStep(3)}>Send it to a wallet <ArrowRight size={20}/></button>
          : step === 4 ? <button type="button" className="q-button q-button-line" onClick={() => setStep(0)}><RotateCcw size={18}/> Go again</button>
          : <button type="button" className="q-button q-button-white" disabled>{step === 1 ? "Buying…" : "Sending…"}</button>}
        <p className="q-swap-note">Example amounts and fee. Your customers see the live price.</p>
      </div>
    </div></div>
  </>;
}
