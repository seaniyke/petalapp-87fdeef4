import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Globe, Link2, Send } from "lucide-react";
import { REMIT_DAYS, SEND_MAX_USD, SEND_MIN_USD, SEND_NETS, receiptText, remitRef, type RemitRequest, type RemitSend, type SendQuote } from "@/lib/quarter-remit";
import type { Explained } from "@/server/rails/insights";
import { Btn, CopyButton, Empty, Field, Group, Lines, Notice, Pick, Row, Sheet, Success, day, dollars, lost, money, naira, newKey, useAct, useBank } from "@/components/bank/kit";
import { Confirm } from "@/components/bank/Pay";
import { WindowPager, useWindow } from "@/components/Pager";

const CHIP: Record<RemitRequest["state"], string> = { waiting: "Waiting", processing: "Processing", paid: "Paid", held: "Arrived", ended: "Ended" };
const who = (r: RemitRequest) => r.from || "Anyone with the link";
const what = (r: RemitRequest) => (r.received ? dollars(r.received) : r.amount ? dollars(r.amount) : "Any amount");
const OUT_CHIP: Record<RemitSend["state"], string> = { buying: "Processing", sending: "On its way", sent: "Sent", kept: "Kept", ended: "Ended" };
const usdt = (v: string | null) => `${Number(v ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
type View = { at: "list" } | { at: "create" } | { at: "one"; id: string } | { at: "send" } | { at: "sent"; id: string };
/** Hands a receipt to the phone's share sheet, or copies it where there is none. */
async function shareText(text: string) {
  try { if (typeof navigator.share === "function") await navigator.share({ text }); else await navigator.clipboard.writeText(text); } catch { /* the share sheet was closed */ }
}

/** The customer's requests: `undefined` while they are being read, `null` when the business does not offer this. */
function useRemit(stamp: unknown) {
  const act = useAct();
  const [list, setList] = useState<RemitRequest[] | null | undefined>(undefined);
  const [sends, setSends] = useState<RemitSend[]>([]);
  const run = useRef(0);
  const reload = useCallback(() => {
    const id = ++run.current;
    return act("remit.home").then((d) => {
      if (id !== run.current) return;
      setList(d?.ok && Array.isArray(d.requests) ? (d.requests as RemitRequest[]) : null);
      if (d?.ok) setSends(Array.isArray(d.sends) ? (d.sends as RemitSend[]) : []);
    }, () => { if (id === run.current) setList((was) => was ?? null); });
  }, [act]);
  useEffect(() => { void reload(); }, [reload, stamp]);
  // Money in flight is looked at again by itself, so the screen moves on without a tap.
  const moving = Boolean(list?.some((r) => r.state === "waiting" || r.state === "processing")) || sends.some((r) => r.state === "buying" || r.state === "sending");
  useEffect(() => {
    if (!moving) return;
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 25_000);
    return () => window.clearInterval(t);
  }, [moving, reload]);
  return { list, sends, reload };
}

/**
 * The home screen of a remittance product: money on its way first, then the customer's links, on the page
 * itself. Someone at home makes a link, shares it, and whoever is abroad pays it; the naira lands in this
 * customer's own bank account.
 */
export function RemitLead({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { list, sends, reload } = useRemit(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  const rows = useWindow(list ?? []), gone = useWindow(sends);
  const paid = useRef<number | null>(null);
  // A link that has just been paid means the balance has changed: the page is told once.
  useEffect(() => {
    if (!list) return;
    const n = list.filter((r) => r.state === "paid").length;
    if (paid.current !== null && n > paid.current) onMoved();
    paid.current = n;
  }, [list, onMoved]);
  const show = (to: View) => { setView(to); setOpen(true); };
  if (list === undefined) return <section aria-busy="true" aria-label="Money from abroad" className="qb-hero qb-rise min-h-[188px]" data-testid="remit-lead" />;
  if (list === null) return null;
  const top = list.find((r) => r.state === "processing" || r.state === "held") ?? list.find((r) => r.state === "waiting") ?? null;
  const say: { eyebrow: string; figure: string; line: string; action: string; to: View } =
    !top ? { eyebrow: "Money from abroad", figure: "Get paid from anywhere", line: "Make a link and share it. Whoever is abroad pays by card, bank or wallet, and it lands in your account in naira.", action: "Make a link", to: { at: "create" } }
    : top.state === "waiting" ? { eyebrow: "Waiting to be paid", figure: what(top), line: `${who(top)} · your link is open until ${day(top.expires_at)}`, action: "Share link", to: { at: "one", id: top.id } }
    : { eyebrow: "Being processed", figure: what(top), line: top.message, action: "See progress", to: { at: "one", id: top.id } };
  return (
    <>
      <section aria-label="Money from abroad" className="qb-hero qb-rise" data-testid="remit-lead" data-kind={top?.state ?? "none"}>
        <p className="text-[14px] font-semibold opacity-75">{say.eyebrow}</p>
        <p className={`mt-2.5 text-balance font-extrabold leading-[1.05] tracking-[-0.045em] ${say.figure.length > 14 ? "text-[30px]" : "text-[40px]"}`} data-testid="remit-lead-figure">{say.figure}</p>
        <p className="mt-2.5 text-[14.5px] leading-snug opacity-90">{say.line}</p>
        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => show(say.to)} className="qb-press qb-hero-cta" data-testid="remit-lead-action">{say.action}</button>
          <button type="button" onClick={() => show({ at: "send" })} className="qb-press qb-hero-cta" data-tone="quiet" data-testid="remit-send-open"><Send className="h-4 w-4" /> Send abroad</button>
        </div>
      </section>
      {list.length ? (
        <div className="qb-rise" style={{ animationDelay: "60ms" }}>
          <Group title="Your links">
            {rows.slice.map((r) => <RequestRow key={r.id} r={r} onOpen={() => show({ at: "one", id: r.id })} />)}
            <WindowPager of={rows} label="Link pages" className="px-4 py-2.5" />
          </Group>
          {top ? <Btn tone="plain" className="mt-1 h-10" onClick={() => show({ at: "create" })} data-testid="remit-new">Make a new link</Btn> : null}
        </div>
      ) : null}
      {sends.length ? (
        <div className="qb-rise" style={{ animationDelay: "90ms" }}>
          <Group title="Sent abroad">
            {gone.slice.map((r) => <Row key={r.id} icon={<Send className="h-5 w-5" />} title={usdt(r.sent ?? r.amount)} sub={`${r.to || `Wallet …${r.address_end}`} · ${day(r.created_at)}`} chevron onClick={() => show({ at: "sent", id: r.id })} right={<span className="qb-chip" data-state={r.state === "sent" ? "paid" : "processing"} data-testid="remit-send-state">{OUT_CHIP[r.state]}</span>} />)}
            <WindowPager of={gone} label="Sent abroad pages" className="px-4 py-2.5" />
          </Group>
        </div>
      ) : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={view.at === "create" ? "New link" : view.at === "one" ? "Money from abroad" : view.at === "send" || view.at === "sent" ? "Send abroad" : "Your links"}>
        {view.at === "create" ? <CreateForm onDone={async (id) => { await reload(); setView({ at: "one", id }); }} />
          : view.at === "send" ? (open ? <SendAbroad onDone={async (id) => { await reload(); onMoved(); setView({ at: "sent", id }); }} /> : null)
          : view.at === "sent" ? <OneSend r={sends.find((x) => x.id === view.id) ?? null} onNew={() => setView({ at: "send" })} />
          : view.at === "one" ? <One r={list.find((x) => x.id === view.id) ?? null} reload={reload} onMoved={onMoved} onNew={() => setView({ at: "create" })} />
          : <Empty icon={<Globe className="h-6 w-6" />} title="Get paid from anywhere" body="Make a link and share it with whoever is sending you money."><Btn onClick={() => setView({ at: "create" })}>Make a link</Btn></Empty>}
      </Sheet>
    </>
  );
}

function RequestRow({ r, onOpen }: { r: RemitRequest; onOpen: () => void }) {
  return <Row icon={<Globe className="h-5 w-5" />} title={what(r)} sub={`${who(r)} · ${day(r.created_at)}`} chevron onClick={onOpen} right={<span className="qb-chip" data-state={r.state === "paid" ? "paid" : r.state === "ended" ? "upcoming" : "processing"} data-testid="remit-state">{CHIP[r.state]}</span>} />;
}

/**
 * Payment links for a crypto exchange's customers: a seller makes a link, the buyer pays it in digital dollars from
 * any wallet, or by card or bank, and the naira lands in the seller's own bank account. The same links as money
 * from abroad, in a seller's words.
 */
export function PayLinks({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { list, reload } = useRemit(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  const rows = useWindow(list ?? []);
  const paid = useRef<number | null>(null);
  useEffect(() => {
    if (!list) return;
    const n = list.filter((r) => r.state === "paid").length;
    if (paid.current !== null && n > paid.current) onMoved();
    paid.current = n;
  }, [list, onMoved]);
  if (!list) return null;
  const waiting = list.filter((r) => r.state === "waiting").length, moving = list.find((r) => r.state === "processing" || r.state === "held");
  const line = moving ? `${what(moving)} is being processed` : waiting ? `${waiting} ${waiting === 1 ? "link is" : "links are"} waiting to be paid` : "Make a link, share it, and it lands in naira";
  return (
    <>
      <button type="button" onClick={() => { setView(list.length ? { at: "list" } : { at: "create" }); setOpen(true); }} className="qb-press qb-reward qb-rise rounded-[22px]!" style={{ animationDelay: "80ms" }} data-testid="paylinks-card">
        <span className="qb-ico"><Link2 className="h-[22px] w-[22px]" /></span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-[15px] font-bold text-foreground">Get paid in crypto</span>
          <span className="block truncate text-[13.5px] text-muted-foreground">{line}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={view.at === "create" ? "New payment link" : view.at === "one" ? "Payment link" : "Payment links"}>
        {view.at === "create" ? <CreateForm pay onDone={async (id) => { await reload(); setView({ at: "one", id }); }} />
          : view.at === "one" ? <One pay r={list.find((x) => x.id === view.id) ?? null} reload={reload} onMoved={onMoved} onNew={() => setView({ at: "create" })} />
          : (
            <div className="flex flex-col gap-5">
              <Group title="Your links">
                {rows.slice.map((r) => <RequestRow key={r.id} r={r} onOpen={() => setView({ at: "one", id: r.id })} />)}
                <WindowPager of={rows} label="Link pages" className="px-4 py-2.5" />
              </Group>
              <Btn onClick={() => setView({ at: "create" })} data-testid="paylinks-new">Make a payment link</Btn>
            </div>
          )}
      </Sheet>
    </>
  );
}

function CreateForm({ onDone, pay }: { onDone: (id: string) => Promise<void>; pay?: boolean }) {
  const act = useAct();
  const [amount, setAmount] = useState(""), [from, setFrom] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<Explained | null>(null);
  const key = useRef(newKey());
  const n = Number(amount) || 0, fine = amount === "" || (n >= 10 && n <= 10_000);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !fine) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("remit.create", { ...(amount ? { amount } : {}), ...(from.trim() ? { from: from.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}), key: key.current });
      if (r?.ok && r.id) { key.current = newKey(); await onDone(String(r.id)); }
      else setProblem(r?.explained ? (r.explained as Explained) : { title: "Your link wasn't made", body: "Nothing was changed. Please try again in a moment.", nothingMoved: true, actions: [] });
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check your links before trying again.", nothingMoved: true, actions: [] }); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">{pay ? "Your customer opens the link and pays in digital dollars from any wallet, or by card or bank. It is paid into your account here in naira." : "The person abroad opens your link and pays in dollars by card, bank or wallet. It is paid into your account here in naira."}</p>
      <Field label="Amount in dollars (optional)" lead="$" inputMode="decimal" value={amount} onChange={(e) => setAmount(money(e.target.value, 8))} placeholder="100" hint={fine ? "Leave empty to let them choose. From $10." : "Use an amount between $10 and $10,000."} />
      <Field label={pay ? "Who is paying (optional)" : "Who is sending it (optional)"} value={from} maxLength={60} onChange={(e) => setFrom(e.target.value)} placeholder={pay ? "Chidi Stores" : "Uncle Emeka"} />
      <Field label="What it is for (optional)" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder={pay ? "Invoice 104" : "School fees"} hint="They see this on the link." />
      {problem ? <Notice e={problem} /> : null}
      <Btn type="submit" busy={busy} disabled={!fine} data-testid="remit-make">Make my link</Btn>
      <p className="text-center text-[13px] leading-snug text-muted-foreground">A link stays open for {REMIT_DAYS} days and takes one payment.</p>
    </form>
  );
}

const TRACK = ["Link shared", "Dollars arrived", "On its way to your bank", "In your account"];
function One({ r, reload, onMoved, onNew, pay }: { r: RemitRequest | null; reload: () => Promise<unknown>; onMoved: () => void; onNew: () => void; pay?: boolean }) {
  const act = useAct(), { practice } = useBank();
  const [busy, setBusy] = useState(false);
  if (!r) return <Empty icon={<Globe className="h-6 w-6" />} title="That link isn't here" body="It may have ended."><Btn onClick={onNew}>Make a link</Btn></Empty>;
  const share = async () => {
    if (!r.link) return;
    const text = pay ? `Pay ${r.amount ? `${dollars(r.amount)} ` : ""}here: ${r.link}` : `Send me ${r.amount ? dollars(r.amount) : "money"} here: ${r.link}`;
    try { if (typeof navigator.share === "function") await navigator.share({ text }); else await navigator.clipboard.writeText(text); } catch { /* the share sheet was closed */ }
  };
  const arrive = async () => {
    if (busy) return;
    setBusy(true);
    try { const done = await act("remit.arrive", { id: r.id }); if (done?.ok) { await reload(); onMoved(); } } catch { /* nothing changed */ }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-5">
      {r.state !== "ended" ? (
        <ol className="flex flex-col gap-3 rounded-2xl bg-muted p-4" aria-label={`Step ${r.step} of 4`} data-testid="remit-track">
          {TRACK.map((t, i) => (
            <li key={t} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-[14.5px]" data-on={i < r.step}>
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${i < r.step ? "bg-primary" : "bg-foreground/15"} ${i === r.step - 1 && r.state === "processing" ? "animate-pulse" : ""}`} />
              <span className={i < r.step ? "font-semibold text-foreground" : "text-muted-foreground"}>{t}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <p className="text-[15px] leading-snug text-foreground" role="status" data-testid="remit-message">{r.state === "held" ? "The dollars arrived and are kept safely for you. Message the team from Help and they will pay them out." : r.state === "paid" ? "The money is in your account." : r.message}</p>
      <Lines rows={[["Asked for", r.amount ? dollars(r.amount) : "Any amount"], ...(r.received ? [["Arrived", dollars(r.received)] as [string, string]] : []), ...(r.naira ? [["Paid to you", naira(r.naira)] as [string, string]] : []), ["From", who(r)], ...(r.note ? [["For", r.note] as [string, string]] : []), ...(r.state === "waiting" ? [["Open until", day(r.expires_at)] as [string, string]] : [])]} />
      {r.state === "waiting" && r.link ? (
        <section aria-label="Your link" className="rounded-2xl bg-muted p-4">
          <p className="text-[13px] font-semibold text-muted-foreground">{pay ? "Share this link with the person paying you" : "Share this link with the person sending you money"}</p>
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <span className="truncate text-[15px] font-semibold text-foreground" data-testid="remit-link">{r.link.replace(/^https?:\/\//, "")}</span>
            <CopyButton text={r.link} />
          </div>
          <Btn className="mt-3" onClick={() => { void share(); }} data-testid="remit-share">Share link</Btn>
        </section>
      ) : null}
      {r.state === "paid" ? <Btn tone="soft" onClick={() => { void shareText(receiptText({ side: "receiver", who: r.from, dollars: r.received, naira: r.naira, at: r.created_at, ref: remitRef(r.id) })); }} data-testid="remit-receipt">Share receipt</Btn> : null}
      {r.state === "waiting" && practice ? (
        <section className="rounded-2xl bg-muted p-4">
          <p className="text-[14px] leading-snug text-muted-foreground">Practice mode makes no real link, so nobody can send real money. Play the money arriving to see the rest.</p>
          <Btn tone="soft" className="mt-3 bg-card" busy={busy} onClick={() => { void arrive(); }} data-testid="remit-arrive">Practice: the money arrives</Btn>
        </section>
      ) : null}
      <Btn tone="plain" onClick={onNew}>Make another link</Btn>
    </div>
  );
}

