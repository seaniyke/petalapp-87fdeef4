import { useEffect, useRef, useState } from "react";

const CURRENCIES = [
  { code: "USD", name: "US dollar", symbol: "$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British pound", symbol: "£" },
  { code: "NGN", name: "Nigerian naira", symbol: "₦" },
  { code: "KES", name: "Kenyan shilling", symbol: "KSh" },
  { code: "GHS", name: "Ghanaian cedi", symbol: "GH₵" },
  { code: "XAF", name: "Central African franc", symbol: "FCFA" },
  { code: "XOF", name: "West African franc", symbol: "CFA" },
  { code: "UGX", name: "Ugandan shilling", symbol: "USh" },
  { code: "TZS", name: "Tanzanian shilling", symbol: "TSh" },
] as const;

export function Wallets() {
  const stage = useRef<HTMLDivElement>(null);
  const [turn, setTurn] = useState(0);
  const index = turn % CURRENCIES.length;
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
    const id = setInterval(() => setTurn(t => t + 1), 3400);
    return () => clearInterval(id);
  }, [playing, visible]);
  const active = CURRENCIES[index] ?? CURRENCIES[0];
  function choose(at: number) { setTurn(t => t + (at - index + CURRENCIES.length) % CURRENCIES.length); setPlaying(false); }
  return <section className="q-band q-paper q-wallets" id="wallets" aria-labelledby="q-wallet-title">
    <div className="q-wrap">
      <span className="q-coming">Coming soon</span>
      <h2 id="q-wallet-title">More currencies.<br/>One experience.</h2>
      <p className="q-lead">Multicurrency wallets inside your product. Give your customers room to hold money in more places, all under your brand.</p>
      <div className="q-wallet-stage" ref={stage} data-playing={playing}>
        <div className="q-wallet-object" aria-label="Wallet design preview">
          <div className="q-wallet-lining" aria-hidden="true"/>
          <div className="q-wallet-stack">
            {CURRENCIES.map((currency, at) => {
              const slot = (at - index + CURRENCIES.length) % CURRENCIES.length;
              return <button type="button" key={currency.code} className="q-wallet-pass" data-tone={at % 4} data-slot={slot} data-moved={turn > 0 && slot === 3} tabIndex={slot < 4 ? 0 : -1} aria-hidden={slot > 3} aria-label={`Show ${currency.name} wallet`} onClick={() => choose(at)}>
                <span className="q-wallet-top"><b>{currency.code}</b><span>{currency.name}</span></span>
                <span className="q-wallet-symbol" data-long={currency.symbol.length > 2}>{currency.symbol}</span>
              </button>;
            })}
          </div>
          <div className="q-wallet-pocket" aria-hidden="true"><span>Qtr</span><span>One wallet.<br/>More possibilities.</span></div>
        </div>
      </div>
      <p className="q-wallet-caption">{active.name} <span>Coming soon</span></p>
    </div>
  </section>;
}
