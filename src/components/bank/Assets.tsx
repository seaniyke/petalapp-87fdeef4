import { WindowPager, useWindow } from "@/components/Pager";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeftRight, Bitcoin, Check, Clock, DollarSign, Landmark } from "lucide-react";
import type { Explained } from "@/server/rails/insights";
import { AutoConvertCard, WalletStage, type Auto, type StageAct } from "./CryptoStage";
import { Confirm } from "./Pay";
import { Btn, CopyButton, Empty, Field, Group, ItemDetail, Notice, Pick, Row, Sheet, Skeleton, Success, coinAmount, dollars, lost, moment, money, naira, newKey, quiet, useAct, useBank, useLoad, type Tell } from "./kit";

// ───── Crypto ─────
type Networks = Record<string, { id: string; label: string }[]>;
type Order = { id: string; coin: string; coins: string; naira: string; at: string | null };
type Sale = { id: string; coin: string; coins: string; naira: string; status: "processing" | "completed" | "failed"; step: number; message: string | null; ending: string | null; at: string | null };
type CryptoHome = { sales?: Sale[]; can_sell?: boolean; open: boolean; wallets: { coin: string; balance: string }[] | null; prices: { coin: string; buy: string; sell: string; market: string }[]; orders: Order[]; networks: Networks; exchange_fee_pct: number; exchange_fee_usdt?: number; can_pay: boolean; can_buy: boolean };
const COIN: Record<string, string> = { usdt: "Tether", usdc: "USD Coin", btc: "Bitcoin", eth: "Ethereum", ngn: "Naira" };
const Coin = ({ c }: { c: string }) => <span className="text-[12px] font-bold uppercase">{c.slice(0, 4)}</span>;