/**
 * Sending abroad: the customer says how many dollars should arrive and where, sees what it costs in naira, and
 * approves once with their PIN. The naira buys the digital dollars and they are sent on by themselves.
 */
function SendAbroad({ onDone }: { onDone: (id: string) => Promise<void> }) {
  const act = useAct();
  const [amount, setAmount] = useState(""), [to, setTo] = useState(""), [address, setAddress] = useState("");
  const [network, setNetwork] = useState<string>(SEND_NETS[0].id);
  const [busy, setBusy] = useState(false), [refusal, setRefusal] = useState<Explained | null>(null);
  const [quote, setQuote] = useState<SendQuote | null>(null);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<{ id: string; state: string } | null>(null);
  const n = Number(amount) || 0, fine = n >= SEND_MIN_USD && n <= SEND_MAX_USD, net = SEND_NETS.find((x) => x.id === network) ?? SEND_NETS[0];
  async function price(keep?: Explained) {
    setBusy(true); setRefusal(keep ?? null);
    try { const r = await act("remit.send_quote", { amount, network }); if (r?.ok && r.quote) setQuote(r.quote as SendQuote); else { setQuote(null); setRefusal(r?.explained ?? lost); } } catch { setRefusal(lost); }
    setBusy(false);
  }
  async function go(pin: string) {
    if (!quote) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await act("remit.send", { amount, network, address: address.trim(), ...(to.trim() ? { to: to.trim() } : {}), naira: quote.naira, rate: quote.rate, pin, key });
      if (r?.ok && r.id) setDone({ id: String(r.id), state: String(r.state ?? "") });
      else if (r?.moved) { setKey(newKey()); await price(r.explained); return; }
      else { if (r?.explained?.nothingMoved) setKey(newKey()); setRefusal(r?.explained ?? lost); }
    } catch { setRefusal(lost); }
    setBusy(false);
  }
  if (done && quote) {
    return <Success title={done.state === "sent" ? "Sent" : "On its way"} body={done.state === "sent" ? `${usdt(quote.amount)} has been sent${to.trim() ? ` to ${to.trim()}` : ""}.` : `You've paid ${naira(quote.naira)}. Your ${usdt(quote.amount)} is being sent${to.trim() ? ` to ${to.trim()}` : ""}. There's nothing more you need to do.`} onDone={() => { void onDone(done.id); }} />;
  }
  if (quote) {
    const charges = Number(quote.network_fee) + Number(quote.service_fee);
    return <Confirm busy={busy} refusal={refusal} cta="Send abroad" onPay={(pin) => { void go(pin); }} onBack={() => { setQuote(null); setRefusal(null); }}
      rows={[["They receive", usdt(quote.amount), true], ...(to.trim() ? [["To", to.trim()] as [string, string]] : []), ["Wallet", <span key="a" className="break-all font-mono text-[13px]">{address.trim()}</span>], ["Network", net.label], ...(charges > 0 ? [["Sending charges (included)", usdt(charges.toFixed(2))] as [string, string]] : []), ["You pay", naira(quote.naira), true]]}>
      <p className="rounded-2xl bg-[var(--qb-warn)]/15 p-3.5 text-[13px] leading-snug text-foreground">Check the wallet address and network once more. Money sent to the wrong address or network can't be brought back.</p>
    </Confirm>;
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy && fine) void price(); }} className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">Paid from your naira balance. It travels as digital dollars (USDT) and arrives in their wallet or exchange account.</p>
      <Field label="They receive (dollars)" lead="$" required inputMode="decimal" value={amount} onChange={(e) => setAmount(money(e.target.value, 7))} placeholder="50" className="text-[22px] font-bold tabular-nums" hint={amount === "" || fine ? `From $${SEND_MIN_USD}.` : `Use an amount between $${SEND_MIN_USD} and $${SEND_MAX_USD.toLocaleString("en-US")}.`} />
      <Field label="Who is receiving it (optional)" value={to} maxLength={60} onChange={(e) => setTo(e.target.value)} placeholder="Chidi in London" />
      <Pick label="Their network" value={network} onChange={(e) => setNetwork(e.target.value)}>{SEND_NETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Pick>
      <Field label="Their USDT wallet address" required autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={120} value={address} onChange={(e) => setAddress(e.target.value.replace(/\s/g, ""))} className="font-mono text-[14px]" hint={`Ask them for their ${net.label} address.`} />
      {refusal ? <Notice e={refusal} /> : null}
      <Btn type="submit" busy={busy} disabled={!fine || address.trim().length < 20} data-testid="remit-send-price">See the cost</Btn>
    </form>
  );
}

