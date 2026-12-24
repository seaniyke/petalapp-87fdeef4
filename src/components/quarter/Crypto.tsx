import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { keepIdea } from "@/lib/quarter-idea";
import { PROGRAM_WORDS } from "@/lib/quarter-plan";
import btc from "@/assets/quarter-coin-btc.webp.asset.json";
import usdt from "@/assets/quarter-coin-usdt.webp.asset.json";

/** Kept for the existing assistant's request to bring the crypto example into view. */
export type CoinAsk = { seq: number; asset?: string; amount?: number; stage?: string };

/** A compact product story, not a simulated payment or a made-up balance. */
export function CryptoStage({ ask = null }: { ask?: CoinAsk | null }) {
  const navigate = useNavigate();
  const [asset, setAsset] = useState<"USDT" | "BTC">("USDT");
  useEffect(() => { if (ask?.asset) setAsset(ask.asset === "BTC" ? "BTC" : "USDT"); }, [ask]);
  function start() { keepIdea(PROGRAM_WORDS.wallet.idea); void navigate({ to: "/dashboard" }); }
  return <section className="q-band q-dark q-crypto-compact" id="crypto" aria-labelledby="q-crypto-title">
    <div className="q-wrap q-crypto-layout">
      <div className="q-crypto-copy">
        <h2 id="q-crypto-title">Crypto &<br/>stablecoin wallets.</h2>
        <p className="q-lead">Let customers receive, hold and send inside your app. Collect stablecoin payments and offer cash-out to naira.</p>
        <button type="button" className="q-button q-button-white" onClick={start}>Start with a wallet <ArrowUpRight size={18}/></button>
      </div>
      <div className="q-crypto-product">
        <div className="q-crypto-coins" role="group" aria-label="Explore wallet assets">
          <button type="button" aria-label="Show USDT wallet" aria-pressed={asset === "USDT"} onClick={() => setAsset("USDT")}><img src={usdt.url} alt="" width={640} height={640} loading="lazy"/></button>
          <button type="button" aria-label="Show Bitcoin wallet" aria-pressed={asset === "BTC"} onClick={() => setAsset("BTC")}><img src={btc.url} alt="" width={640} height={640} loading="lazy"/></button>
        </div>
        <p className="q-crypto-asset" role="status">{asset === "USDT" ? "Stablecoin wallet" : "Bitcoin wallet"}<span>{asset}</span></p>
        <div className="q-crypto-services">
          <p><strong>Receive</strong><span>An address on the chosen network.</span></p>
          <p><strong>Collect</strong><span>Payment requests matched to your reference.</span></p>
          <p><strong>Cash out</strong><span>Naira to the customer’s own bank account.</span></p>
        </div>
      </div>
    </div>
  </section>;
}