export function CryptoTab({ start = null, onStarted }: { /** A form asked for from the home screen; opened once, when the wallet allows it. */ start?: StageAct | null; onStarted?: () => void } = {}) {
  const { data, reload } = useLoad<CryptoHome>("crypto.home");
  // The customer's own auto-convert choice; the card is simply not shown when it can't be read.
  const autoLoad = useLoad<{ ok: boolean; auto?: Auto }>("crypto.auto");
  const [autoNow, setAutoNow] = useState<Auto | null>(null);
  const auto = autoNow ?? (autoLoad.data && autoLoad.data.ok && autoLoad.data.auto ? autoLoad.data.auto : null);
  const act = useAct(), { ask, askClosed, report } = useBank();
  const [panel, setPanel] = useState<"buy" | "sell" | "send" | "swap" | "receive" | null>(null);
  /** The assistant's request this tab is showing a form for, and the last one it looked at. */
  const guided = useRef<number | null>(null), looked = useRef(0);
  const [fill, setFill] = useState<Record<string, string>>({});
  const shut = () => { setPanel(null); if (guided.current !== null) { askClosed(guided.current); guided.current = null; } };
  // A form the assistant asked for opens here once crypto has loaded; when it can't, the assistant is told so.
  useEffect(() => {
    if (!ask || !ask.form.startsWith("crypto:") || data === null || looked.current === ask.seq) return;
    looked.current = ask.seq;
    if (data === false) { report("rejected", { reason: "unavailable" }); askClosed(ask.seq); return; }
    const form = ask.form.slice(7);
    if (!data.open || !data.can_pay || (form === "buy" && !data.can_buy) || (form !== "buy" && form !== "swap")) { report("rejected", { reason: "unavailable" }); askClosed(ask.seq); return; }
    guided.current = ask.seq; setFill(ask.fill); setPanel(form);
  }, [ask, data, report, askClosed]);
  // Leaving the tab ends the request. Checked a moment later, so a tab that is only being redrawn is not counted as left.
  const here = useRef(false);
  /** A request for this tab that has not opened its form yet, such as one that arrived while the tab was loading. */
  const pending = useRef<number | null>(null);
  pending.current = ask && ask.form.startsWith("crypto:") ? ask.seq : null;
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; const seq = guided.current ?? pending.current; if (seq !== null) window.setTimeout(() => { if (!here.current) askClosed(seq); }, 0); };
  }, [askClosed]);
  useEffect(() => {
    if (!start || !data) return;
    const may = start === "receive" || (data.can_pay && (start === "buy" ? data.can_buy : start === "sell" ? Boolean(data.can_sell) : true));
    if (data.open && may) setPanel(start);
    onStarted?.();
  }, [start, data, onStarted]);
  const tell: Tell = guided.current !== null ? report : quiet;
  const waiting = data ? (data.orders?.length ?? 0) + (data.sales?.length ?? 0) : 0;
  // While an order is being completed, look again every 20 seconds so it moves into the wallet by itself.
  useEffect(() => { if (!waiting) return; const t = window.setInterval(reload, 20_000); return () => window.clearInterval(t); }, [waiting, reload]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Explained | null>(null);
  /** The sale or order the customer tapped. Kept by id, so the open view follows it as it moves along. */
  const [seen, setSeen] = useState<{ kind: "sale" | "order"; id: string } | null>(null);
  const sales = useWindow(data ? data.sales ?? [] : []), orders = useWindow(data ? data.orders ?? [] : []);
  if (data === null) return <div className="flex flex-col gap-4"><Skeleton className="h-40 rounded-[22px]" /><Skeleton className="h-48 rounded-[22px]" /></div>;
  if (data === false) return <Empty icon={<Bitcoin className="h-6 w-6" />} title="Crypto can't be shown right now" body="Please try again in a moment."><Btn tone="soft" onClick={reload}>Try again</Btn></Empty>;
  async function turnOn() {
    setBusy(true); setProblem(null);
    try { const r = await act("crypto.open"); if (r?.ok) reload(); else setProblem(r?.explained ?? lost); } catch { setProblem(lost); }
    setBusy(false);
  }
  const prices = data.prices.length ? (
    <Group title="Prices now">
      {data.prices.map((p) => <Row key={p.coin} icon={<Coin c={p.coin} />} title={COIN[p.coin] ?? p.coin.toUpperCase()} sub={`Sell at ${naira(p.sell)}`} right={naira(p.buy)} />)}
    </Group>
  ) : null;
  if (!data.open) {
    return (
      <div className="flex flex-col gap-5">
        <Empty icon={<Bitcoin className="h-6 w-6" />} title="Hold and swap crypto" body="Receive USDT, Bitcoin and Ethereum, and swap between them and naira at the prices below.">
          <Btn busy={busy} onClick={() => { void turnOn(); }}>Turn on crypto</Btn>
        </Empty>
        {problem ? <Notice e={problem} /> : null}
        {prices}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <WalletStage held={data.wallets} prices={data.prices} moving={data.sales?.[0] ?? null} auto={auto}
        can={{ receive: true, sell: data.can_pay && Boolean(data.can_sell), send: data.can_pay, swap: data.can_pay, buy: data.can_pay && data.can_buy }} onAct={(a: StageAct) => setPanel(a)} />
      {auto ? <AutoConvertCard auto={auto} onChange={setAutoNow} /> : null}
      {data.sales?.length ? (
        <Group title="Being processed">
          {sales.slice.map((o) => <button key={o.id} type="button" aria-label={`Open sale of ${coinAmount(o.coins, o.coin)}`} onClick={() => setSeen({ kind: "sale", id: o.id })} className="block w-full rounded-none! p-4 text-left transition-colors active:bg-muted"><div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3"><p className="min-w-0 truncate text-[15px] font-semibold text-foreground">{coinAmount(o.coins, o.coin)} for {naira(o.naira)}</p><span className="text-[13px] font-semibold text-muted-foreground">Processing</span></div><Steps step={o.step} message={o.message} /></button>)}
          <WindowPager of={sales} label="Sale pages" className="px-4 py-2.5" />
        </Group>
      ) : null}
      {data.orders?.length ? (
        <Group title="Being completed">
          {orders.slice.map((o) => <Row key={o.id} icon={<Clock className="h-5 w-5 animate-pulse" />} title={coinAmount(o.coins, o.coin)} sub={`Paid ${naira(o.naira)} · arrives within minutes`} right={<span className="text-[13px] font-semibold text-muted-foreground">Processing</span>} chevron onClick={() => setSeen({ kind: "order", id: o.id })} />)}
          <WindowPager of={orders} label="Order pages" className="px-4 py-2.5" />
        </Group>
      ) : null}
      <Group title="Your wallets">
        {data.wallets === null ? <p className="p-4 text-[14px] text-muted-foreground">Your wallets can't be shown right now.</p>
          : data.wallets.length === 0 ? <p className="p-4 text-[14px] text-muted-foreground">Nothing here yet. Tap Receive to get your first coins.</p>
          : data.wallets.map((w) => <Row key={w.coin} icon={<Coin c={w.coin} />} title={COIN[w.coin] ?? w.coin.toUpperCase()} sub={w.coin.toUpperCase()} right={coinAmount(w.balance, w.coin)} />)}
      </Group>
      {prices}
      {data.exchange_fee_pct > 0 ? <p className="px-1 text-[13px] text-muted-foreground">Prices include a {data.exchange_fee_pct}% exchange fee.</p> : null}
      {(data.exchange_fee_usdt ?? 0) > 0 ? <p className="px-1 text-[13px] text-muted-foreground">Each swap has a {data.exchange_fee_usdt} USDT exchange fee.</p> : null}
      <Sheet open={panel === "buy"} onClose={shut} title="Buy crypto">{panel === "buy" ? <Buy onDone={() => { shut(); reload(); }} tell={tell} fill={guided.current !== null ? fill : {}} /> : null}</Sheet>
      <Sheet open={panel === "sell"} onClose={() => { setPanel(null); reload(); }} title="Sell crypto">{panel === "sell" ? <Sell wallets={data.wallets ?? []} onDone={() => { setPanel(null); reload(); }} /> : null}</Sheet>
      <Sheet open={panel === "send"} onClose={() => setPanel(null)} title="Send crypto">{panel === "send" ? <Send wallets={data.wallets ?? []} networks={data.networks ?? {}} onDone={() => { setPanel(null); reload(); }} /> : null}</Sheet>
      <Sheet open={panel === "swap"} onClose={shut} title="Swap">{panel === "swap" ? <Swap wallets={data.wallets ?? []} onDone={() => { shut(); reload(); }} tell={tell} fill={guided.current !== null ? fill : {}} /> : null}</Sheet>
      <Sheet open={panel === "receive"} onClose={() => setPanel(null)} title="Receive crypto">{panel === "receive" ? <Receive /> : null}</Sheet>
      <Sheet open={seen !== null} onClose={() => setSeen(null)} title={seen?.kind === "sale" ? "Crypto sale" : "Crypto purchase"}>
        {seen ? <Moving kind={seen.kind} sale={seen.kind === "sale" ? (data.sales ?? []).find((o) => o.id === seen.id) ?? null : null} order={seen.kind === "order" ? (data.orders ?? []).find((o) => o.id === seen.id) ?? null : null} onClose={() => setSeen(null)} /> : null}
      </Sheet>
    </div>
  );
}

/** One sale or purchase still on its way, opened up. When it has left the list it has finished, and the view says so. */
function Moving({ kind, sale, order, onClose }: { kind: "sale" | "order"; sale: Sale | null; order: Order | null; onClose: () => void }) {
  const o = sale ?? order;
  if (!o) return <Success title={kind === "sale" ? "Paid" : "Arrived"} body={kind === "sale" ? "This sale has finished. The naira is in your account." : "This purchase has finished. The coins are in your wallet."} onDone={onClose} />;
  const when = moment(o.at);
  return (
    <ItemDetail icon={<Clock className="h-5 w-5" />} amount={sale ? naira(sale.naira) : coinAmount(o.coins, o.coin)} status="Being processed" state="warn" reference={o.id}
      facts={sale
        ? [["You sold", coinAmount(sale.coins, sale.coin)], ["You get", naira(sale.naira)], ...(sale.ending ? [["Paid to", `Account ending ${sale.ending}`] as [string, string]] : []), ...(when ? [["Started", when] as [string, string]] : [])]
        : [["You are buying", coinAmount(o.coins, o.coin)], ["You paid", naira(o.naira)], ["Arrives", "Within minutes"], ...(when ? [["Started", when] as [string, string]] : [])]}>
      {sale ? <div className="rounded-[22px] bg-card p-4 shadow-(--qb-shadow)"><Steps step={sale.step} message={sale.message} /></div> : null}
      <p className="text-center text-[13px] text-muted-foreground">You don't need to do anything. This updates by itself.</p>
    </ItemDetail>
  );
}

const STEPS = ["Received", "Converting", "Sending", "Paid"] as const;
/** Where a sale is, as four steps. The one being worked on breathes; nothing here ever reads as a failure. */
function Steps({ step, message }: { step: number; message: string | null }) {
  const done = step >= STEPS.length;
  return (
    <div className="mt-3" role="status" aria-live="polite">
      <ol className="grid grid-cols-4 gap-1.5" aria-label={`Step ${Math.min(step, STEPS.length)} of ${STEPS.length}`}>
        {STEPS.map((label, i) => {
          const n = i + 1, past = n < step || done, now = n === step && !done;
          return (
            <li key={label} className="flex min-w-0 flex-col gap-1.5">
              <span className="relative block h-1.5 overflow-hidden rounded-full bg-muted">
                <span className={`absolute inset-y-0 left-0 rounded-full bg-[var(--qb-good)] transition-[width] duration-700 ease-out ${past ? "w-full" : now ? "w-2/3 motion-safe:animate-pulse" : "w-0"}`} />
              </span>
              <span className={`flex items-center gap-1 truncate text-[12px] font-semibold ${past || now ? "text-foreground" : "text-muted-foreground"}`}>{past ? <Check className="h-3 w-3 shrink-0 text-[var(--qb-good)]" aria-hidden="true" /> : null}{label}</span>
            </li>
          );
        })}
      </ol>
      {message ? <p className="mt-2.5 text-[13px] leading-snug text-muted-foreground">{message}</p> : null}
    </div>
  );
}

const SELLABLE = ["usdt", "usdc", "btc", "eth"];
type SellQuote = { coin: string; give: string; rate: string; get: string; exchange_fee: string };
/** Sells a coin into the customer's own bank account. Once approved it is paid at once, or shown as being processed until the money lands. */
function Sell({ wallets, onDone }: { wallets: { coin: string; balance: string }[]; onDone: () => void }) {
  const act = useAct(), { refresh } = useBank();
  const mine = wallets.filter((w) => SELLABLE.includes(w.coin) && Number(w.balance) > 0);
  const [coin, setCoin] = useState(mine[0]?.coin ?? "usdt");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [quote, setQuote] = useState<SellQuote | null>(null);
  const [key, setKey] = useState(newKey);
  const [sale, setSale] = useState<Sale | null>(null);
  const have = wallets.find((w) => w.coin === coin)?.balance ?? "0";
  // While the money is on its way, look again every few seconds so the steps move by themselves.
  const watching = sale && sale.status === "processing" ? sale.id : null;
  useEffect(() => {
    if (!watching) return;
    const t = window.setInterval(() => { act("crypto.sale", { id: watching }).then((r) => { if (r?.ok && r.sale) setSale(r.sale as Sale); }, () => undefined); }, 6000);
    return () => window.clearInterval(t);
  }, [watching, act]);
  useEffect(() => { if (sale?.status === "completed") void refresh(); }, [sale?.status, refresh]);
  async function price(keep?: Explained) {
    setBusy(true); setRefusal(keep ?? null);
    try { const r = await act("crypto.sell_quote", { coin, amount }); if (r?.ok) setQuote(r); else { setQuote(null); setRefusal(r?.explained ?? lost); } } catch { setRefusal(lost); }
    setBusy(false);
  }
  async function go(pin: string) {
    if (!quote) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await act("crypto.sell", { coin, amount, rate: quote.rate, pin, key });
      if (r?.ok && r.sale) { void refresh(); setSale(r.sale as Sale); }
      else if (r?.moved) { setKey(newKey()); await price(r.explained); return; }
      else { if (r?.explained?.nothingMoved) setKey(newKey()); setRefusal(r?.explained ?? lost); }
    } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (sale?.status === "completed") return <Success title="Paid" body={`${naira(sale.naira)} is in your bank account${sale.ending ? ` ending ${sale.ending}` : ""}.`} onDone={onDone} />;
  if (sale) {
    return (
      <div className="flex flex-col gap-5 pb-1 pt-2">
        <div className="qb-rise rounded-2xl bg-muted p-4">
          <p className="text-[13px] font-medium text-muted-foreground">Being processed</p>
          <p className="mt-1 text-[24px] font-bold tabular-nums text-foreground">{naira(sale.naira)}</p>
          <p className="text-[13px] text-muted-foreground">for {coinAmount(sale.coins, sale.coin)}{sale.ending ? ` · to your account ending ${sale.ending}` : ""}</p>
          <Steps step={sale.step} message={sale.message} />
        </div>
        <p className="text-center text-[13px] leading-snug text-muted-foreground">Your price is fixed. You can close this; we'll finish it and email you when the money lands.</p>
        <Btn tone="soft" onClick={onDone}>Close</Btn>
      </div>
    );
  }
  if (quote) {
    return <Confirm busy={busy} refusal={refusal} cta={`Sell ${coin.toUpperCase()}`} onPay={(pin) => { void go(pin); }} onBack={() => { setQuote(null); setRefusal(null); }}
      rows={[["You sell", coinAmount(quote.give, coin)], ["Price", `${naira(quote.rate)} per ${coin.toUpperCase()}`], ...(Number(quote.exchange_fee) > 0 ? [["Exchange fee (included)", naira(quote.exchange_fee)] as [string, string]] : []), ["You get", naira(quote.get), true]]}>
      <p className="text-center text-[13px] text-muted-foreground">Paid into your bank account. This is the price you get once you approve.</p>
    </Confirm>;
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) void price(); }} className="flex flex-col gap-4">
      <Pick label="Coin" value={coin} onChange={(e) => { setCoin(e.target.value); setAmount(""); }}>{(mine.length ? mine.map((w) => w.coin) : SELLABLE).map((c) => <option key={c} value={c}>{COIN[c]} ({c.toUpperCase()})</option>)}</Pick>
      <Field label={`Amount (${coin.toUpperCase()})`} required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 20))} className="text-[22px] font-bold tabular-nums" hint={`You have ${coinAmount(have, coin)}.`} />
      {Number(have) > 0 ? <button type="button" className="-mt-2 self-start text-[13px] font-semibold text-foreground underline underline-offset-4" onClick={() => setAmount(String(have))}>Sell all</button> : null}
      <Btn type="submit" busy={busy} disabled={!(Number(amount) > 0) || Number(amount) > Number(have)}>See the price</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}

