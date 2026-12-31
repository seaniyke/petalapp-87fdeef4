import { WindowPager, useWindow } from "@/components/Pager";
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent } from "react";
import { CreditCard, Eye, Plus, ShieldAlert, SlidersHorizontal, Snowflake, Wallet } from "lucide-react";
import type { Explained } from "@/server/rails/insights";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Confirm } from "./Pay";
import { Btn, CopyButton, Empty, Field, Group, ItemDetail, Notice, PinDots, Row, Sheet, Skeleton, Success, cx, day, dollars, lost, moment, money, naira, newKey, quiet, useAct, useBank, useLoad, type Tell } from "./kit";

type Card = { id: string; currency: string; brand: string | null; last4: string | null; name: string | null; expiry: string | null; status: string; empty: boolean; balance: string | null; linked?: boolean; /** Paused because money is set aside in savings; it comes back by itself. */ saving?: boolean };
type Home = { cards: Card[]; naira_card_fee: string | null; needs_profile: boolean; has_bank: boolean; can_pay: boolean };
type Item = { id?: string | null; what: string; direction: string; amount: string; currency: string; at: string | null; refused?: string | null; reported?: string | null; can_report?: boolean };
type Panel = { kind: "naira" } | { kind: "dollar" } | { kind: "topup"; card: Card } | { kind: "details"; card: Card } | { kind: "freeze"; card: Card; frozen: boolean } | { kind: "limits"; card: Card } | { kind: "report"; card: Card; item: Item } | { kind: "item"; card: Card; item: Item } | { kind: "close"; card: Card } | null;
const cash = (c: Card, v: string | null) => (v === null ? "—" : c.currency === "usd" ? dollars(v) : naira(v));

function Face({ card, holder, active }: { card: Card; holder: string; active: boolean }) {
  const frozen = card.status !== "active";
  return (
    <div onPointerMove={(e) => {
      if (!active || e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = e.currentTarget, box = el.getBoundingClientRect();
      el.style.setProperty("--qb-tilt-x", `${(0.5 - (e.clientY - box.top) / box.height) * 8}deg`);
      el.style.setProperty("--qb-tilt-y", `${((e.clientX - box.left) / box.width - 0.5) * 10}deg`);
    }} onPointerLeave={(e) => { e.currentTarget.style.setProperty("--qb-tilt-x", "0deg"); e.currentTarget.style.setProperty("--qb-tilt-y", "0deg"); }} className={cx("qb-card-physical relative flex aspect-[1.586] w-full flex-col justify-between overflow-hidden rounded-[24px] p-5 shadow-(--qb-shadow) transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)]", card.currency === "usd" ? "qb-card-ink" : "qb-card-face", active ? "opacity-100" : "opacity-60")} style={{ "--qb-card-scale": active ? 1 : 0.94 } as CSSProperties}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] opacity-70">{card.currency === "usd" ? "Dollar card" : "Naira card"}</p>
          <p className="mt-1 text-[26px] font-bold tabular-nums tracking-tight">{cash(card, card.balance)}</p>
        </div>
        <span className="text-[13px] font-bold uppercase tracking-[0.1em] opacity-90">{card.brand ?? ""}</span>
      </div>
      <div className="flex items-end justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[17px] tracking-[0.18em]">•••• {card.last4 ?? "••••"}</p>
          <p className="mt-1 truncate text-[12px] font-medium uppercase tracking-[0.08em] opacity-75">{card.name ?? holder}</p>
        </div>
        <p className="shrink-0 text-[12px] font-medium tabular-nums opacity-75">{card.expiry ?? ""}</p>
      </div>
      {frozen ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/35 backdrop-blur-[3px]">
          <span className="inline-flex items-center gap-2 rounded-xl bg-white/90 px-4 py-2 text-[13px] font-bold text-black"><Snowflake className="h-4 w-4" />{card.status === "pending" ? "Being made" : card.empty ? "Empty. Add money to use it" : card.saving ? "Paused while you save" : "Frozen"}</span>
        </div>
      ) : null}
    </div>
  );
}

