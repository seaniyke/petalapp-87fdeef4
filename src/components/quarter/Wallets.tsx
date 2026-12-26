import { useEffect, useRef, useState, type CSSProperties } from "react";

// Naira is not here: every Quarter account already holds naira.
const CURRENCIES = [
  { code: "USD", name: "US dollar", symbol: "$", hue: 150 },
  { code: "EUR", name: "Euro", symbol: "€", hue: 250 },
  { code: "GBP", name: "British pound", symbol: "£", hue: 310 },
  { code: "KES", name: "Kenyan shilling", symbol: "KSh", hue: 75 },
  { code: "GHS", name: "Ghanaian cedi", symbol: "GH₵", hue: 195 },
  { code: "XAF", name: "Central African franc", symbol: "FCFA", hue: 30 },
  { code: "XOF", name: "West African franc", symbol: "CFA", hue: 110 },
  { code: "UGX", name: "Ugandan shilling", symbol: "USh", hue: 350 },
  { code: "TZS", name: "Tanzanian shilling", symbol: "TSh", hue: 220 },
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
      <h2 id="q-wallet-title">Multicurrency wallets<br/>under your brand.</h2>
      <p className="q-lead">Multicurrency wallets are coming soon. Your customers will be able to hold different currencies in your product, under your brand.</p>
      <div className="q-wallet-stage" ref={stage} data-playing={playing}>
        <div className="q-wallet-object" aria-label="Wallet design preview">
          <div className="q-wallet-lining" aria-hidden="true"/>
          <div className="q-wallet-stack">
            {CURRENCIES.map((currency, at) => {
              const slot = (at - index + CURRENCIES.length) % CURRENCIES.length;
              return <button type="button" key={currency.code} className="q-bill" style={{ "--n-hue": currency.hue } as CSSProperties} data-slot={slot} data-in={turn > 0 && slot === CURRENCIES.length - 1} tabIndex={slot < 4 ? 0 : -1} aria-hidden={slot > 3} aria-label={`Show ${currency.name} wallet`} onClick={() => choose(at)}>
                <span className="q-bill-top"><b>{currency.code}</b><span>{currency.name}</span></span>
                <span className="q-bill-symbol" data-long={currency.symbol.length > 2}>{currency.symbol}</span>
              </button>;
            })}
          </div>
          <div className="q-wallet-pocket" aria-hidden="true"><span>Qtr</span><span>Multicurrency<br/>wallets.</span></div>
        </div>
      </div>
      <p className="q-wallet-caption">{active.name} <span>Coming soon</span></p>
    </div>
  </section>;
}