const BUYABLE = ["usdt", "btc", "eth"];
type BuyQuote = { coin: string; pay: string; rate: string; get: string; exchange_fee: string };
/** Buys a coin with the naira bank balance. The price is fixed when the customer approves; the coins arrive at once or within minutes. */
function Buy({ onDone, tell = quiet, fill = {} }: { onDone: () => void; tell?: Tell; fill?: Record<string, string> }) {
  const act = useAct(), { refresh } = useBank();
  const [coin, setCoin] = useState(fill["coin"] && BUYABLE.includes(fill["coin"]) ? fill["coin"] : "usdt");
  const [amount, setAmount] = useState(fill["amount"] ?? "");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [quote, setQuote] = useState<BuyQuote | null>(null);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<"now" | "soon" | null>(null);
  async function price(keep?: Explained) {
    setBusy(true); setRefusal(keep ?? null);
    try { const r = await act("crypto.buy_quote", { coin, amount }); if (r?.ok) setQuote(r); else { setQuote(null); setRefusal(r?.explained ?? lost); } } catch { setRefusal(lost); }
    setBusy(false);
  }
  async function go(pin: string) {
    if (!quote) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await act("crypto.buy", { coin, amount, rate: quote.rate, pin, key });
      if (r?.ok) { void refresh(); setDone(r.status === "successful" ? "now" : "soon"); tell("completed", { outcome: r.status === "successful" ? "successful" : "pending" }, { side: "buy", asset: coin.toUpperCase(), pay: Number(quote.pay), receive: Number(quote.get), rate: Number(quote.rate), currency: "NGN" }); }
      else if (r?.moved) { setKey(newKey()); await price(r.explained); return; }
      else { if (r?.explained?.nothingMoved) setKey(newKey()); setRefusal(r?.explained ?? lost); tell("failed", { reason: "refused", nothingMoved: r?.explained?.nothingMoved === true }); }
    } catch { setRefusal(lost); tell("failed", { nothingMoved: false }); }
    setBusy(false);
  }
  if (done && quote) {
    return done === "now"
      ? <Success title="Bought" body={`${coinAmount(quote.get, coin)} is in your wallet.`} onDone={onDone} />
      : <Success title="Order received" body={`You've paid ${naira(quote.pay)}. Your ${coinAmount(quote.get, coin)} is being completed at this price and will be in your wallet within about 10 minutes. There's nothing more you need to do.`} onDone={onDone} />;
  }
  if (quote) {
    return <Confirm busy={busy} refusal={refusal} cta={`Buy ${coin.toUpperCase()}`} onPay={(pin) => { void go(pin); }} onBack={() => { setQuote(null); setRefusal(null); }}
      rows={[["You pay", naira(quote.pay)], ["Price", `${naira(quote.rate)} per ${coin.toUpperCase()}`], ...(Number(quote.exchange_fee) > 0 ? [["Exchange fee (included)", naira(quote.exchange_fee)] as [string, string]] : []), ["You get", coinAmount(quote.get, coin), true]]}>
      <p className="text-center text-[13px] text-muted-foreground">Paid from your naira balance. This is the price you get once you approve.</p>
    </Confirm>;
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) void price(); }} className="flex flex-col gap-4">
      <Pick label="Coin" value={coin} onChange={(e) => setCoin(e.target.value)}>{BUYABLE.map((c) => <option key={c} value={c}>{COIN[c]} ({c.toUpperCase()})</option>)}</Pick>
      <Field label="Amount (₦)" required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(money(e.target.value, 12))} className="text-[22px] font-bold tabular-nums" hint="Paid from your naira balance. ₦100 or more." />
      <Btn type="submit" busy={busy} disabled={!(Number(amount) >= 100)}>See the price</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}

