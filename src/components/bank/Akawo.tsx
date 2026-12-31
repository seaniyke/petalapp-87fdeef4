import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, Check, Plus } from "lucide-react";
import { AKAWO_DAYS, akawoDays, akawoGets, akawoKeep, akawoToday, behindBy, isAkawo, lagosToday, mayRelease, type EarlyQuote, type SavingsGoal } from "@/lib/quarter-savings";
import type { Explained } from "@/server/rails/insights";
import { Btn, Field, Group, Lines, Notice, PinDots, Row, Segmented, Sheet, Success, day, digits, lost, naira, newKey, useAct, useBank } from "@/components/bank/kit";
import { WindowPager, useWindow } from "@/components/Pager";
import { AutoPlan } from "@/components/bank/Savings";

type View = { at: "create" } | { at: "card"; id: string };
type Problem = Explained | null;
const asProblem = (r: any, title: string): Explained => (r?.explained ? (r.explained as Explained) : { title, body: "Nothing was changed. Please try again in a moment.", nothingMoved: true, actions: [] });

/** The customer's Akawo cards: `undefined` while they are being read, `null` when they cannot be shown. */
function useCards(stamp: unknown) {
  const act = useAct();
  const [cards, setCards] = useState<SavingsGoal[] | null | undefined>(undefined);
  const run = useRef(0);
  const reload = useCallback(() => {
    const id = ++run.current;
    return act("savings.home").then((d) => { if (id === run.current) setCards(d?.ok && Array.isArray(d.goals) ? (d.goals as SavingsGoal[]).filter(isAkawo) : null); }, () => { if (id === run.current) setCards((was) => was ?? null); });
  }, [act]);
  useEffect(() => { void reload(); }, [reload, stamp]);
  return { cards, reload };
}

/** The card itself: one box a day. Marked days are filled, the next day to mark is ringed. */
function Stamps({ g, today }: { g: SavingsGoal; today: string }) {
  const { marked, of } = akawoDays(g), now = Math.min(of, akawoToday(g, today)), live = g.status === "saving";
  return (
    <ol className="grid grid-cols-7 gap-1.5" aria-label={`${marked} of ${of} days marked`} data-testid="akawo-stamps">
      {Array.from({ length: of }, (_, i) => {
        const n = i + 1, done = n <= marked, next = live && n === marked + 1 && n <= now, late = live && !done && n < now;
        return (
          <li key={n} data-state={done ? "marked" : next ? "next" : late ? "late" : "open"}
            className="flex aspect-square items-center justify-center rounded-[10px] text-[12.5px] font-bold tabular-nums"
            style={done ? { background: "var(--qb-ink)", color: "var(--background)" } : next ? { boxShadow: "inset 0 0 0 2px var(--qb-ink)", color: "var(--qb-ink)" } : { background: "var(--muted)", color: "var(--muted-foreground)", opacity: late ? 1 : 0.7 }}>
            {done ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> : n}
          </li>
        );
      })}
    </ol>
  );
}

const cardLine = (g: SavingsGoal, today: string): string => {
  const { marked, of } = akawoDays(g);
  if (g.status === "released") return "Paid out";
  if (g.breaking) return "Being paid out";
  if (g.release_on <= today) return "Ready to pay out";
  return `${marked} of ${of} days`;
};

/**
 * The home screen of an Akawo product: the day to mark, the card with a box for each day, and what comes back at
 * the end. A card is a savings goal with a fixed amount each day, so every rule stays with savings.
 */
