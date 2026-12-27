import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, Check, Plus } from "lucide-react";
import btcCoin from "@/assets/quarter-coin-btc.webp.asset.json";
import ngnCoin from "@/assets/quarter-coin-ngn.webp.asset.json";
import usdtCoin from "@/assets/quarter-coin-usdt.webp.asset.json";
import { hostedBanks } from "@/lib/bank.functions";
import type { Explained } from "@/server/rails/insights";
import { Btn, CountUp, Field, Notice, Pick, PinDots, Sheet, coinAmount, digits, lost, naira, useAct, useBank, useFn } from "./kit";

export type Held = { coin: string; balance: string };
export type Price = { coin: string; sell: string };
export type Moving = { coin: string; coins: string; naira: string; step: number; message: string | null };
export type Auto = { on: boolean; mine: boolean; minimum: string; bank: string | null; ending: string | null; own_account: boolean; has_account: boolean };
export type StageAct = "receive" | "sell" | "send" | "swap" | "buy";

const ART: Record<string, string> = { usdt: usdtCoin.url, btc: btcCoin.url, ngn: ngnCoin.url };
const RAIL = ["Receive", "Convert", "Cash out"] as const;
/** A minted coin: the real artwork where there is some, otherwise a struck disc with the coin's letters. */
function Coin({ c, size }: { c: string; size: number }) {
  const art = ART[c];
  return art ? <img src={art} alt="" width={size} height={size} className="qw-coin" style={{ width: size, height: size }} />
    : <span aria-hidden="true" className="qw-coin qw-coin-struck" style={{ width: size, height: size, fontSize: Math.max(10, size * 0.26) }}>{c.slice(0, 4).toUpperCase()}</span>;
}

/**
 * The wallet as one frosted stage: what it holds, what that is worth in naira at the price it sells for now, and
 * the journey every coin takes. The journey only ever shows what is really happening: it rests until a sale is
 * being processed, then the coin sits on the step that sale has reached.
 */