/** Sends a coin to a wallet somewhere else. */
function Send({ wallets, networks, onDone }: { wallets: { coin: string; balance: string }[]; networks: Networks; onDone: () => void }) {
  const act = useAct();
  const [coin, setCoin] = useState("usdt");
  const nets = networks[coin] ?? [];
  const [network, setNetwork] = useState("trc20");
  const [address, setAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [fee, setFee] = useState<string | null>(null);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<string | null>(null);
  const have = wallets.find((w) => w.coin === coin)?.balance ?? null;
  const net = nets.find((n) => n.id === network) ?? nets[0];
  const details = { coin, network: net?.id ?? "", address: address.trim(), amount };
  async function check(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("crypto.send_check", details); if (r?.ok) setFee(String(r.fee ?? "0")); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  async function go(pin: string) {
    setBusy(true); setRefusal(null);
    try {
      const r = await act("crypto.send", { ...details, pin, key });
      if (r?.ok) setDone(r.status === "successful" ? "It has been sent." : "It's on its way. Most arrive within a few minutes.");
      else { if (r?.explained?.nothingMoved) setKey(newKey()); setRefusal(r?.explained ?? lost); }
    } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (done) return <Success title="Sent" body={`${coinAmount(amount, coin)} to ${address.trim().slice(0, 6)}…${address.trim().slice(-4)}. ${done}`} onDone={onDone} />;
  if (fee !== null) {
    return <Confirm busy={busy} refusal={refusal} cta={`Send ${coin.toUpperCase()}`} onPay={(pin) => { void go(pin); }} onBack={() => { setFee(null); setRefusal(null); }}
      rows={[["You send", coinAmount(amount, coin), true], ["To", <span key="a" className="break-all font-mono text-[13px]">{address.trim()}</span>], ["Network", net?.label ?? ""], ...(Number(fee) > 0 ? [["Fee", coinAmount(fee, coin)] as [string, string]] : [])]}>
      <p className="rounded-2xl bg-[var(--qb-warn)]/15 p-3.5 text-[13px] leading-snug text-foreground">Check the address and network once more. Crypto sent to the wrong address or network can't be brought back.</p>
    </Confirm>;
  }
  return (
    <form onSubmit={(e) => { void check(e); }} className="flex flex-col gap-4">
      <Pick label="Coin" value={coin} onChange={(e) => { setCoin(e.target.value); setNetwork(networks[e.target.value]?.[0]?.id ?? ""); }}>{BUYABLE.map((c) => <option key={c} value={c}>{COIN[c]} ({c.toUpperCase()})</option>)}</Pick>
      {nets.length > 1 ? <Pick label="Network" value={net?.id ?? ""} onChange={(e) => setNetwork(e.target.value)}>{nets.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</Pick> : null}
      <Field label="Wallet address" required autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={120} value={address} onChange={(e) => setAddress(e.target.value.replace(/\s/g, ""))} className="font-mono text-[14px]" hint={net ? `A ${net.label} address.` : undefined} />
      <Field label={`Amount (${coin.toUpperCase()})`} required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 18))} className="text-[22px] font-bold tabular-nums" hint={have !== null ? `You have ${coinAmount(have, coin)}.` : undefined} />
      <Btn type="submit" busy={busy} disabled={!(Number(amount) > 0) || address.trim().length < 20}>Continue</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}

const SWAPPABLE = ["usdt", "ngn", "btc", "eth"];
function Swap({ wallets, onDone, tell = quiet, fill = {} }: { wallets: { coin: string; balance: string }[]; onDone: () => void; tell?: Tell; fill?: Record<string, string> }) {
  const act = useAct();
  const [from, setFrom] = useState(fill["from"] && SWAPPABLE.includes(fill["from"]) ? fill["from"] : "usdt");
  const [to, setTo] = useState("ngn");
  const [amount, setAmount] = useState(fill["amount"] ?? "");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [quote, setQuote] = useState<{ quote_id: string; get: string; exchange_fee: string } | null>(null);
  const [key] = useState(newKey);
  const [done, setDone] = useState(false);
  const have = wallets.find((w) => w.coin === from)?.balance ?? null;
  async function price(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("crypto.quote", { from, to, amount }); if (r?.ok) setQuote(r); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  async function go(pin: string) {
    if (!quote) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("crypto.swap", { quote_id: quote.quote_id, pin, key }); if (r?.ok) { setDone(true); tell("completed", { outcome: "successful" }, { side: to === "ngn" ? "sell" : "buy", asset: (to === "ngn" ? from : to).toUpperCase(), pay: Number(amount), receive: Number(quote.get), quote_id: quote.quote_id }); } else { setRefusal(r?.explained ?? lost); tell("failed", { reason: "refused", nothingMoved: r?.explained?.nothingMoved === true }); } } catch { setRefusal(lost); tell("failed", { nothingMoved: false }); }
    setBusy(false);
  }
  if (done && quote) return <Success title="Swapped" body={`You got ${coinAmount(quote.get, to)} for ${coinAmount(amount, from)}.`} onDone={onDone} />;
  if (quote) {
    return <Confirm busy={busy} refusal={refusal} cta="Swap now" onPay={(pin) => { void go(pin); }} onBack={() => { setQuote(null); setRefusal(null); }}
      rows={[["You pay", coinAmount(amount, from)], ...(Number(quote.exchange_fee) > 0 ? [["Exchange fee", coinAmount(quote.exchange_fee, to)] as [string, string]] : []), ["You get", coinAmount(quote.get, to), true]]}>
      <p className="text-center text-[13px] text-muted-foreground">This price holds for a few seconds.</p>
    </Confirm>;
  }
  return (
    <form onSubmit={(e) => { void price(e); }} className="flex flex-col gap-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
        <Pick label="From" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value === to) setTo(from); }}>{SWAPPABLE.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}</Pick>
        <button type="button" aria-label="Switch the two currencies" onClick={() => { setFrom(to); setTo(from); }} className="qb-press mb-1.5 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-foreground"><ArrowLeftRight className="h-4 w-4" /></button>
        <Pick label="To" value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value === from) setFrom(to); }}>{SWAPPABLE.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}</Pick>
      </div>
      <Field label={`Amount (${from.toUpperCase()})`} required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 18))} className="text-[22px] font-bold tabular-nums" hint={have !== null ? `You have ${coinAmount(have, from)}.` : undefined} />
      <Btn type="submit" busy={busy} disabled={!(Number(amount) > 0)}>See the price</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}
