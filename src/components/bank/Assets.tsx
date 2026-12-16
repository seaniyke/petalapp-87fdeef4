import { useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowLeftRight, Bitcoin, DollarSign, Landmark } from "lucide-react";
import type { Explained } from "@/server/rails/insights";
import { Confirm } from "./Pay";
import { Btn, CopyButton, Empty, Field, Group, Notice, Pick, Row, Sheet, Skeleton, Success, coinAmount, dollars, lost, money, naira, newKey, useAct, useBank, useLoad } from "./kit";

// ───── Crypto ─────
type CryptoHome = { open: boolean; wallets: { coin: string; balance: string }[] | null; prices: { coin: string; buy: string; sell: string; market: string }[]; exchange_fee_pct: number; can_pay: boolean };
const COIN: Record<string, string> = { usdt: "Tether", btc: "Bitcoin", eth: "Ethereum", ngn: "Naira" };
const Coin = ({ c }: { c: string }) => <span className="text-[12px] font-bold uppercase">{c.slice(0, 4)}</span>;

export function CryptoTab() {
  const { data, reload } = useLoad<CryptoHome>("crypto.home");
  const act = useAct();
  const [panel, setPanel] = useState<"swap" | "receive" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Explained | null>(null);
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
      <div className="grid grid-cols-2 gap-2.5">
        <Btn onClick={() => setPanel("swap")} disabled={!data.can_pay}><ArrowLeftRight className="h-4 w-4" />Swap</Btn>
        <Btn tone="soft" className="bg-card shadow-(--qb-shadow)" onClick={() => setPanel("receive")}><ArrowDownLeft className="h-4 w-4" />Receive</Btn>
      </div>
      <Group title="Your wallets">
        {data.wallets === null ? <p className="p-4 text-[14px] text-muted-foreground">Your wallets can't be shown right now.</p>
          : data.wallets.length === 0 ? <p className="p-4 text-[14px] text-muted-foreground">Nothing here yet. Tap Receive to get your first coins.</p>
          : data.wallets.map((w) => <Row key={w.coin} icon={<Coin c={w.coin} />} title={COIN[w.coin] ?? w.coin.toUpperCase()} sub={w.coin.toUpperCase()} right={coinAmount(w.balance, w.coin)} />)}
      </Group>
      {prices}
      {data.exchange_fee_pct > 0 ? <p className="px-1 text-[13px] text-muted-foreground">Prices include a {data.exchange_fee_pct}% exchange fee.</p> : null}
      <Sheet open={panel === "swap"} onClose={() => setPanel(null)} title="Swap">{panel === "swap" ? <Swap wallets={data.wallets ?? []} onDone={() => { setPanel(null); reload(); }} /> : null}</Sheet>
      <Sheet open={panel === "receive"} onClose={() => setPanel(null)} title="Receive crypto">{panel === "receive" ? <Receive /> : null}</Sheet>
    </div>
  );
}

const SWAPPABLE = ["usdt", "ngn", "btc", "eth"];
function Swap({ wallets, onDone }: { wallets: { coin: string; balance: string }[]; onDone: () => void }) {
  const act = useAct();
  const [from, setFrom] = useState("usdt");
  const [to, setTo] = useState("ngn");
  const [amount, setAmount] = useState("");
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
    try { const r = await act("crypto.swap", { quote_id: quote.quote_id, pin, key }); if (r?.ok) setDone(true); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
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
  const { data } = useLoad<{ ok: boolean; address?: string | null; network?: string | null; tag?: string | null; explained?: Explained }>("crypto.address", { coin });
  return (
    <div className="flex flex-col gap-4">
      <Pick label="Coin" value={coin} onChange={(e) => setCoin(e.target.value)}>{["usdt", "btc", "eth"].map((c) => <option key={c} value={c}>{COIN[c]} ({c.toUpperCase()})</option>)}</Pick>
      {data === null ? <Skeleton className="h-24" />
        : data === false || !data.ok ? <Notice e={(data !== false && data.explained) || { title: "The address can't be shown right now", body: "Please try again in a moment.", nothingMoved: true, actions: [] }} />
        : !data.address ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Your address is being made. Close this and open it again in a few seconds.</p>
        : (
          <div className="qb-rise rounded-2xl bg-muted p-4">
            <p className="text-[12px] font-medium text-muted-foreground">Your {coin.toUpperCase()} address{data.network ? ` · ${data.network.toUpperCase()} network` : ""}</p>
            <p className="mt-1.5 break-all font-mono text-[15px] font-semibold leading-snug text-foreground">{data.address}</p>
            {data.tag ? <p className="mt-2 text-[13px] text-muted-foreground">Memo / tag: <span className="font-mono font-semibold text-foreground">{data.tag}</span></p> : null}
            <div className="mt-3"><CopyButton text={data.address} label="Copy address" /></div>
          </div>
        )}
      <p className="text-[13px] leading-snug text-muted-foreground">Send only {coin.toUpperCase()}{data && data.ok && data.network ? ` on the ${data.network.toUpperCase()} network` : ""} to this address. Anything else sent here is lost.</p>
    </div>
  );
}

// ───── Dollars ─────
type Route = { type: string | null; routing: string | null; swift: string | null; number: string | null; bank: string | null; address: string | null };
type DollarsHome = { state: string; can_pay: boolean; check_url?: string | null; reasons?: string[]; balance?: string | null; details?: { name: string | null; number: string | null; bank: string | null; consent_url: string | null; routes: Route[] } | null };

export function DollarsTab() {
  const { data, reload } = useLoad<DollarsHome>("dollars.home");
  const [panel, setPanel] = useState<"apply" | "convert" | null>(null);
  if (data === null) return <div className="flex flex-col gap-4"><Skeleton className="h-40 rounded-[22px]" /><Skeleton className="h-48 rounded-[22px]" /></div>;
  if (data === false || data.state === "unavailable") return <Empty icon={<DollarSign className="h-6 w-6" />} title="Your dollar account can't be shown right now" body="Please try again in a moment."><Btn tone="soft" onClick={reload}>Try again</Btn></Empty>;
  const apply = <Sheet open={panel === "apply"} onClose={() => setPanel(null)} title="Dollar account">{panel === "apply" ? <Apply /> : null}</Sheet>;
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
        <button type="button" disabled={!data.can_pay || !(Number(data.balance) > 0)} onClick={() => setPanel("convert")} className="qb-press mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-[14px] font-bold text-black disabled:opacity-40"><ArrowLeftRight className="h-4 w-4" />Move to naira</button>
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
      )) : <Group><Row icon={<Landmark className="h-5 w-5" />} title="Your receiving details are being prepared" sub="Check back in a few minutes." /></Group>}
      <Sheet open={panel === "convert"} onClose={() => setPanel(null)} title="Move to naira">{panel === "convert" ? <Convert balance={data.balance ?? "0"} onDone={() => { setPanel(null); reload(); }} /> : null}</Sheet>
    </div>
  );
}

function Apply() {
  const act = useAct();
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