export function WalletStage({ held, prices, moving, auto, can, onAct }: { held: Held[] | null; prices: Price[]; moving: Moving | null; auto: Auto | null; can: Record<StageAct, boolean>; onAct: (a: StageAct) => void }) {
  const own = (held ?? []).filter((w) => w.coin !== "ngn" && Number(w.balance) > 0);
  const priced = own.filter((w) => prices.some((p) => p.coin === w.coin));
  const worth = priced.reduce((a, w) => a + Number(w.balance) * Number(prices.find((p) => p.coin === w.coin)?.sell ?? 0), 0);
  const lead = moving?.coin ?? own[0]?.coin ?? "usdt";
  // A sale's four steps on the three-stop journey: asked and moving, converting, on its way to the bank.
  const at = moving ? (moving.step <= 1 ? 0 : moving.step === 2 ? 1 : 2) : null;
  const line = moving ? moving.message ?? "Being processed." : auto?.on ? "Crypto you receive turns into naira by itself." : "Receive it, keep it, or sell it for naira.";
  const acts: [StageAct, string, ReactNode][] = [["receive", "Receive", <ArrowDownLeft key="i" className="h-[18px] w-[18px]" />], ["sell", "Sell", <Banknote key="i" className="h-[18px] w-[18px]" />], ["send", "Send", <ArrowUpRight key="i" className="h-[18px] w-[18px]" />], ["swap", "Swap", <ArrowLeftRight key="i" className="h-[18px] w-[18px]" />], ["buy", "Buy", <Plus key="i" className="h-[18px] w-[18px]" />]];
  return (
    <section className="qw-stage qb-rise" aria-label="Your crypto wallet" data-testid="wallet-stage">
      <div className="qw-coins" aria-hidden="true">
        <span className="qw-float"><Coin c={lead} size={104} /></span>
        <span className="qw-float qw-float-b"><Coin c={at !== null && at >= 1 ? "ngn" : lead === "btc" ? "usdt" : "btc"} size={62} /></span>
      </div>
      <p className="qw-eyebrow">{moving ? "Being processed" : priced.length ? "Worth about" : own.length ? "You hold" : "Your wallet"}</p>
      <p className="qw-figure" data-testid="wallet-worth">
        {moving ? naira(moving.naira) : held === null ? "Can't be shown right now" : priced.length ? <CountUp value={worth} format={(n) => naira(n)} /> : own[0] ? coinAmount(own[0].balance, own[0].coin) : "Nothing here yet"}
      </p>
      {moving ? <p className="qw-sub">for {coinAmount(moving.coins, moving.coin)}</p>
        : own.length ? <ul className="qw-held" aria-label="What you hold">{own.map((w) => <li key={w.coin}><Coin c={w.coin} size={22} /><span>{coinAmount(w.balance, w.coin)}</span></li>)}</ul>
          : <p className="qw-sub">Tap Receive to get your first coins.</p>}

      <div className="qw-rail" role="status" aria-live="polite" data-at={at ?? "rest"} data-auto={auto?.on ? "on" : "off"}>
        <ol>
          {RAIL.map((label, i) => {
            const past = at !== null && i < at, now = at === i;
            return (
              <li key={label} data-state={past ? "past" : now ? "now" : "next"}>
                <span className="qw-stop">{past ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" /> : now ? <Coin c={i >= 1 ? "ngn" : lead} size={26} /> : <i />}</span>
                <b>{label}</b>
              </li>
            );
          })}
        </ol>
        <span className="qw-track" aria-hidden="true"><span style={{ width: at === null ? "0%" : `${at * 50}%` }} /></span>
        <p>{line}</p>
      </div>

      <div className="qw-acts">
        {acts.map(([id, label, icon]) => <button key={id} type="button" disabled={!can[id]} onClick={() => onAct(id)} className="qb-press">{icon}<span>{label}</span></button>)}
      </div>
    </section>
  );
}

/** The customer's own auto-convert switch, and the bank account in their own name the naira goes to. */
export function AutoConvertCard({ auto, onChange }: { auto: Auto; onChange: (a: Auto) => void }) {
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [problem, setProblem] = useState<Explained | null>(null);
  async function flip(on: boolean) {
    if (busy) return;
    if (on && !auto.has_account) { setSheet(true); return; }
    setBusy(true); setProblem(null);
    try {
      const r = await act("crypto.auto_set", { on });
      if (r?.ok && r.auto) onChange(r.auto as Auto);
      else if (r?.needs_account) setSheet(true);
      else setProblem(r?.explained ?? lost);
    } catch { setProblem(lost); }
    setBusy(false);
  }
  const where = auto.has_account ? (auto.own_account ? `Paid into your account ending ${auto.ending ?? ""}`.trim() : `Paid into ${auto.bank ?? "your bank account"} ending ${auto.ending ?? ""}`.trim()) : "Add the bank account it should be paid into.";
  return (
    <section className="qw-auto" data-on={auto.on ? "true" : "false"} data-testid="auto-convert">
      <label className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <span className="min-w-0">
          <span className="block text-[16px] font-bold tracking-[-0.02em] text-foreground">Auto convert to naira</span>
          <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{auto.on ? `${where}.` : "Crypto you receive stays as crypto until you sell it."}</span>
        </span>
        <input type="checkbox" role="switch" aria-label="Auto convert to naira" className="qw-switch" checked={auto.on} disabled={busy} onChange={(e) => { void flip(e.target.checked); }} />
      </label>
      {auto.on ? (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border/70 pt-3">
          <p className="min-w-0 text-[13px] leading-snug text-muted-foreground">Each coin must meet the current exchange minimum and be worth at least {naira(auto.minimum, 0)}. Smaller amounts stay in your wallet.</p>
          <button type="button" onClick={() => setSheet(true)} className="qb-press shrink-0 rounded-lg bg-muted px-3 py-2 text-[13px] font-bold text-foreground">{auto.has_account && !auto.own_account ? "Change account" : "Use another account"}</button>
        </div>
      ) : null}
      {problem ? <div className="mt-3"><Notice e={problem} /></div> : null}
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Where the naira goes">{sheet ? <PayoutAccount onDone={(a) => { onChange(a); setSheet(false); }} /> : null}</Sheet>
    </section>
  );
}

/** Names the bank account, in the customer's own name, that converted crypto is paid into. Approved with their PIN. */
function PayoutAccount({ onDone }: { onDone: (a: Auto) => void }) {
  const act = useAct(), { scope, hasPin, canPay, onPin } = useBank();
  const loadBanks = useFn("banks", useServerFn(hostedBanks));
  const [banks, setBanks] = useState<{ code: string; name: string }[] | null>(null);
  const [bank, setBank] = useState("");
  const [account, setAccount] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Explained | null>(null);
  const token = scope.token;
  useEffect(() => {
    let live = true;
    loadBanks({ data: token ? { token } : {} }).then((list) => { if (live) setBanks(list); }, () => { if (live) setBanks([]); });
    return () => { live = false; };
  }, [loadBanks, token]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("crypto.auto_set", { on: true, bank_code: bank, account_number: account, bank_name: banks?.find((b) => b.code === bank)?.name ?? "", pin });
      if (r?.ok && r.auto) { onDone(r.auto as Auto); return; }
      setPin(""); setProblem(r?.explained ?? lost);
    } catch { setProblem(lost); }
    setBusy(false);
  }
  if (!canPay) return <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">This can't be changed on this page. Go back to the app to do it.</p>;
  if (!hasPin) return <div className="flex flex-col gap-4"><p className="text-[15px] leading-snug text-muted-foreground">Set your PIN first. It approves where your money goes.</p><Btn onClick={onPin}>Set my PIN</Btn></div>;
  return (
    <form onSubmit={(e) => { void save(e); }} className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">It must be an account in your own name. We check the name with the bank before anything is paid.</p>
      <Pick label="Bank" required value={bank} onChange={(e) => setBank(e.target.value)} disabled={banks === null}>
        <option value="">{banks === null ? "Loading banks…" : banks.length ? "Choose a bank" : "Banks couldn't be loaded"}</option>
        {(banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
      </Pick>
      <Field label="Account number" required inputMode="numeric" maxLength={10} value={account} onChange={(e) => setAccount(digits(e.target.value, 10))} className="text-[20px] font-bold tabular-nums" />
      <PinDots value={pin} onChange={setPin} wrong={Boolean(problem && /PIN/.test(problem.title))} label="Enter your PIN to approve" />
      <Btn type="submit" busy={busy} disabled={!bank || account.length !== 10 || pin.length !== 4}>Turn on auto convert</Btn>
      {problem ? <Notice e={problem} /> : null}
    </form>
  );
}