function Receive() {
  const [coin, setCoin] = useState("usdt");
  const [network, setNetwork] = useState("");
  const nets = useLoad<{ ok: boolean; standard?: string | null; networks: { id: string; name: string }[] }>("crypto.networks", { coin });
  const list = nets.data && nets.data.ok ? nets.data.networks : [];
  const chosen = network && list.some((n) => n.id === network) ? network : "";
  const { data } = useLoad<{ ok: boolean; address?: string | null; network?: string | null; tag?: string | null; explained?: Explained }>("crypto.address", chosen ? { coin, network: chosen } : { coin });
  const on = data && data.ok && data.network ? list.find((n) => n.id === data.network)?.name ?? data.network.toUpperCase() : null;
  return (
    <div className="flex flex-col gap-4">
      <Pick label="Coin" value={coin} onChange={(e) => { setCoin(e.target.value); setNetwork(""); }}>{["usdt", "usdc", "btc", "eth"].map((c) => <option key={c} value={c}>{COIN[c]} ({c.toUpperCase()})</option>)}</Pick>
      {list.length > 1 ? <Pick label="Network" value={chosen} onChange={(e) => setNetwork(e.target.value)}><option value="">Standard</option>{list.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Pick> : null}
      {data === null ? <Skeleton className="h-24" />
        : data === false || !data.ok ? <Notice e={(data !== false && data.explained) || { title: "The address can't be shown right now", body: "Please try again in a moment.", nothingMoved: true, actions: [] }} />
        : !data.address ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Your address is being made. Close this and open it again in a few seconds.</p>
        : (
          <div className="qb-rise rounded-2xl bg-muted p-4">
            <p className="text-[12px] font-medium text-muted-foreground">Your {coin.toUpperCase()} address{on ? ` · ${on}` : ""}</p>
            <p className="mt-1.5 break-all font-mono text-[15px] font-semibold leading-snug text-foreground">{data.address}</p>
            {data.tag ? <p className="mt-2 text-[13px] text-muted-foreground">Memo / tag: <span className="font-mono font-semibold text-foreground">{data.tag}</span></p> : null}
            <div className="mt-3"><CopyButton text={data.address} label="Copy address" /></div>
          </div>
        )}
      <p className="text-[13px] leading-snug text-muted-foreground">Send only {coin.toUpperCase()}{on ? ` on ${on}` : ""} to this address. Anything else sent here is lost.</p>
    </div>
  );
}

// ───── Dollars ─────
type Route = { type: string | null; routing: string | null; swift: string | null; number: string | null; bank: string | null; address: string | null };
type DollarsHome = { state: string; can_pay: boolean; check_url?: string | null; reasons?: string[]; balance?: string | null; details?: { name: string | null; number: string | null; bank: string | null; consent_url: string | null; routes: Route[] } | null };

export function DollarsTab() {
  const { data, reload } = useLoad<DollarsHome>("dollars.home");
  const { practice } = useBank();
  const [panel, setPanel] = useState<"apply" | "convert" | null>(null);
  if (data === null) return <div className="flex flex-col gap-4"><Skeleton className="h-40 rounded-[22px]" /><Skeleton className="h-48 rounded-[22px]" /></div>;
  if (data === false || data.state === "unavailable") return <Empty icon={<DollarSign className="h-6 w-6" />} title="Your dollar account can't be shown right now" body="Please try again in a moment."><Btn tone="soft" onClick={reload}>Try again</Btn></Empty>;
  const apply = <Sheet open={panel === "apply"} onClose={() => setPanel(null)} title="Dollar account">{panel === "apply" ? <Apply onDone={() => { setPanel(null); reload(); }} /> : null}</Sheet>;
  if (data.state === "none" || data.state === "failed" || data.state === "closed") {
    return (
      <div className="flex flex-col gap-5">
        <Empty icon={<DollarSign className="h-6 w-6" />} title="Get paid in dollars" body="A US account in your own name. Receive dollars from abroad and move them to your naira balance whenever you like.">
          <Btn onClick={() => setPanel("apply")}>{data.state === "failed" ? "Try again" : "Open a dollar account"}</Btn>
        </Empty>
        {data.state === "failed" && data.reasons?.length ? <Notice e={{ title: "Your last application wasn't approved", body: data.reasons.join(" "), nothingMoved: true, actions: [] }} /> : null}
        {apply}
      </div>
    );
  }
  if (data.state !== "active") {
    return (
      <Empty icon={<DollarSign className="h-6 w-6" />} title={data.state === "action_required" ? "One more thing is needed" : "Your account is being checked"} body={data.reasons?.length ? data.reasons.join(" ") : "Finish the short identity check and your account opens, usually within minutes."}>
        {data.check_url ? <a href={data.check_url} rel="noreferrer" className="qb-press inline-flex h-[52px] w-full items-center justify-center rounded-2xl bg-primary px-5 text-[15px] font-semibold text-primary-foreground">Continue my check</a> : null}
        <Btn tone="soft" onClick={reload}>I've finished. Check again</Btn>
      </Empty>
    );
  }
  const d = data.details, us = d?.routes ?? [];
  return (
    <div className="flex flex-col gap-5">
      <section className="qb-card-ink qb-rise rounded-[26px] p-6 shadow-(--qb-shadow)">
        <p className="text-[13px] font-semibold uppercase tracking-[0.12em] opacity-70">Dollar balance</p>
        <p className="mt-2 text-[40px] font-bold leading-none tracking-tight tabular-nums">{data.balance == null ? "—" : dollars(data.balance)}</p>
        <button type="button" disabled={!data.can_pay || !(Number(data.balance) > 0)} onClick={() => setPanel("convert")} className="qb-press mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 text-[14px] font-bold text-black disabled:opacity-40"><ArrowLeftRight className="h-4 w-4" />Move to naira</button>
      </section>
      {d?.consent_url ? <a href={d.consent_url} rel="noreferrer" className="rounded-2xl bg-[var(--qb-warn)]/15 p-4 text-[14px] font-semibold text-foreground">The bank needs your agreement before money can arrive. Tap to review and accept.</a> : null}
      {us.length ? us.map((r, i) => (
        <Group key={i} title={r.type ? `Receive by ${r.type.toUpperCase()}` : "Receiving details"}>
          {([["Account name", d?.name], ["Account number", r.number], ["Routing number", r.routing], ["SWIFT code", r.swift], ["Bank", r.bank], ["Bank address", r.address]] as [string, string | null | undefined][]).filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
              <div className="min-w-0"><p className="text-[12px] font-medium text-muted-foreground">{k}</p><p className="mt-0.5 break-words text-[15px] font-semibold text-foreground">{v}</p></div>
              <CopyButton text={v!} />
            </div>
          ))}
        </Group>
      )) : <Group><Row icon={<Landmark className="h-5 w-5" />} title={practice ? "Receiving details show here once you are live" : "Your receiving details are being prepared"} sub={practice ? "Practice mode has no account that can be paid into." : "Check back in a few minutes."} /></Group>}
      <Sheet open={panel === "convert"} onClose={() => setPanel(null)} title="Move to naira">{panel === "convert" ? <Convert balance={data.balance ?? "0"} onDone={() => { setPanel(null); reload(); }} /> : null}</Sheet>
    </div>
  );
}

