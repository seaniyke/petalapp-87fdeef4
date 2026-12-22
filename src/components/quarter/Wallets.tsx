import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

const CURRENCIES = [
  { code: "USD", name: "US dollar", symbol: "$", amount: "4,280.00" },
  { code: "EUR", name: "Euro", symbol: "€", amount: "3,640.00" },
  { code: "GBP", name: "British pound", symbol: "£", amount: "2,850.00" },
  { code: "NGN", name: "Nigerian naira", symbol: "₦", amount: "850,000.00" },
  { code: "KES", name: "Kenyan shilling", symbol: "KSh", amount: "128,500.00" },
  { code: "GHS", name: "Ghanaian cedi", symbol: "GH₵", amount: "12,400.00" },
  { code: "XAF", name: "Central African franc", symbol: "FCFA", amount: "640,000.00" },
  { code: "XOF", name: "West African franc", symbol: "CFA", amount: "580,000.00" },
  { code: "UGX", name: "Ugandan shilling", symbol: "USh", amount: "3,250,000.00" },
  { code: "TZS", name: "Tanzanian shilling", symbol: "TSh", amount: "2,480,000.00" },
] as const;

export function Wallets() {
  const stage = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPlaying(!motion.matches);
    const change = () => { if (motion.matches) setPlaying(false); };
    motion.addEventListener("change", change);
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: .2 });
    if (stage.current) observer.observe(stage.current);
    return () => { observer.disconnect(); motion.removeEventListener("change", change); };
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const id = setInterval(() => setIndex(i => (i + 1) % CURRENCIES.length), 3800);
    return () => clearInterval(id);
  }, [playing, visible]);
  const active = CURRENCIES[index] ?? CURRENCIES[0];
  function choose(at: number) { setIndex(at); setPlaying(false); }
  return <section className="q-band q-paper q-wallets" id="wallets" aria-labelledby="q-wallet-title">
    <div className="q-wrap">
      <span className="q-coming">Coming soon</span>
      <h2 id="q-wallet-title">More currencies.<br/>One experience.</h2>
      <p className="q-lead">Multicurrency wallets inside your product. Give your customers room to hold money in more places, all under your brand.</p>
      <div className="q-wallet-stage" ref={stage} data-playing={playing}>
        <div className="q-wallet-stack" aria-label="Wallet design preview">
          {CURRENCIES.map((currency, at) => {
            const slot = (at - index + CURRENCIES.length) % CURRENCIES.length;
            return <button type="button" key={currency.code} className="q-wallet-pass" data-slot={slot} tabIndex={slot < 3 ? 0 : -1} aria-hidden={slot > 2} aria-label={`Show ${currency.name} wallet`} onClick={() => choose(at)}>
              <span className="q-wallet-top"><b>Qtr</b><span>{currency.code}</span></span>
              <span className="q-wallet-name">{currency.name}</span>
              <span className="q-wallet-balance"><small>{currency.symbol}</small>{currency.amount}</span>
              <span className="q-wallet-bottom"><span>Your brand. Their wallet.</span><span>Coming soon</span></span>
            </button>;
          })}
        </div>
      </div>
      <div className="q-wallet-controls">
        <div className="q-wallet-currencies" role="group" aria-label="Wallet currency">{CURRENCIES.map((currency, at) => <button type="button" key={currency.code} aria-label={currency.name} aria-pressed={at === index} onClick={() => choose(at)}>{currency.code}</button>)}</div>
        <button type="button" className="q-motion-control" onClick={() => setPlaying(p => !p)}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause wallets" : "Play wallets"}</button>
      </div>
      <p className="q-wallet-caption">{active.name} wallet preview</p>
    </div>
  </section>;
}