export function CardsTab({ holder }: { holder: string }) {
  const { data, reload } = useLoad<Home>("cards.home");
  const act = useAct(), { canPay, ask, askClosed, report } = useBank();
  const [at, setAt] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Explained | null>(null);
  /** Bumped after a report, so the activity list is read again and shows it. */
  const [seen, setSeen] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  /** The assistant's request this tab is showing a form for, and the last one it looked at. */
  const guided = useRef<number | null>(null), looked = useRef(0);
  const [fill, setFill] = useState<string | undefined>(undefined);
  const close = (changed = false) => { setPanel(null); if (changed) reload(); if (guided.current !== null) { askClosed(guided.current); guided.current = null; } };
  // A form the assistant asked for opens here once the cards have loaded; when it can't, the assistant is told so.
  useEffect(() => {
    if (!ask || !ask.form.startsWith("cards:") || data === null || looked.current === ask.seq) return;
    looked.current = ask.seq;
    if (data === false) { report("rejected", { reason: "unavailable" }); askClosed(ask.seq); return; }
    const want = ask.fill["currency"], form = ask.form.slice(6);
    const mine = data.cards.find((c) => (want === "usd" ? c.currency === "usd" : want === "ngn" ? c.currency !== "usd" : true)) ?? null;
    let next: Panel = null;
    if (form === "naira" && data.has_bank && canPay && !data.cards.some((c) => c.currency !== "usd")) next = { kind: "naira" };
    else if (form === "topup" && mine && !mine.linked && canPay && (mine.status === "active" || mine.empty)) next = { kind: "topup", card: mine };
    else if (form === "details" && mine && canPay && mine.status === "active") next = { kind: "details", card: mine };
    else if (form === "freeze" && mine && mine.status !== "pending" && (mine.status === "active") === (ask.fill["frozen"] === "1")) next = { kind: "freeze", card: mine, frozen: ask.fill["frozen"] === "1" };
    if (!next) { report("rejected", { reason: "unavailable" }); askClosed(ask.seq); return; }
    guided.current = ask.seq; setFill(ask.fill["amount"]); setPanel(next);
  }, [ask, data, canPay, report, askClosed]);
  // Leaving the tab ends the request. Checked a moment later, so a tab that is only being redrawn is not counted as left.
  const here = useRef(false);
  /** A request for this tab that has not opened its form yet, such as one that arrived while the tab was loading. */
  const waiting = useRef<number | null>(null);
  waiting.current = ask && ask.form.startsWith("cards:") ? ask.seq : null;
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; const seq = guided.current ?? waiting.current; if (seq !== null) window.setTimeout(() => { if (!here.current) askClosed(seq); }, 0); };
  }, [askClosed]);
  const tell: Tell = guided.current !== null ? report : quiet;

  if (data === null) return <div className="flex flex-col gap-4"><Skeleton className="aspect-[1.586] w-full rounded-[24px]" /><Skeleton className="h-16" /><Skeleton className="h-40" /></div>;
  if (data === false) return <Empty icon={<CreditCard className="h-6 w-6" />} title="Your cards can't be shown right now" body="Please try again in a moment."><Btn tone="soft" onClick={reload}>Try again</Btn></Empty>;
  const card = data.cards[Math.min(at, data.cards.length - 1)] ?? null;

  async function freeze(c: Card, frozen: boolean) {
    if (busy) return;
    setBusy(true); setProblem(null);
    try { const r = await act("cards.freeze", { card_id: c.id, frozen }); if (r?.ok) reload(); else setProblem(r?.explained ?? lost); } catch { setProblem(lost); }
    setBusy(false);
  }
  const sheets = (
    <>
      <Sheet open={panel?.kind === "naira"} onClose={() => close()} title="Naira card">{panel?.kind === "naira" ? <NairaCard home={data} onDone={() => close(true)} tell={tell} /> : null}</Sheet>
      <Sheet open={panel?.kind === "dollar"} onClose={() => close()} title="Dollar card">{panel?.kind === "dollar" ? <Dollar onDone={() => close(true)} tell={tell} {...(fill ? { fill } : {})} /> : null}</Sheet>
      <Sheet open={panel?.kind === "topup"} onClose={() => close()} title="Add money">{panel?.kind === "topup" ? <Topup card={panel.card} onDone={() => close(true)} tell={tell} {...(fill ? { fill } : {})} /> : null}</Sheet>
      <Sheet open={panel?.kind === "details"} onClose={() => close()} title="Card details">{panel?.kind === "details" ? <Details card={panel.card} tell={tell} /> : null}</Sheet>
      <Sheet open={panel?.kind === "freeze"} onClose={() => close()} title={panel?.kind === "freeze" && !panel.frozen ? "Unfreeze card" : "Freeze card"}>{panel?.kind === "freeze" ? <Freeze card={panel.card} frozen={panel.frozen} onDone={() => close(true)} tell={tell} /> : null}</Sheet>
      <Sheet open={panel?.kind === "limits"} onClose={() => close()} title="Limits">{panel?.kind === "limits" ? <Limits card={panel.card} onDone={() => close()} /> : null}</Sheet>
      <Sheet open={panel?.kind === "report"} onClose={() => close()} title="Report a payment">{panel?.kind === "report" ? <Report card={panel.card} item={panel.item} onDone={() => { setSeen((n) => n + 1); close(); }} /> : null}</Sheet>
      <Sheet open={panel?.kind === "item"} onClose={() => close()} title="Card payment">{panel?.kind === "item" ? <ItemView card={panel.card} item={panel.item} onReport={() => setPanel({ kind: "report", card: panel.card, item: panel.item })} /> : null}</Sheet>
      <Sheet open={panel?.kind === "close"} onClose={() => close()} title="Lost or stolen card">{panel?.kind === "close" ? <CloseCard card={panel.card} onDone={() => { setAt(0); close(true); }} /> : null}</Sheet>
    </>
  );
  const offers = (
    <Group title={data.cards.length ? "Get another card" : undefined}>
      {!data.cards.some((c) => c.currency !== "usd") ? <Row icon={<CreditCard className="h-5 w-5" />} title="Naira card" sub={data.naira_card_fee && Number(data.naira_card_fee) > 0 ? `For paying in Nigeria · ${naira(data.naira_card_fee, 0)} once` : "For paying in Nigeria"} chevron onClick={() => setPanel({ kind: "naira" })} /> : null}
      <Row icon={<Plus className="h-5 w-5" />} title="Dollar card" sub="Coming soon" />
    </Group>
  );

  if (!card) {
    return (
      <div className="flex flex-col gap-5">
        <Empty icon={<CreditCard className="h-6 w-6" />} title="Get your first card" body={data.has_bank ? "A virtual card is ready in seconds and works straight away." : "Your bank account needs to be open before you can get a card."} />
        {data.has_bank && canPay ? offers : null}
        {sheets}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <div ref={rail} onScroll={(e) => { const el = e.currentTarget, w = el.firstElementChild instanceof HTMLElement ? el.firstElementChild.offsetWidth + 12 : 1; setAt(Math.round(el.scrollLeft / w)); }} aria-label="Your virtual cards" className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-[calc(6%_+_16px)] pb-1 [scrollbar-width:none]">
        {data.cards.map((c, i) => <div key={c.id} className="w-full shrink-0 snap-center"><Face card={c} holder={holder} active={i === at} /></div>)}
      </div>
      {data.cards.length > 1 ? <div className="flex justify-center gap-1.5" aria-hidden="true">{data.cards.map((c, i) => <span key={c.id} className={cx("h-1.5 rounded-full transition-all duration-300", i === at ? "w-5 bg-foreground" : "w-1.5 bg-foreground/20")} />)}</div> : null}
      {card.status !== "pending" ? (
        <div className="qb-bills" style={{ "--n": card.linked ? 2 : 3 } as CSSProperties}>
          {([
            ...(card.linked ? [] : [{ label: "Add money", icon: <Wallet className="h-5 w-5" />, on: () => setPanel({ kind: "topup", card }), off: !canPay || (card.status !== "active" && !card.empty) }]),
            { label: "Details", icon: <Eye className="h-5 w-5" />, on: () => setPanel({ kind: "details", card }), off: !canPay || card.status !== "active" },
            { label: card.status === "active" ? "Freeze" : "Unfreeze", icon: <Snowflake className="h-5 w-5" />, on: () => { void freeze(card, card.status === "active"); }, off: busy || (card.status !== "active" && (!canPay || card.empty || Boolean(card.saving))) },
          ]).map((a) => (
            <button key={a.label} type="button" disabled={a.off} onClick={a.on} className="disabled:opacity-40"><span className="qb-ico">{a.icon}</span>{a.label}</button>
          ))}
        </div>
      ) : <p className="rounded-2xl bg-card p-4 text-[14px] text-muted-foreground shadow-(--qb-shadow)">Your card is being made. This usually takes under a minute.</p>}
      {problem ? <Notice e={problem} /> : null}
      {card.currency !== "usd" && card.status !== "pending" && canPay ? (
        <Group>
          <Row icon={<SlidersHorizontal className="h-5 w-5" />} title="Limits" sub="Where it works and its limits" chevron onClick={() => setPanel({ kind: "limits", card })} />
          <Row icon={<ShieldAlert className="h-5 w-5" />} title="Lost or stolen" sub="Close this card for good" chevron onClick={() => setPanel({ kind: "close", card })} />
        </Group>
      ) : null}
      <Activity key={`${card.id}-${seen}`} card={card} onOpen={(item) => setPanel({ kind: "item", card, item })} />
      {canPay && data.has_bank ? offers : null}
      {sheets}
    </div>
  );
}