export function AkawoLead({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { cards, reload } = useCards(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "create" });
  const list = useWindow(cards ?? []);
  const show = (to: View) => { setView(to); setOpen(true); };
  if (cards === undefined) return <section aria-busy="true" aria-label="Akawo" className="qb-hero qb-rise min-h-[188px]" data-testid="akawo-lead" />;
  if (cards === null) return null;
  const today = lagosToday(Date.now());
  const live = cards.filter((g) => g.status === "saving");
  const due = live.find((g) => g.release_on <= today && Number(g.saved) > 0 && !g.breaking);
  const behind = live.map((g) => ({ g, by: g.release_on > today ? behindBy(g, today) : 0 })).find((x) => x.by > 0);
  const main = due ?? behind?.g ?? live[0];
  const say: { eyebrow: string; figure: string; line: string; action: string; to: View } =
    !main ? { eyebrow: "Akawo", figure: "Save a little every day", line: "Choose an amount, mark each day for a month, and it is paid back to you at the end, less one day's amount.", action: "Start a card", to: { at: "create" } }
    : due ? { eyebrow: "Ready for you", figure: naira(akawoGets(due), 0), line: `${due.name} has reached its last day.`, action: "Get paid", to: { at: "card", id: due.id } }
    : behind ? { eyebrow: behind.by > Number(behind.g.step) ? "To catch up" : "To mark today", figure: naira(behind.by, 0), line: `${behind.g.name} · day ${Math.min(akawoDays(behind.g).of, akawoToday(behind.g, today))} of ${akawoDays(behind.g).of}`, action: "Mark today", to: { at: "card", id: behind.g.id } }
    : { eyebrow: "Marked for today", figure: naira(main.saved, 0), line: `${main.name} · ${akawoDays(main).marked} of ${akawoDays(main).of} days · pays out ${day(main.release_on) || main.release_on}`, action: "See my card", to: { at: "card", id: main.id } };
  const picked = view.at === "card" ? cards.find((g) => g.id === view.id) ?? null : null;
  return (
    <>
      <section aria-label="Akawo" className="qb-hero qb-rise" data-testid="akawo-lead" data-kind={!main ? "none" : due ? "ready" : behind ? "due" : "marked"}>
        <p className="inline-flex items-center gap-1.5 text-[14px] font-semibold opacity-75"><CalendarCheck className="h-3.5 w-3.5" strokeWidth={2.6} />{say.eyebrow}</p>
        <p className={`mt-2.5 text-balance font-extrabold leading-[1.05] tracking-[-0.045em] ${say.figure.length > 14 ? "text-[30px]" : "text-[40px]"}`} data-testid="akawo-lead-figure">{say.figure}</p>
        <p className="mt-2.5 text-[14.5px] leading-snug opacity-90">{say.line}</p>
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
          <button type="button" onClick={() => show(say.to)} className="qb-press qb-hero-cta" data-testid="akawo-lead-action">{say.action}</button>
          {main ? <button type="button" onClick={() => show({ at: "create" })} className="qb-press qb-hero-cta" data-tone="quiet"><Plus className="h-4 w-4" /> New card</button> : null}
        </div>
      </section>
      {main ? (
        <button type="button" onClick={() => show({ at: "card", id: main.id })} className="qb-press qb-rise rounded-[22px] bg-card p-4 text-left" style={{ animationDelay: "60ms", boxShadow: "var(--qb-shadow)" }} aria-label={`Open ${main.name}`} data-testid="akawo-card">
          <span className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
            <span className="truncate text-[15px] font-bold text-foreground">{main.name}</span>
            <span className="text-[13px] font-semibold text-muted-foreground">{naira(main.step, 0)} a day</span>
          </span>
          <Stamps g={main} today={today} />
        </button>
      ) : null}
      {cards.length > 1 ? (
        <div className="qb-rise" style={{ animationDelay: "90ms" }}>
          <Group title="Your cards">
            {list.slice.map((g) => <Row key={g.id} icon={<span className="qb-ico"><CalendarCheck className="h-5 w-5" /></span>} title={g.name} sub={`${naira(g.step, 0)} a day · ${naira(g.saved, 0)} saved`} chevron onClick={() => show({ at: "card", id: g.id })} right={<span className="qb-chip">{cardLine(g, today)}</span>} />)}
            <WindowPager of={list} label="Card pages" className="px-4 py-2.5" />
          </Group>
        </div>
      ) : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={view.at === "create" ? "Start a card" : picked?.name ?? "Akawo card"}>
        {view.at === "create" || !picked
          ? <CreateCard onDone={async (id) => { await reload(); setView({ at: "card", id }); }} />
          : <CardDetail key={picked.id} card={picked} reload={reload} onMoved={onMoved} />}
      </Sheet>
    </>
  );
}

function CreateCard({ onDone }: { onDone: (id: string) => Promise<void> }) {
  const act = useAct();
  const [amount, setAmount] = useState(""), [days, setDays] = useState<"30" | "31">("30"), [name, setName] = useState("");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<Problem>(null);
  const each = Number(amount) || 0, ready = each >= 100 && each <= 500_000;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("akawo.create", { amount, days: Number(days), ...(name.trim().length >= 2 ? { name: name.trim() } : {}) });
      if (r?.ok && r.id) await onDone(String(r.id)); else setProblem(asProblem(r, "The card wasn't made"));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check your cards before trying again.", nothingMoved: true, actions: [] }); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-4">
      <Field label="Amount each day" lead="₦" inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value, 6))} placeholder="1000" hint="From ₦100" autoFocus />
      <Segmented label="For" value={days} onChange={setDays} options={AKAWO_DAYS.map((d) => ({ value: String(d) as "30" | "31", label: `${d} days` }))} />
      <Field label="A name for this card (optional)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Shop savings" />
      {ready ? (
        <p className="rounded-2xl bg-muted p-4 text-[14px] leading-snug text-muted-foreground" data-testid="akawo-terms">
          Mark every day and <b className="text-foreground">{naira(each * (Number(days) - 1), 0)}</b> is paid back to you after {days} days. One day's amount, <b className="text-foreground">{naira(each, 0)}</b>, is kept as the fee. What you mark stays in your own account, set aside until then.
        </p>
      ) : null}
      {problem ? <Notice e={problem} /> : null}
      <Btn type="submit" busy={busy} disabled={!ready} data-testid="akawo-create">Start the card</Btn>
    </form>
  );
}