function Apply({ onDone }: { onDone: () => void }) {
  const act = useAct(), { practice } = useBank();
  const [dob, setDob] = useState("");
  const [bvn, setBvn] = useState("");
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [postal, setPostal] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await act("dollars.apply", { date_of_birth: dob, bvn, address: { street, city, state, postal_code: postal } });
      if (r?.ok && r.url) { window.location.assign(r.url); return; }
      // Practice mode has no identity check to go to: the account simply opens.
      if (r?.ok && practice) { onDone(); return; }
      setRefusal(r?.ok ? { title: "Almost there", body: "Close this and tap “Continue my check” to finish.", nothingMoved: true, actions: [] } : r?.explained ?? lost);
    } catch { setRefusal(lost); }
    setBusy(false);
  }
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">The US bank asks for these once, then a short identity check with your ID. Your BVN is sent to the bank and not kept here.</p>
      <Field label="Date of birth" type="date" required value={dob} onChange={(e) => setDob(e.target.value)} />
      <Field label="BVN" required inputMode="numeric" maxLength={11} value={bvn} onChange={(e) => setBvn(e.target.value.replace(/\D/g, "").slice(0, 11))} />
      <Field label="Home address" required maxLength={120} autoComplete="street-address" value={street} onChange={(e) => setStreet(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="City" required maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} />
        <Field label="State" required maxLength={60} value={state} onChange={(e) => setState(e.target.value)} />
      </div>
      <Field label="Postal code" required maxLength={12} value={postal} onChange={(e) => setPostal(e.target.value)} />
      <Btn type="submit" busy={busy} disabled={!dob || bvn.length !== 11 || street.trim().length < 2 || city.trim().length < 2 || state.trim().length < 2 || postal.trim().length < 3}>Continue to the identity check</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}