const sum = (t: Item) => (t.currency === "usd" ? dollars(t.amount) : naira(t.amount));
/** One card payment opened up: what it was, when, how it ended, and reporting it while that is still possible. */
function ItemView({ card, item, onReport }: { card: Card; item: Item; onReport: () => void }) {
  const credit = item.direction === "credit", when = moment(item.at);
  const status = item.refused ? "Not approved" : item.reported === "being_submitted" ? "Report not confirmed yet" : item.reported ? "Reported" : credit ? "Added" : "Completed";
  return (
    <ItemDetail icon={credit ? <Wallet className="h-5 w-5" /> : <CreditCard className="h-5 w-5" />} tone={credit && !item.refused ? "good" : "plain"} amount={`${credit ? "+" : "−"}${sum(item)}`} struck={Boolean(item.refused)}
      status={status} state={item.refused ? "quiet" : item.reported ? "warn" : "good"} reference={item.id}
      facts={[[credit ? "From" : "Paid to", item.what], ...(when ? [["Date and time", when] as [string, string]] : []), ["Card", `${card.currency === "usd" ? "Dollar" : "Naira"} card${card.last4 ? ` ending ${card.last4}` : ""}`], ...(item.refused ? [["Why", item.refused] as [string, string], ["Money taken", "None"] as [string, string]] : [])]}>
      {item.can_report ? <Btn tone="soft" onClick={onReport}>{item.reported === "being_submitted" ? "Check my report" : "Report this payment"}</Btn> : null}
    </ItemDetail>
  );
}

function Activity({ card, onOpen }: { card: Card; onOpen: (item: Item) => void }) {
  const { data } = useLoad<{ items: Item[] | null }>("cards.activity", { card_id: card.id });
  const list = useWindow(data && data.items ? data.items : []);
  return (
    <Group title="Card activity">
      {data === null ? <div className="p-4"><Skeleton className="h-10" /></div>
        : data === false || data.items === null ? <p className="p-4 text-[14px] text-muted-foreground">Activity can't be shown right now.</p>
        : data.items.length === 0 ? <p className="p-4 text-[14px] text-muted-foreground">Nothing yet. Payments with this card appear here.</p>
        : list.slice.map((t, i) => t.refused
          ? <Row key={`${list.page}-${i}`} title={t.what} sub={`${day(t.at)} · Not approved`} right={<span className="text-muted-foreground line-through">{sum(t)}</span>} chevron onClick={() => onOpen(t)} />
          : <Row key={`${list.page}-${i}`} title={t.what} sub={t.reported === "being_submitted" ? `${day(t.at)} · Report not confirmed yet` : t.reported ? `${day(t.at)} · Reported` : day(t.at)} right={`${t.direction === "credit" ? "+" : "−"}${sum(t)}`} chevron onClick={() => onOpen(t)} />)}
      {data && data.items ? <WindowPager of={list} label="Card activity pages" className="px-4 py-2.5" /> : null}
    </Group>
  );
}

