import { useEffect } from "react";
import { ArrowDownLeft, Banknote, Plus } from "lucide-react";
import { cryptoWorth, holdings, type Held, type Price } from "@/lib/quarter-crypto";
import type { StageAct } from "./CryptoStage";
import { CountUp, coinAmount, naira, useLoad } from "./kit";

type Home = { open: boolean; wallets: Held[] | null; prices: Price[]; can_pay: boolean; can_buy: boolean; can_sell?: boolean };

/** The first thing a crypto exchange's customer sees: what their coins are worth, and buy, sell and receive one tap away. */
export function CryptoLead({ stamp, onGo }: { stamp: unknown; onGo: (start: StageAct | null) => void }) {
  const { data, reload } = useLoad<Home>("crypto.home");
  useEffect(() => { reload(); }, [stamp, reload]);
  if (data === null) return <section aria-busy="true" aria-label="Your crypto" className="qb-hero qb-rise min-h-[188px]" data-testid="crypto-lead" />;
  if (data === false) return null;
  if (!data.open) {
    return (
      <section aria-label="Your crypto" className="qb-hero qb-rise" data-testid="crypto-lead" data-kind="closed">
        <p className="text-[14px] font-semibold opacity-75">Your crypto</p>
        <p className="mt-2.5 text-balance text-[30px] font-extrabold leading-[1.05] tracking-[-0.045em]">Buy, sell and receive</p>
        <p className="mt-2.5 text-[14.5px] leading-snug opacity-90">Turn on your wallet to hold USDT, Bitcoin and Ethereum and sell them for naira.</p>
        <div className="mt-6 grid"><button type="button" onClick={() => onGo(null)} className="qb-press qb-hero-cta" data-testid="crypto-lead-open">Open your wallet</button></div>
      </section>
    );
  }
  const list = holdings(data.wallets, data.prices), worth = cryptoWorth(list), top = list[0];
  const figure = (n: number) => naira(n);
  const acts: [StageAct, string, React.ReactNode, boolean][] = [
    ["buy", "Buy", <Plus key="i" className="h-4 w-4" />, data.can_pay && data.can_buy],
    ["sell", "Sell", <Banknote key="i" className="h-4 w-4" />, data.can_pay && Boolean(data.can_sell)],
    ["receive", "Receive", <ArrowDownLeft key="i" className="h-4 w-4" />, true],
  ];
  return (
    <section aria-label="Your crypto" className="qb-hero qb-rise" data-testid="crypto-lead" data-kind={list.length ? "held" : "empty"}>
      <p className="text-[14px] font-semibold opacity-75">Your crypto is worth</p>
      <p className={`mt-2.5 font-extrabold leading-none tracking-[-0.05em] tabular-nums ${naira(worth).length > 13 ? "text-[32px]" : "text-[40px]"}`} data-testid="crypto-lead-figure">
        {data.wallets === null ? "—" : <CountUp value={worth} format={figure} />}
      </p>
      <p className="mt-2.5 text-[14.5px] leading-snug opacity-90">
        {data.wallets === null ? "Your wallets can't be shown right now." : top ? `${list.slice(0, 3).map((h) => coinAmount(h.balance, h.coin)).join(" · ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}` : "Nothing here yet. Buy with naira or receive from any wallet."}
      </p>
      <div className="mt-6 grid grid-cols-3 gap-2">
        {acts.map(([a, label, icon, on]) => (
          <button key={a} type="button" disabled={!on} onClick={() => onGo(a)} className="qb-press qb-hero-cta px-2! text-[15px]! disabled:opacity-40" data-tone={a === "buy" ? undefined : "quiet"} data-testid={`crypto-lead-${a}`}>{icon}{label}</button>
        ))}
      </div>
    </section>
  );
}