const TRACK_OUT = ["Paid from your balance", "Changed to digital dollars", "On its way", "In their wallet"];
function OneSend({ r, onNew }: { r: RemitSend | null; onNew: () => void }) {
  const { practice } = useBank();
  if (!r) return <Empty icon={<Send className="h-6 w-6" />} title="That send isn't here" body="It may still be starting. Close this and look again in a moment."><Btn onClick={onNew}>Send abroad</Btn></Empty>;
  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-3 rounded-2xl bg-muted p-4" aria-label={`Step ${r.step} of 4`} data-testid="remit-send-track">
        {TRACK_OUT.map((t, i) => (
          <li key={t} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-[14.5px]" data-on={i < r.step}>
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${i < r.step ? "bg-primary" : "bg-foreground/15"} ${i === r.step - 1 && (r.state === "buying" || r.state === "sending") ? "animate-pulse" : ""}`} />
            <span className={i < r.step ? "font-semibold text-foreground" : "text-muted-foreground"}>{t}</span>
          </li>
        ))}
      </ol>
      <p className="text-[15px] leading-snug text-foreground" role="status" data-testid="remit-send-message">{r.state === "kept" ? "The digital dollars were not sent and are safe in your wallet. Message the team from Help and they will sort it out." : r.message}</p>
      <Lines rows={[[r.state === "sent" ? "Sent" : "Sending", usdt(r.sent ?? r.amount)], ["You paid", naira(r.naira)], ...(r.to ? [["To", r.to] as [string, string]] : []), ["Wallet", `…${r.address_end}`], ["Network", r.network], ["Reference", r.ref]]} />
      {r.state === "sent" ? <Btn tone="soft" onClick={() => { void shareText(receiptText({ side: "sent", who: r.to, dollars: r.sent ?? r.amount, naira: r.naira, at: r.created_at, ref: r.ref })); }} data-testid="remit-send-receipt">Share receipt</Btn> : null}
      {practice ? <p className="text-[13px] leading-snug text-muted-foreground">Practice mode sends nothing anywhere.</p> : null}
      <Btn tone="plain" onClick={onNew}>Send again</Btn>
    </div>
  );
}