type Channels = { atm: boolean; pos: boolean; web: boolean; mobile: boolean };
type Controls = { ok: true; channels: Channels; daily: string; monthly: string } | { ok: false; explained: Explained };
const PLACES: [keyof Channels, string, string][] = [["web", "Online", "Websites and apps"], ["pos", "In shops", "Card machines and POS"], ["atm", "Cash machines", "ATM withdrawals"], ["mobile", "Phone payments", "Paying from a phone or mobile app"]];
/** Where the card works and its own daily and monthly limits. Saved only after the account PIN. */
function Limits({ card, onDone }: { card: Card; onDone: () => void }) {
  const { data, reload } = useLoad<Controls>("cards.controls", { card_id: card.id });
  const act = useAct();
  const [edit, setEdit] = useState<{ channels: Channels; daily: string; monthly: string } | null>(null);
  const [step, setStep] = useState<"form" | "confirm" | "done">("form");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  useEffect(() => { if (data && data.ok && !edit) setEdit({ channels: data.channels, daily: data.daily, monthly: data.monthly }); }, [data, edit]);
  if (data === null) return <div className="flex flex-col gap-3"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>;
  if (data === false || !data.ok || !edit) return <div className="flex flex-col gap-4"><p className="text-[15px] leading-snug text-muted-foreground">{data && !data.ok ? data.explained.body : "Your card's limits can't be shown right now."}</p><Btn tone="soft" onClick={() => { setEdit(null); reload(); }}>Try again</Btn></div>;
  const whole = (v: string) => v.replace(/\D/g, "").replace(/^0+/, "").slice(0, 8);
  const over = Number(edit.daily) > 0 && Number(edit.monthly) > 0 && Number(edit.daily) > Number(edit.monthly);
  async function go(pin: string) {
    if (!edit) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("cards.controls_set", { card_id: card.id, pin, channels: edit.channels, daily: edit.daily, monthly: edit.monthly }); if (r?.ok) setStep("done"); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (step === "done") return <Success title="Limits saved" body="They apply from the next payment." onDone={onDone} />;
  if (step === "confirm") {
    return <Confirm busy={busy} refusal={refusal} cta="Save limits" onPay={(pin) => { void go(pin); }} onBack={() => setStep("form")}
      rows={[...PLACES.map(([k, label]): [string, string] => [label, edit.channels[k] ? "On" : "Off"]), ["Daily limit", edit.daily ? naira(edit.daily, 0) : "Standard"], ["Monthly limit", edit.monthly ? naira(edit.monthly, 0) : "Standard"]]} />;
  }
  return (
    <form className="flex flex-col gap-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!over) setStep("confirm"); }}>
      <div className="flex flex-col divide-y divide-border rounded-2xl bg-muted/60">
        {PLACES.map(([k, label, sub]) => (
          <label key={k} className="flex cursor-pointer items-center justify-between gap-4 p-4">
            <span className="min-w-0"><span className="block text-[16px] font-semibold text-foreground">{label}</span><span className="block text-[13px] text-muted-foreground">{sub}</span></span>
            <input type="checkbox" role="switch" aria-label={label} className="qw-switch" checked={edit.channels[k]} onChange={(e) => setEdit({ ...edit, channels: { ...edit.channels, [k]: e.target.checked } })} />
          </label>
        ))}
      </div>
      <Field label="Daily limit (₦)" inputMode="numeric" placeholder="Standard" value={edit.daily} onChange={(e) => setEdit({ ...edit, daily: whole(e.target.value) })} hint={over ? "The daily limit can't be more than the monthly limit." : "Leave empty to keep the standard limit."} />
      <Field label="Monthly limit (₦)" inputMode="numeric" placeholder="Standard" value={edit.monthly} onChange={(e) => setEdit({ ...edit, monthly: whole(e.target.value) })} />
      <Btn type="submit" disabled={over}>Continue</Btn>
    </form>
  );
}

const REASONS: [string, string][] = [["duplicate", "I was charged twice"], ["fraudulent", "I didn't make this payment"], ["not_received", "I didn't get what I paid for"], ["product_not_as_described", "The item wasn't as described"], ["service_not_as_described", "The service wasn't as described"], ["canceled", "I cancelled but was still charged"], ["other", "Something else"]];
/** Reporting one payment. Nothing is promised: the card maker looks into it and answers. */
function Report({ card, item, onDone }: { card: Card; item: Item; onDone: () => void }) {
  const act = useAct();
  const [reason, setReason] = useState("duplicate");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [waiting, setWaiting] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy || text.trim().length < 10 || !item.id) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("cards.report", { card_id: card.id, transaction_id: item.id, reason, explanation: text.trim() }); if (r?.ok) { setWaiting(r.pending === true); setDone(true); } else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (done) return waiting
    ? <Success title="Not confirmed yet" body="We couldn't confirm your report was received. Open this payment again in a few minutes and send it once more. It will not be reported twice." onDone={onDone} />
    : <Success title="Report sent" body="It usually takes one to two days to be looked into. You'll see it marked on this payment." onDone={onDone} />;
  return (
    <form onSubmit={(e) => { void go(e); }} className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">{item.what} · {naira(item.amount)} · {day(item.at)}</p>
      <RadioGroup aria-label="What went wrong" value={reason} onValueChange={setReason} className="gap-2">
        {REASONS.map(([value, label]) => (
          <label key={value} className={cx("qb-press flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3.5 transition-colors", reason === value ? "border-primary bg-primary/5" : "border-border bg-card")}>
            <span className="text-[15px] font-semibold">{label}</span>
            <RadioGroupItem value={value} aria-label={label} />
          </label>
        ))}
      </RadioGroup>
      <textarea aria-label="What happened" required value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} rows={3} placeholder="Tell us what happened" className="w-full resize-none rounded-2xl bg-muted px-4 py-3 text-[16px] leading-snug text-foreground outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/40" />
      <Btn type="submit" busy={busy} disabled={text.trim().length < 10}>Send report</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}

