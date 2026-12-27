import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, Check, Landmark, ScanLine } from "lucide-react";
import { keepIdea } from "@/lib/quarter-idea";
import { PROGRAM_WORDS } from "@/lib/quarter-plan";
import btc from "@/assets/quarter-coin-btc.webp.asset.json";
import usdt from "@/assets/quarter-coin-usdt.webp.asset.json";

/** Kept for the existing assistant's request to bring the crypto example into view. */
export type CoinAsk = { seq: number; asset?: string; amount?: number; stage?: string };

const STEPS = [
  { name: "Receive", title: "A wallet inside your app.", detail: "An address on your customer’s chosen network.", label: "Customer wallet", value: "Ready to receive", Icon: ArrowDownLeft },
  { name: "Collect", title: "Every payment has a place.", detail: "Payment requests matched to your business’s reference.", label: "Payment request", value: "Your order reference", Icon: ScanLine },
  { name: "Cash out", title: "From crypto to naira.", detail: "With auto convert on, arriving crypto becomes naira in your customer’s own account when it meets the current minimum.", label: "Customer’s own account", value: "Paid out in naira", Icon: Landmark },
] as const;

/** An animated explanation of the product, never a claim about a live payment. */
export function CryptoStage({ ask = null }: { ask?: CoinAsk | null }) {
  const navigate = useNavigate();
  const [asset, setAsset] = useState<"USDT" | "BTC">("USDT");
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLElement>(null);
  const current = STEPS[step] ?? STEPS[0];
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPlaying(!motion.matches);
    update();
    motion.addEventListener("change", update);
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: .2 });
    if (root.current) observer.observe(root.current);
    return () => { observer.disconnect(); motion.removeEventListener("change", update); };
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const timer = window.setInterval(() => setStep((value) => (value + 1) % STEPS.length), 4500);
    return () => window.clearInterval(timer);
  }, [playing, visible]);
  useEffect(() => { if (ask?.asset) setAsset(ask.asset === "BTC" ? "BTC" : "USDT"); }, [ask]);
  function chooseAsset(value: "USDT" | "BTC") { setAsset(value); setPlaying(false); }
  function chooseStep(value: number) { setStep(value); setPlaying(false); }
  function start() { keepIdea(PROGRAM_WORDS.wallet.idea); void navigate({ to: "/dashboard" }); }
  return <section ref={root} className="q-band q-dark q-crypto-compact" id="crypto" aria-labelledby="q-crypto-title">
    <div className="q-wrap q-crypto-layout">
      <div className="q-crypto-copy">
        <p className="q-crypto-eyebrow">Crypto & stablecoin wallets</p>
        <h2 id="q-crypto-title">Turn crypto into<br/>everyday naira.</h2>
        <p className="q-lead">Offer wallets under your brand where customers can receive crypto, pay your business and convert to naira in their own bank account. You choose the exchange fee you earn on each conversion.</p>
      </div>
      <div className="q-crypto-preview"><div className="q-crypto-product" data-step={step} data-playing={playing && visible}>
        <div className="q-crypto-toolbar">
          <span>Inside your product</span>
          <div role="group" aria-label="Explore wallet assets">
            <button type="button" aria-label="Show USDT wallet" aria-pressed={asset === "USDT"} onClick={() => chooseAsset("USDT")}>USDT</button>
            <button type="button" aria-label="Show Bitcoin wallet" aria-pressed={asset === "BTC"} onClick={() => chooseAsset("BTC")}>BTC</button>
          </div>
        </div>
        <div className="q-crypto-scene" aria-hidden="true">
          <div className="q-crypto-orbit q-crypto-orbit-one"/><div className="q-crypto-orbit q-crypto-orbit-two"/>
          <div className="q-crypto-coin" key={asset}><img src={asset === "USDT" ? usdt.url : btc.url} alt="" width={640} height={640} loading="lazy"/></div>
          <div className="q-crypto-slip" key={step}>
            <div className="q-crypto-slip-top"><current.Icon size={22} strokeWidth={1.6}/><span>{String(step + 1).padStart(2, "0")} / 03</span></div>
            <span className="q-crypto-slip-label">{current.label}</span>
            <strong>{step === 2 ? "NGN" : asset}</strong>
            <div className="q-crypto-slip-foot"><span>{current.value}</span><Check size={18}/></div>
          </div>
          <div className="q-crypto-destination"><Landmark size={22} strokeWidth={1.5}/><span>NGN</span></div>
        </div>
        <div className="q-crypto-caption" aria-live={playing ? "off" : "polite"}>
          <strong>{current.title}</strong><p>{current.detail}</p>
        </div>
        <div className="q-crypto-steps" role="group" aria-label="Explore the wallet journey">
          {STEPS.map((item, index) => <button key={item.name} type="button" aria-pressed={step === index} onClick={() => chooseStep(index)}><span className="q-crypto-progress"><i/></span><span><small>0{index + 1}</small>{item.name}</span></button>)}
        </div>
      </div>
      <button type="button" className="q-button q-button-white q-crypto-go" onClick={start}>Explore crypto <ArrowUpRight size={18}/></button>
      </div>
    </div>
  </section>;
}