function Convert({ balance, onDone }: { balance: string; onDone: () => void }) {
  const act = useAct(), { refresh } = useBank();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [quote, setQuote] = useState<{ rate: string; ngn: string } | null>(null);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<string | null>(null);
  async function price(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("dollars.quote", { amount }); if (r?.ok) setQuote(r); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  async function go(pin: string) {
    setBusy(true); setRefusal(null);
    try {
      const r = await act("dollars.convert", { amount, pin, key });
      if (r?.ok) { void refresh(); setDone(r.status === "successful" ? "It's in your naira balance." : "It's on its way to your naira balance."); }
      else { if (r?.explained?.nothingMoved) setKey(newKey()); setRefusal(r?.explained ?? lost); }
    } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (done) return <Success title="Moved to naira" body={`${dollars(amount)} moved. ${done}`} onDone={onDone} />;
  if (quote) {
    return <Confirm busy={busy} refusal={refusal} cta={`Move ${dollars(amount)}`} onPay={(pin) => { void go(pin); }} onBack={() => { setQuote(null); setRefusal(null); }}
      rows={[["You move", dollars(amount)], ["Rate", `${naira(quote.rate)} per $1`], ["You get", naira(quote.ngn), true]]}>
      <p className="text-center text-[13px] text-muted-foreground">The rate is set at the moment you approve, so the final amount can differ slightly.</p>
    </Confirm>;
  }
  return (
    <form onSubmit={(e) => { void price(e); }} className="flex flex-col gap-4">
      <Field label="Amount ($)" required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(money(e.target.value, 9))} className="text-[22px] font-bold tabular-nums" hint={`You have ${dollars(balance)}.`} />
      <Btn tone="soft" className="h-10" onClick={() => setAmount(String(Number(balance) || ""))}>Move everything</Btn>
      <Btn type="submit" busy={busy} disabled={!(Number(amount) > 0)}>See what I get</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}