/** Closing a card for good. The account PIN approves it, and a card that still holds money is frozen instead. */
function CloseCard({ card, onDone }: { card: Card; onDone: () => void }) {
  const act = useAct();
  const [reason, setReason] = useState<"lost" | "stolen" | null>(null);
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  async function go(pin: string) {
    if (!reason) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("cards.close", { card_id: card.id, pin, reason }); if (r?.ok) setDone(true); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (done) return <Success title="Card closed" body="It can't be used again. You can get a new card whenever you like." onDone={onDone} />;
  if (reason) return <Confirm busy={busy} refusal={refusal} cta="Close this card" onPay={(pin) => { void go(pin); }} onBack={() => { setReason(null); setRefusal(null); }} rows={[["Card", `•••• ${card.last4 ?? ""}`], ["Reason", reason === "lost" ? "Lost" : "Stolen"], ["After this", "Closed for good", true]]} />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">Closing can't be undone. If you might find the card again, freeze it instead.</p>
      <Btn tone="danger" onClick={() => setReason("lost")}>I lost this card</Btn>
      <Btn tone="danger" onClick={() => setReason("stolen")}>This card was stolen</Btn>
    </div>
  );
}

/** Freezing or unfreezing a card the assistant was asked about: the customer still makes the tap. */
function Freeze({ card, frozen, onDone, tell }: { card: Card; frozen: boolean; onDone: () => void; tell: Tell }) {
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  async function go() {
    if (busy) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await act("cards.freeze", { card_id: card.id, frozen });
      if (r?.ok) { tell("completed", { outcome: "successful" }, { card_currency: card.currency === "usd" ? "USD" : "NGN" }); onDone(); return; }
      setRefusal(r?.explained ?? lost); tell("failed", { reason: "refused", nothingMoved: true });
    } catch { setRefusal(lost); tell("failed", { nothingMoved: true }); }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-5">
      <p className="text-[15px] leading-snug text-muted-foreground">{frozen ? `Your card ending ${card.last4 ?? "••••"} stops working until you unfreeze it. Nothing on it is lost.` : `Your card ending ${card.last4 ?? "••••"} starts working again straight away.`}</p>
      <Btn busy={busy} onClick={() => { void go(); }}>{frozen ? "Freeze this card" : "Unfreeze this card"}</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </div>
  );
}

function NairaCard({ home, onDone, tell = quiet }: { home: Home; onDone: () => void; tell?: Tell }) {
  const act = useAct();
  // One brand is offered for now, so there is nothing to choose.
  const brand = "Verve";
  const [dob, setDob] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [step, setStep] = useState<"form" | "confirm" | "done">(home.needs_profile ? "form" : "confirm");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [key] = useState(newKey);
  async function go(pin: string) {
    setBusy(true); setRefusal(null);
    try {
      const r = await act("cards.naira", { brand, ...(home.needs_profile ? { dob, address: { line1, city, state } } : {}), pin, key });
      if (r?.ok) { setStep("done"); tell("completed", { outcome: "successful" }, { card_currency: "NGN", ...(Number(home.naira_card_fee) > 0 ? { fee: Number(home.naira_card_fee) } : {}) }); }
      else { setRefusal(r?.explained ?? lost); tell("failed", { reason: "refused", nothingMoved: r?.explained?.nothingMoved === true }); }
    } catch { setRefusal(lost); tell("failed", { nothingMoved: false }); }
    setBusy(false);
  }
  if (step === "done") return <Success title="Your card is ready" body="It's in your cards now." onDone={onDone} />;
  if (step === "form") {
    return (
      <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setStep("confirm"); }}>
        <p className="text-[15px] leading-snug text-muted-foreground">The card maker needs these once. They go on your card's billing details.</p>
        <Field label="Date of birth" type="date" required value={dob} onChange={(e) => setDob(e.target.value)} />
        <Field label="Home address" required maxLength={120} autoComplete="street-address" value={line1} onChange={(e) => setLine1(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="City" required maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} />
          <Field label="State" required maxLength={60} value={state} onChange={(e) => setState(e.target.value)} />
        </div>
        <Btn type="submit" disabled={!dob || line1.trim().length < 2 || city.trim().length < 2 || state.trim().length < 2}>Continue</Btn>
      </form>
    );
  }
  const fee = home.naira_card_fee && Number(home.naira_card_fee) > 0 ? home.naira_card_fee : null;
  return <Confirm busy={busy} refusal={refusal} cta={fee ? `Get my card for ${naira(fee, 0)}` : "Get my card"} onPay={(pin) => { void go(pin); }} {...(home.needs_profile ? { onBack: () => setStep("form") } : {})}
    rows={[["Card", `${brand} virtual naira card`], ["One-time price", fee ? naira(fee) : "Free", true]]} />;
}

type Quote = { rate: string; usd_fee: string; ngn_total: string };
/** Asks what a dollar amount costs in naira, a moment after the customer stops typing. */
function useDollarQuote(amount: string, newCard: boolean) {
  const act = useAct();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [problem, setProblem] = useState<Explained | null>(null);
  useEffect(() => {
    setQuote(null); setProblem(null);
    if (!(Number(amount) > 0)) return;
    let live = true;
    const t = window.setTimeout(() => { act("cards.dollar_quote", { amount, new_card: newCard }).then((r) => { if (!live) return; if (r?.ok) setQuote(r); else setProblem(r?.explained ?? lost); }, () => undefined); }, 450);
    return () => { live = false; window.clearTimeout(t); };
  }, [act, amount, newCard]);
  return { quote, problem };
}