function CardDetail({ card: g, reload, onMoved }: { card: SavingsGoal; reload: () => Promise<unknown>; onMoved: () => void }) {
  const act = useAct(), { practice, canPay, hasPin, onPin } = useBank();
  const today = lagosToday(Date.now());
  const { marked, of } = akawoDays(g), step = Number(g.step) || 0, left = Math.max(0, of - marked);
  const open = g.status === "saving" && g.release_on > today && !g.breaking;
  const owed = open && step > 0 ? Math.min(left, Math.round(behindBy(g, today) / step)) : 0;
  const [count, setCount] = useState(() => String(Math.max(1, owed)));
  const [pin, setPin] = useState(""), [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<Problem>(null), [done, setDone] = useState<{ title: string; body: string } | null>(null);
  const n = Math.max(0, Math.min(left, Number(count) || 0)), value = n * step;
  const [quote, setQuote] = useState<EarlyQuote | null>(null), [closing, setClosing] = useState(false), [closePin, setClosePin] = useState("");
  useEffect(() => {
    let on = true;
    setQuote(null); setClosing(false);
    if (open && Number(g.saved) > 0) void act("savings.break_quote", { goal: g.id }).then((r) => { if (on && r?.ok && typeof r.fee === "string") setQuote({ saved: String(r.saved), fee: String(r.fee), get: String(r.get) }); }, () => undefined);
    return () => { on = false; };
  }, [act, g.id, g.saved, open]);
  const paid = (r: any, fallbackGet: number, fallbackFee: number) => setDone(r?.status === "processing"
    ? { title: "Your card is being paid out", body: "This is being confirmed. It will show as paid out here shortly; there is nothing more to do, and please don't try again." }
    : { title: `${naira(r?.amount ?? fallbackGet)} is yours to spend`, body: `${g.name} was paid out. ${naira(r?.fee ?? fallbackFee)} was kept as the fee.` });
  const mark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || pin.length !== 4 || n < 1) return;
    setBusy("add"); setProblem(null);
    try {
      const r = await act("savings.add", { goal: g.id, amount: String(value), key, pin });
      if (r?.ok) { setDone({ title: n === 1 ? "Today is marked" : `${n} days marked`, body: `${naira(value, 0)} is set aside in your own account until ${day(g.release_on) || g.release_on}.` }); setPin(""); setCount("1"); setKey(newKey()); await reload(); onMoved(); }
      else { setPin(""); if (r?.explained?.nothingMoved) setKey(newKey()); setProblem(asProblem(r, "Nothing was marked")); }
    } catch { setProblem(lost); }
    finally { setBusy(null); }
  };
  const closeNow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || closePin.length !== 4 || !quote) return;
    setBusy("break"); setProblem(null);
    try {
      const r = await act("savings.break", { goal: g.id, pin: closePin });
      setClosePin("");
      if (r?.ok) { setClosing(false); paid(r, Number(quote.get), Number(quote.fee)); await reload(); onMoved(); } else setProblem(asProblem(r, "The card wasn't closed"));
    } catch { setProblem(lost); }
    finally { setBusy(null); }
  };
  const run = async (action: string, failed: string, after?: (r: any) => void) => {
    if (busy) return;
    setBusy(action); setProblem(null);
    try {
      const r = await act(action, { goal: g.id });
      if (r?.ok) { after?.(r); await reload(); onMoved(); } else setProblem(asProblem(r, failed));
    } catch { setProblem(lost); }
    finally { setBusy(null); }
  };
  if (done) return <Success title={done.title} body={done.body} onDone={() => setDone(null)} />;
  return (
    <div className="flex flex-col gap-5">
      <Stamps g={g} today={today} />
      <Lines rows={[
        ["Each day", naira(g.step, 0)],
        ["Marked", `${marked} of ${of} days`],
        ["Saved so far", naira(g.saved, 0)],
        ...(g.status === "released"
          ? [["Kept as the fee", naira(g.early_fee ?? 0)] as [string, string], ["Paid back to you", naira(Number(g.saved) - Number(g.early_fee ?? 0))] as [string, string]]
          : [["Kept when it closes", naira(Number(g.saved) > 0 ? akawoKeep(g) : g.keep ?? 0, 0)] as [string, string], ["You get", naira(akawoGets(g), 0)] as [string, string], ["Pays out", day(g.release_on) || g.release_on] as [string, string]]),
      ]} />
      {open && left > 0 ? (
        <form onSubmit={(e) => { void mark(e); }} className="flex flex-col gap-4">
          {owed > 1 ? <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground" data-testid="akawo-behind">{owed} days are waiting to be marked, today included.</p> : null}
          <Field label="Days to mark" inputMode="numeric" value={count} onChange={(e) => setCount(digits(e.target.value, 2))} hint={`${naira(step, 0)} a day · up to ${left} ${left === 1 ? "day" : "days"} left on this card`} />
          {!canPay ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Payments aren't open on this page.</p>
            : hasPin ? <><PinDots value={pin} onChange={setPin} wrong={Boolean(problem && /PIN/.test(problem.title))} /><Btn type="submit" busy={busy === "add"} disabled={pin.length !== 4 || n < 1} data-testid="akawo-mark"><Check className="h-4 w-4" /> Mark {n > 1 ? `${n} days` : "today"}{n >= 1 ? ` · ${naira(value, 0)}` : ""}</Btn></>
            : <Btn onClick={onPin}>Set my PIN first</Btn>}
          <p className="text-[13px] leading-snug text-muted-foreground">What you mark stays in your own account but can't be spent until the card pays out. A card that spends straight from your account is paused until then.</p>
        </form>
      ) : open ? (
        <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground">Every day is marked. This card pays out on {day(g.release_on) || g.release_on}.</p>
      ) : g.status === "released" ? (
        <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground">This card was paid out. The money is back in your balance to spend.</p>
      ) : g.breaking ? (
        <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground" data-testid="akawo-paying">This card is being paid out. There is nothing more to do.</p>
      ) : null}
      {open && left > 0 ? <AutoPlan goal={g} label="Mark each day for me" reload={reload} /> : null}
      {problem ? <Notice e={problem} /> : null}
      {mayRelease(g, today) && !g.breaking ? <Btn tone={Number(g.saved) > 0 ? "brand" : "danger"} busy={busy === "savings.release"} onClick={() => { void run("savings.release", "That didn't go through", (r) => { if (Number(g.saved) > 0) paid(r, akawoGets(g), akawoKeep(g)); }); }} data-testid="akawo-payout">{Number(g.saved) > 0 ? `Get paid ${naira(akawoGets(g), 0)}` : "Remove this card"}</Btn> : null}
      {quote && open && !closing ? <Btn tone="plain" onClick={() => { setClosing(true); setProblem(null); }} data-testid="akawo-close">Close this card now</Btn> : null}
      {quote && open && closing ? (
        <form onSubmit={(e) => { void closeNow(e); }} className="flex flex-col gap-4 rounded-2xl bg-muted p-4" data-testid="akawo-close-form">
          <p className="text-[14.5px] leading-snug text-foreground">Closing now keeps one day's amount, <b>{naira(quote.fee)}</b>, as the fee. <b>{naira(quote.get)}</b> goes back to your balance to spend.</p>
          {!canPay ? <p className="text-[14px] text-muted-foreground">Payments aren't open on this page.</p>
            : hasPin ? <><PinDots value={closePin} onChange={setClosePin} autoFocus wrong={Boolean(problem && /PIN/.test(problem.title))} /><Btn type="submit" tone="danger" busy={busy === "break"} disabled={closePin.length !== 4} data-testid="akawo-close-confirm">Close and get {naira(quote.get)}</Btn></>
            : <Btn onClick={onPin}>Set my PIN first</Btn>}
          <Btn tone="plain" onClick={() => { setClosing(false); setClosePin(""); }}>Keep saving</Btn>
        </form>
      ) : null}
      {practice && open && Number(g.saved) > 0 ? <Btn tone="soft" busy={busy === "savings.skip"} onClick={() => { void run("savings.skip", "Nothing to skip to"); }} data-testid="akawo-skip">Practice: skip to the last day</Btn> : null}
    </div>
  );
}