function Dollar({ onDone, tell = quiet, fill }: { onDone: () => void; tell?: Tell; fill?: string }) {
  const act = useAct();
  const [amount, setAmount] = useState(fill ?? "10");
  const { quote, problem } = useDollarQuote(amount, true);
  const [step, setStep] = useState<"form" | "confirm" | "done">("form");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [pending, setPending] = useState(false);
  const [key] = useState(newKey);
  async function go(pin: string) {
    setBusy(true); setRefusal(null);
    try { const r = await act("cards.dollar", { amount, pin, key }); if (r?.ok) { setPending(Boolean(r.pending)); setStep("done"); tell("completed", { outcome: r.pending ? "pending" : "successful" }, { card_currency: "USD", amount: Number(amount), currency: "USD", ...(quote ? { pay: Number(quote.ngn_total), rate: Number(quote.rate) } : {}) }); } else { setRefusal(r?.explained ?? lost); tell("failed", { reason: "refused", nothingMoved: r?.explained?.nothingMoved === true }); } } catch { setRefusal(lost); tell("failed", { nothingMoved: false }); }
    setBusy(false);
  }
  if (step === "done") return <Success title={pending ? "Your card is being made" : "Your card is ready"} body={pending ? "It appears here in under a minute, already loaded." : `It's loaded with ${dollars(amount)}.`} onDone={onDone} />;
  if (step === "confirm" && quote) {
    return <Confirm busy={busy} refusal={refusal} cta={`Pay ${naira(quote.ngn_total)}`} onPay={(pin) => { void go(pin); }} onBack={() => setStep("form")}
      rows={[["Loaded on the card", dollars(amount)], ["Card and loading fees", dollars(quote.usd_fee)], ["Rate", `${naira(quote.rate)} per $1`], ["You pay", naira(quote.ngn_total), true]]} />;
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (quote) setStep("confirm"); }}>
      <p className="text-[15px] leading-snug text-muted-foreground">A dollar card is loaded when it's made. It's paid for from your naira balance at today's rate.</p>
      <Field label="First load ($)" required inputMode="decimal" value={amount} onChange={(e) => setAmount(money(e.target.value, 8))} className="text-[22px] font-bold tabular-nums" hint={quote ? `You'll pay ${naira(quote.ngn_total)} in total.` : Number(amount) > 0 && !problem ? "Working out the price…" : undefined} />
      <Btn type="submit" disabled={!quote}>Continue</Btn>
      {problem ? <Notice e={problem} /> : null}
    </form>
  );
}

function Topup({ card, onDone, tell = quiet, fill }: { card: Card; onDone: () => void; tell?: Tell; fill?: string }) {
  const act = useAct(), { refresh } = useBank(), usd = card.currency === "usd";
  const [amount, setAmount] = useState(fill ?? "");
  const { quote, problem } = useDollarQuote(usd ? amount : "", false);
  const [step, setStep] = useState<"form" | "confirm" | "done">("form");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [key, setKey] = useState(newKey);
  const [waiting, setWaiting] = useState(false);
  async function go(pin: string) {
    setBusy(true); setRefusal(null);
    try {
      const r = await act("cards.topup", { card_id: card.id, amount, pin, key });
      if (r?.ok) { void refresh(); setWaiting(r.status !== "successful"); setStep("done"); tell("completed", { outcome: r.status === "successful" ? "successful" : "pending" }, { card_currency: usd ? "USD" : "NGN", amount: Number(amount), currency: usd ? "USD" : "NGN", ...(usd && quote ? { pay: Number(quote.ngn_total), rate: Number(quote.rate) } : {}) }); }
      else { if (r?.explained?.nothingMoved) setKey(newKey()); setRefusal(r?.explained ?? lost); tell("failed", { reason: "refused", nothingMoved: r?.explained?.nothingMoved === true }); }
    } catch { setRefusal(lost); tell("failed", { nothingMoved: false }); }
    setBusy(false);
  }
  if (step === "done") return <Success title={waiting ? "On its way" : "Money added"} body={`${usd ? dollars(amount) : naira(amount)} ${waiting ? "will reach your card shortly." : "is on your card."}`} onDone={onDone} />;
  if (step === "confirm") {
    return <Confirm busy={busy} refusal={refusal} cta={usd && quote ? `Pay ${naira(quote.ngn_total)}` : `Add ${naira(amount)}`} onPay={(pin) => { void go(pin); }} onBack={() => setStep("form")}
      rows={usd && quote ? [["Added to the card", dollars(amount)], ["Fee", dollars(quote.usd_fee)], ["Rate", `${naira(quote.rate)} per $1`], ["You pay", naira(quote.ngn_total), true]] : [["Card", `•••• ${card.last4 ?? ""}`], ["Added to the card", naira(amount), true]]} />;
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (usd ? quote : Number(amount) > 0) setStep("confirm"); }}>
      <Field label={usd ? "Amount ($)" : "Amount (₦)"} required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(money(e.target.value, 9))} className="text-[22px] font-bold tabular-nums" hint={usd ? (quote ? `You'll pay ${naira(quote.ngn_total)} from your naira balance.` : Number(amount) > 0 && !problem ? "Working out the price…" : undefined) : "Taken from your naira balance. A small fee may apply and is shown in your activity."} />
      <Btn type="submit" disabled={usd ? !quote : !(Number(amount) > 0)}>Continue</Btn>
      {problem ? <Notice e={problem} /> : null}
    </form>
  );
}

type Secret = { kind: "shown"; number: string; cvv: string; expiry: string | null; name: string | null; address: Record<string, string | null> | null } | { kind: "vault"; token: string; vault_id: string; card_ref: string; pin_changed: boolean | null };
function Details({ card, tell = quiet }: { card: Card; tell?: Tell }) {
  const act = useAct(), { hasPin, onPin } = useBank();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [secret, setSecret] = useState<Secret | null>(null);
  const [changing, setChanging] = useState(false);
  async function show(e: FormEvent) {
    e.preventDefault();
    if (busy || pin.length !== 4) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("cards.secret", { card_id: card.id, pin }); if (r?.ok) { setSecret(r); tell("completed", { outcome: "successful" }, { card_currency: card.currency === "usd" ? "USD" : "NGN" }); } else { setPin(""); setRefusal(r?.explained ?? lost); } } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (!secret) {
    return (
      <form onSubmit={(e) => { void show(e); }} className="flex flex-col gap-5">
        <p className="text-[15px] leading-snug text-muted-foreground">Your full card number and security code are shown only after your PIN, and only on this screen.</p>
        {hasPin ? <><PinDots value={pin} onChange={setPin} autoFocus wrong={Boolean(refusal && /PIN/.test(refusal.title))} /><Btn type="submit" busy={busy} disabled={pin.length !== 4}>Show my card</Btn></> : <Btn onClick={onPin}>Set my PIN first</Btn>}
        {refusal ? <Notice e={refusal} /> : null}
      </form>
    );
  }
  if (secret.kind === "vault") {
    // The account PIN typed to open this sheet also approves the change, so it is not asked for twice.
    // The details stay drawn underneath, so coming back never asks the card maker for them a second time.
    return (
      <>
        {changing ? <CardPin card={card} approval={pin} onBack={() => setChanging(false)} onChanged={() => { setSecret({ ...secret, pin_changed: true }); setChanging(false); }} /> : null}
        <div className="qb-card-reveal" hidden={changing}><Vault secret={secret} expiry={card.expiry} onChange={() => setChanging(true)} /></div>
      </>
    );
  }
  const a = secret.address;
  return (
    <>
    {changing ? <CardPin card={card} approval={pin} onBack={() => setChanging(false)} onChanged={() => setChanging(false)} /> : null}
    <div className="qb-card-reveal flex flex-col gap-3" hidden={changing}>
      <Line label="Card number" value={secret.number.replace(/(\d{4})(?=\d)/g, "$1 ")} copy={secret.number} />
      <div className="grid grid-cols-2 gap-3"><Line label="Expires" value={secret.expiry ?? card.expiry ?? "—"} /><Line label="Security code" value={secret.cvv} copy={secret.cvv} /></div>
      {secret.name ? <Line label="Name on card" value={secret.name} copy={secret.name} /> : null}
      {a?.["street"] ? <Line label="Billing address" value={[a["street"], a["city"], a["state"], a["postal_code"], a["country"]].filter(Boolean).join(", ")} /> : null}
      {card.currency !== "usd" ? <Btn onClick={() => setChanging(true)}>Change card PIN</Btn> : null}
    </div>
    </>
  );
}
function Line({ label, value, copy }: { label: string; value: string; copy?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-muted px-4 py-3">
      <div className="min-w-0"><p className="text-[12px] font-medium text-muted-foreground">{label}</p><p className="mt-0.5 break-words font-mono text-[16px] font-semibold tracking-wide text-foreground">{value}</p></div>
      {copy ? <CopyButton text={copy} /> : null}
    </div>
  );
}
/**
 * A naira card's number and code come straight from the card maker into its own frames; they never pass through this app.
 * The maker's frame draws nothing at all unless `serializers` is a list, takes its look only as plain CSS pairs, and never
 * reports a failure, so each field is given all three here and a frame that stays empty is treated as not loaded.
 */
const VAULT_SCRIPT = "https://js.securepro.xyz/sudo-show/1.1/ACiWvWF9tYAez4M498DHs.min.js";
const VAULT_WAIT_MS = 15000;
type VaultField = { on: (event: string, fn: () => void) => void; request: (o: Record<string, unknown>) => { render: (into: HTMLElement, look: Record<string, string>) => void }; SERIALIZERS: { replace: (from: string, to: string) => unknown } };
function Vault({ secret, expiry, onChange }: { secret: Extract<Secret, { kind: "vault" }>; expiry: string | null; onChange: () => void }) {
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState({ pan: false, cvv: false, pin: false });
  const [noPin, setNoPin] = useState(false);
  const pan = useRef<HTMLDivElement>(null), cvv = useRef<HTMLDivElement>(null), cardPin = useRef<HTMLDivElement>(null);
  // The maker can only show the PIN the card started with, so it is asked for only while that is still the card's PIN.
  const starting = secret.pin_changed !== true;
  // Decided once per opening: a PIN changed while this is open only swaps the words, it never redraws the number.
  const asked = useRef(starting);
  useEffect(() => {
    let gone = false;
    setFailed(false); setNoPin(false); setShown({ pan: false, cvv: false, pin: false });
    const done = { pan: false, cvv: false, pin: false };
    // The number and code are the point of the screen; a PIN that never arrives only empties its own box.
    const late = window.setTimeout(() => { if (gone) return; if (!(done.pan && done.cvv)) setFailed(true); else if (asked.current && !done.pin) setNoPin(true); }, VAULT_WAIT_MS);
    const draw = () => {
      const SP = (window as unknown as { SecureProxy?: { create: (id: string) => VaultField } }).SecureProxy;
      if (gone) return;
      if (!SP || !pan.current || !cvv.current) { setFailed(true); return; }
      try {
        const headers = { Authorization: `Bearer ${secret.token}` };
        // The frame is another site's page, so it cannot read this screen's colours: they are handed over as they are now.
        const ink = getComputedStyle(pan.current).color;
        const look = { color: ink, "font-family": "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", "font-size": "16px", "font-weight": "600", "line-height": "24px", "letter-spacing": "0.02em", "white-space": "nowrap" };
        const field = (into: HTMLElement, key: "pan" | "cvv" | "pin", name: string, leaf: string, format: (f: VaultField) => unknown[]) => {
          into.replaceChildren();
          const f = SP.create(secret.vault_id);
          f.on("requestSuccess", () => { done[key] = true; if (!gone) setShown((v) => ({ ...v, [key]: true })); });
          f.request({ name, method: "GET", path: `/cards/${secret.card_ref}/secure-data/${leaf}`, headers, htmlWrapper: "text", jsonPathSelector: `data.${leaf}`, serializers: format(f) }).render(into, look);
        };
        field(pan.current, "pan", "pan-text", "number", (f) => [f.SERIALIZERS.replace("(\\d{4})(\\d{4})(\\d{4})(\\d{4})", "$1 $2 $3 $4 ")]);
        field(cvv.current, "cvv", "cvv-text", "cvv2", () => []);
        if (asked.current && cardPin.current) field(cardPin.current, "pin", "pin-text", "defaultPin", () => []);
      } catch { setFailed(true); }
    };
    const had = document.querySelector<HTMLScriptElement>(`script[src="${VAULT_SCRIPT}"]`);
    if (had && (window as unknown as { SecureProxy?: unknown }).SecureProxy) draw();
    else { const s = had ?? document.createElement("script"); s.src = VAULT_SCRIPT; s.async = true; s.charset = "utf-8"; s.addEventListener("load", draw); s.addEventListener("error", () => { if (!gone) setFailed(true); }); if (!had) document.body.appendChild(s); }
    return () => { gone = true; window.clearTimeout(late); };
  }, [secret.token, secret.vault_id, secret.card_ref]);
  if (failed) return <p role="alert" className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Your card details couldn't be loaded. Close this and try again.</p>;
  const slot = (on: boolean) => `qb-vault mt-1 h-6 rounded-md text-foreground ${on ? "" : "animate-pulse bg-foreground/10"}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl bg-muted px-4 py-3"><p className="text-[12px] font-medium text-muted-foreground">Card number</p><div ref={pan} className={slot(shown.pan)} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-muted px-4 py-3"><p className="text-[12px] font-medium text-muted-foreground">Expires</p><p className="mt-0.5 font-mono text-[16px] font-semibold text-foreground">{expiry ?? "—"}</p></div>
        <div className="rounded-2xl bg-muted px-4 py-3"><p className="text-[12px] font-medium text-muted-foreground">Security code</p><div ref={cvv} className={slot(shown.cvv)} /></div>
      </div>
      <div className="rounded-2xl bg-muted px-4 py-3">
        <p className="text-[12px] font-medium text-muted-foreground">Card PIN</p>
        {starting && !noPin ? <div ref={cardPin} className={slot(shown.pin)} /> : <p className="mt-0.5 text-[15px] font-semibold text-foreground">{starting ? "Couldn't be shown right now" : "The one you chose"}</p>}
        <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">{starting ? "Shops and payment pages may ask for this. It is the PIN your card came with." : "Only you know it, so it isn't shown here."}</p>
      </div>
      <Btn tone="soft" onClick={onChange}>Change card PIN</Btn>
    </div>
  );
}
/** Swaps the card's own PIN for one the customer picks. The card's current PIN proves it is theirs to change. */
function CardPin({ card, approval, onBack, onChanged }: { card: Card; approval: string; onBack: () => void; onChanged: () => void }) {
  const act = useAct();
  const [old, setOld] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const four = (set: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, "").slice(0, 4));
  const differs = next.length === 4 && again.length === 4 && next !== again, same = next.length === 4 && next === old;
  const ready = old.length === 4 && next.length === 4 && next === again && !same;
  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true); setRefusal(null);
    try { const r = await act("cards.pin", { card_id: card.id, pin: approval, old_pin: old, new_pin: next }); if (r?.ok) setDone(true); else setRefusal(r?.explained ?? lost); } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (done) return <Success title="Card PIN changed" body="Use your new PIN the next time a payment asks for it." onDone={onChanged} />;
  const box = { type: "password", inputMode: "numeric", autoComplete: "off", required: true, placeholder: "••••", className: "tracking-[0.3em]" } as const;
  return (
    <form onSubmit={(e) => { void go(e); }} className="flex flex-col gap-3">
      <p className="text-[15px] leading-snug text-muted-foreground">This is the PIN for paying with your card, not the one you use to open your account.</p>
      <Field label="Current card PIN" {...box} autoFocus value={old} onChange={four(setOld)} />
      <Field label="New card PIN" {...box} value={next} onChange={four(setNext)} hint={same ? "Choose a PIN that is different from the current one." : undefined} />
      <Field label="Repeat new card PIN" {...box} value={again} onChange={four(setAgain)} hint={differs ? "The two new PINs don't match." : undefined} />
      <Btn type="submit" busy={busy} disabled={!ready}>Change card PIN</Btn>
      <Btn tone="plain" onClick={onBack}>Back</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}
