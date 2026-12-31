import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Lock, LockOpen, PiggyBank, Plus } from "lucide-react";
import { RHYTHMS, RHYTHM_WORDS, addDays, behindBy, dayAllowed, daysLeft, goalLine, lagosToday, mayRelease, progressOf, type EarlyQuote, type Rhythm, type SavingsGoal, type SavingsHome } from "@/lib/quarter-savings";
import type { Explained } from "@/server/rails/insights";
import { Btn, Empty, Field, Group, Lines, Notice, PinDots, Row, Segmented, Sheet, Success, day, digits, lost, naira, newKey, useAct, useBank } from "@/components/bank/kit";
import { WindowPager, useWindow } from "@/components/Pager";

type View = { at: "list" } | { at: "create" } | { at: "goal"; id: string };
type Problem = Explained | null;
const asProblem = (r: any, title: string): Explained => (r?.explained ? (r.explained as Explained) : { title, body: "Nothing was changed. Please try again in a moment.", nothingMoved: true, actions: [] });
const saving = (h: SavingsHome) => h.goals.filter((g) => g.status === "saving");

/** The customer's goals: `undefined` while they are being read, `null` when the business does not offer savings. */
function useSavings(stamp: unknown) {
  const act = useAct();
  const [home, setHome] = useState<SavingsHome | null | undefined>(undefined);
  const run = useRef(0);
  const reload = useCallback(() => {
    const id = ++run.current;
    return act("savings.home").then((d) => { if (id === run.current) setHome(d?.ok && Array.isArray(d.goals) ? { goals: d.goals as SavingsGoal[], locked: String(d.locked ?? "0.00"), paused_cards: Number(d.paused_cards) || 0, practice: d.practice === true } : null); }, () => { if (id === run.current) setHome((was) => was ?? null); });
  }, [act]);
  useEffect(() => { void reload(); }, [reload, stamp]);
  return { home, reload };
}

/** How far along a goal is, drawn as a ring in the business's own colour. */
function Ring({ value, size = 44, children }: { value: number; size?: number; children?: React.ReactNode }) {
  const r = (size - 6) / 2, around = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size, color: "var(--qb-ink)" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.14} strokeWidth={6} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={6} strokeLinecap="round" strokeDasharray={around} strokeDashoffset={around * (1 - value)} style={{ transition: "stroke-dashoffset .7s cubic-bezier(.2,.8,.2,1)" }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">{children}</span>
    </span>
  );
}
const percent = (g: SavingsGoal) => `${Math.round(progressOf(g) * 100)}%`;

/** The one line under "Savings" on the home screen. */
function pitch(h: SavingsHome, today: string): string {
  const live = saving(h);
  const behind = live.map((g) => ({ g, by: behindBy(g, today) })).find((x) => x.by > 0);
  if (behind) return `${naira(behind.by, 0)} to add to ${behind.g.name}`;
  if (Number(h.locked) > 0) return `${naira(h.locked, 0)} set aside${live[0] ? ` · ${goalLine(live[0], today).toLowerCase()}` : ""}`;
  return live.length ? `${live[0]!.name} is ready for its first amount` : "Set money aside for something that matters";
}

/** Savings on the home screen with its own sheet. Shows nothing when the business does not offer it. */
export function Savings({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { home, reload } = useSavings(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  if (!home) return null;
  const today = lagosToday(Date.now());
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="qb-press qb-reward qb-rise rounded-[22px]!" style={{ animationDelay: "80ms" }} data-testid="savings-card">
        <span className="qb-ico"><PiggyBank className="h-[22px] w-[22px]" /></span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-[15px] font-bold text-foreground">Savings</span>
          <span className="block truncate text-[13.5px] text-muted-foreground">{pitch(home, today)}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
      </button>
      <SavingsSheet open={open} onClose={() => setOpen(false)} view={view} setView={setView} home={home} reload={reload} onMoved={onMoved} />
    </>
  );
}

/**
 * The home screen of a savings product: what is set aside and what to do next, then the customer's goals, on the
 * page itself. The same sheets as everywhere else do the work, so every rule stays in one place.
 */
export function SavingsLead({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { home, reload } = useSavings(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  const live = home ? saving(home) : [];
  const list = useWindow(home?.goals ?? []);
  const show = (to: View) => { setView(to); setOpen(true); };
  if (home === undefined) return <section aria-busy="true" aria-label="Savings" className="qb-hero qb-rise min-h-[188px]" data-testid="savings-lead" />;
  if (home === null) return null;
  const today = lagosToday(Date.now());
  const behind = live.map((g) => ({ g, by: behindBy(g, today) })).find((x) => x.by > 0);
  const next = [...live].sort((a, b) => a.release_on.localeCompare(b.release_on))[0];
  const say: { eyebrow: string; figure: string; line: string; action: string; to: View } =
    !live.length ? { eyebrow: "Savings", figure: "Save towards a goal", line: "Name it, choose the day it opens, and set money aside until then. It stays in your own account.", action: "Start a goal", to: { at: "create" } }
    : behind ? { eyebrow: "To add now", figure: naira(behind.by, 0), line: `${behind.g.name} · ${RHYTHM_WORDS[behind.g.every!].label.toLowerCase()} plan`, action: "Add money", to: { at: "goal", id: behind.g.id } }
    : { eyebrow: "Set aside", figure: naira(home.locked, 0), line: next ? `${next.name} · ${goalLine(next, today).toLowerCase()}` : "Across your goals", action: "Add money", to: next ? { at: "goal", id: next.id } : { at: "list" } };
  return (
    <>
      <section aria-label="Savings" className="qb-hero qb-rise" data-testid="savings-lead" data-kind={!live.length ? "none" : behind ? "due" : "saving"}>
        <p className="inline-flex items-center gap-1.5 text-[14px] font-semibold opacity-75">{live.length ? <Lock className="h-3.5 w-3.5" strokeWidth={2.6} /> : null}{say.eyebrow}</p>
        <p className={`mt-2.5 text-balance font-extrabold leading-[1.05] tracking-[-0.045em] ${say.figure.length > 14 ? "text-[30px]" : "text-[40px]"}`} data-testid="savings-lead-figure">{say.figure}</p>
        <p className="mt-2.5 text-[14.5px] leading-snug opacity-90">{say.line}</p>
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
          <button type="button" onClick={() => show(say.to)} className="qb-press qb-hero-cta" data-testid="savings-lead-action">{say.action}</button>
          {live.length ? <button type="button" onClick={() => show({ at: "create" })} className="qb-press qb-hero-cta" data-tone="quiet"><Plus className="h-4 w-4" /> New goal</button> : null}
        </div>
      </section>
      {home.goals.length ? (
        <div className="qb-rise" style={{ animationDelay: "60ms" }}>
          <Group title="Your goals">
            {list.slice.map((g) => <GoalRow key={g.id} g={g} today={today} onOpen={() => show({ at: "goal", id: g.id })} />)}
            <WindowPager of={list} label="Goal pages" className="px-4 py-2.5" />
          </Group>
        </div>
      ) : null}
      <SavingsSheet open={open} onClose={() => setOpen(false)} view={view} setView={setView} home={home} reload={reload} onMoved={onMoved} />
    </>
  );
}

function SavingsSheet({ open, onClose, view, setView, home, reload, onMoved }: { open: boolean; onClose: () => void; view: View; setView: (v: View) => void; home: SavingsHome; reload: () => Promise<unknown>; onMoved: () => void }) {
  const goal = view.at === "goal" ? home.goals.find((g) => g.id === view.id) ?? null : null;
  const back = <Btn tone="plain" onClick={() => setView({ at: "list" })}>{goal ? "All goals" : "Back"}</Btn>;
  return (
    <Sheet open={open} onClose={onClose} title={view.at === "create" ? "Start a goal" : goal ? goal.name : "Savings"}>
      {view.at === "create" ? <CreateForm onDone={async (id) => { await reload(); setView({ at: "goal", id }); }}>{back}</CreateForm>
        : goal ? <GoalDetail goal={goal} paused={home.paused_cards} reload={reload} onMoved={onMoved}>{back}</GoalDetail>
        : <GoalList home={home} onOpen={(id) => setView({ at: "goal", id })} onCreate={() => setView({ at: "create" })} />}
    </Sheet>
  );
}

function GoalRow({ g, today, onOpen }: { g: SavingsGoal; today: string; onOpen: () => void }) {
  return <Row icon={<Ring value={progressOf(g)}><span className="text-[10.5px] font-extrabold tabular-nums">{percent(g)}</span></Ring>} title={g.name} sub={`${naira(g.saved, 0)} of ${naira(g.target, 0)}`} chevron onClick={onOpen}
    right={<span className="qb-chip" data-testid="savings-state">{goalLine(g, today)}</span>} />;
}

function GoalList({ home, onOpen, onCreate }: { home: SavingsHome; onOpen: (id: string) => void; onCreate: () => void }) {
  const list = useWindow(home.goals), today = lagosToday(Date.now());
  return (
    <div className="flex flex-col gap-5">
      {home.goals.length ? (
        <Group title="Your goals">
          {list.slice.map((g) => <GoalRow key={g.id} g={g} today={today} onOpen={() => onOpen(g.id)} />)}
          <WindowPager of={list} label="Goal pages" className="px-4 py-2.5" />
        </Group>
      ) : (
        <Empty icon={<PiggyBank className="h-6 w-6" />} title="Save towards a goal" body="Name what you are saving for and choose the day it opens. What you set aside stays in your own account, out of reach until that day." />
      )}
      <Btn onClick={onCreate} data-testid="savings-create"><Plus className="h-4 w-4" /> Start a goal</Btn>
    </div>
  );
}

const TERMS = [{ value: "30", label: "1 month" }, { value: "90", label: "3 months" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }, { value: "pick", label: "Pick a day" }] as const;
type Term = (typeof TERMS)[number]["value"];

function CreateForm({ onDone, children }: { onDone: (id: string) => Promise<void>; children: React.ReactNode }) {
  const act = useAct();
  const today = lagosToday(Date.now());
  const [name, setName] = useState(""), [target, setTarget] = useState(""), [term, setTerm] = useState<Term>("90"), [picked, setPicked] = useState("");
  const [every, setEvery] = useState<Rhythm | "none">("none"), [step, setStep] = useState("");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<Problem>(null);
  const releaseOn = term === "pick" ? picked : addDays(today, Number(term));
  const goodDay = dayAllowed(releaseOn, today), planned = every !== "none";
  const ready = name.trim().length >= 2 && Number(target) >= 1000 && goodDay && (!planned || Number(step) >= 100);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("savings.create", { name: name.trim(), target, release_on: releaseOn, every: planned ? every : null, step: planned ? step : null });
      if (r?.ok && r.id) await onDone(String(r.id)); else setProblem(asProblem(r, "The goal wasn't made"));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check your goals before trying again.", nothingMoved: true, actions: [] }); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-4">
      <Field label="What are you saving for?" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="School fees" autoFocus />
      <Field label="Target" lead="₦" inputMode="numeric" value={target} onChange={(e) => setTarget(digits(e.target.value, 8))} placeholder="200000" hint="From ₦1,000" />
      <Segmented label="It opens in" value={term} onChange={setTerm} options={TERMS.map((t) => ({ value: t.value, label: t.label }))} />
      {term === "pick" ? <Field label="The day it opens" type="date" min={addDays(today, 1)} max={addDays(today, 366)} value={picked} onChange={(e) => setPicked(e.target.value)} hint="Up to a year from today" /> : null}
      <Segmented label="A plan to follow" value={every} onChange={setEvery} options={[{ value: "none" as const, label: "No plan" }, ...RHYTHMS.map((r) => ({ value: r, label: RHYTHM_WORDS[r].label }))]} />
      {planned ? <Field label={`Amount ${RHYTHM_WORDS[every as Rhythm].every}`} lead="₦" inputMode="numeric" value={step} onChange={(e) => setStep(digits(e.target.value, 7))} placeholder="5000" hint="The app reminds you; you add it yourself" /> : null}
      {goodDay ? <p className="rounded-2xl bg-muted p-4 text-[14px] leading-snug text-muted-foreground" data-testid="savings-opens">What you set aside can't be spent until <b className="text-foreground">{day(releaseOn) || releaseOn}</b>.</p> : null}
      {problem ? <Notice e={problem} /> : null}
      <Btn type="submit" busy={busy} disabled={!ready}>Make the goal</Btn>
      {children}
    </form>
  );
}

/**
 * "Follow my plan for me": what the plan says is due is set aside by itself, once a day, when the balance allows.
 * Switching it on asks the PIN, because money will then be set aside without asking each time.
 */
export function AutoPlan({ goal: g, label, reload }: { goal: SavingsGoal; label: string; reload: () => Promise<unknown> }) {
  const act = useAct(), { canPay, hasPin } = useBank();
  const [asking, setAsking] = useState(false), [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState<Problem>(null);
  const set = async (on: boolean, withPin?: string) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("savings.auto", { goal: g.id, on, ...(withPin ? { pin: withPin } : {}) });
      setPin("");
      if (r?.ok) { setAsking(false); await reload(); } else setProblem(asProblem(r, "That wasn't saved"));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Look again in a moment.", nothingMoved: true, actions: [] }); }
    finally { setBusy(false); }
  };
  if (!g.every || g.status !== "saving" || !canPay || !hasPin) return null;
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-muted p-4" data-testid="savings-auto">
      <label className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold text-foreground">{label}</span>
          <span className="block text-[13px] leading-snug text-muted-foreground">{g.auto ? "On. What is due is set aside by itself each day, when your balance allows." : "Set aside what is due by itself each day, without asking."}</span>
        </span>
        <input type="checkbox" role="switch" aria-label={label} className="qw-switch" checked={g.auto === true || asking} disabled={busy} onChange={(e) => { if (e.target.checked) setAsking(true); else { setAsking(false); if (g.auto) void set(false); } }} />
      </label>
      {asking && !g.auto ? (
        <form onSubmit={(e) => { e.preventDefault(); if (pin.length === 4) void set(true, pin); }} className="flex flex-col gap-3">
          <PinDots value={pin} onChange={setPin} autoFocus wrong={Boolean(problem && /PIN/.test(problem.title))} />
          <Btn type="submit" busy={busy} disabled={pin.length !== 4} data-testid="savings-auto-confirm">Switch it on</Btn>
        </form>
      ) : null}
      {problem ? <Notice e={problem} /> : null}
    </section>
  );
}

function GoalDetail({ goal: g, paused, reload, onMoved, children }: { goal: SavingsGoal; paused: number; reload: () => Promise<unknown>; onMoved: () => void; children: React.ReactNode }) {
  const act = useAct(), { practice, canPay, hasPin, onPin } = useBank();
  const today = lagosToday(Date.now());
  const behind = behindBy(g, today), left = Math.max(0, Number(g.target) - Number(g.saved));
  const [amount, setAmount] = useState(() => String(behind || (g.step ? Number(g.step) : "")));
  const [pin, setPin] = useState(""), [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<Problem>(null), [done, setDone] = useState<{ title: string; body: string } | null>(null);
  const open = g.status === "saving" && g.release_on > today && !g.breaking, value = Number(amount) || 0;
  // Opening early is shown only where the business offers it, with what it costs, before anything is asked.
  const [early, setEarly] = useState<EarlyQuote | null>(null), [breaking, setBreaking] = useState(false), [breakPin, setBreakPin] = useState("");
  useEffect(() => {
    let live = true;
    setEarly(null); setBreaking(false);
    if (open && Number(g.saved) > 0) void act("savings.break_quote", { goal: g.id }).then((r) => { if (live && r?.ok && typeof r.fee === "string") setEarly({ saved: String(r.saved), fee: String(r.fee), get: String(r.get) }); }, () => undefined);
    return () => { live = false; };
  }, [act, g.id, g.saved, open]);
  const openEarly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || breakPin.length !== 4 || !early) return;
    setBusy("break"); setProblem(null);
    try {
      const r = await act("savings.break", { goal: g.id, pin: breakPin });
      setBreakPin("");
      if (r?.ok) {
        setBreaking(false);
        setDone(r.status === "opened" ? { title: `${naira(r.amount ?? early.get)} is yours to spend`, body: `${g.name} was opened early for a fee of ${naira(r.fee ?? early.fee)}.` } : { title: "Your goal is being opened", body: "The fee is being confirmed. It will show as opened here shortly; there is nothing more to do, and please don't try again." });
        await reload(); onMoved();
      } else setProblem(asProblem(r, "The goal wasn't opened"));
    } catch { setProblem(lost); }
    finally { setBusy(null); }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || pin.length !== 4 || value < 100) return;
    setBusy("add"); setProblem(null);
    try {
      const r = await act("savings.add", { goal: g.id, amount: String(value), key, pin });
      if (r?.ok) { setDone({ title: `${naira(value, 0)} set aside`, body: `It stays in your account and opens ${day(g.release_on) || g.release_on}.` }); setPin(""); setAmount(""); setKey(newKey()); await reload(); onMoved(); }
      else { setPin(""); if (r?.explained?.nothingMoved) setKey(newKey()); setProblem(asProblem(r, "Nothing was set aside")); }
    } catch { setProblem(lost); }
    finally { setBusy(null); }
  };
  const run = async (action: string, failed: string, after?: (r: any) => void) => {
    if (busy) return;
    setBusy(action); setProblem(null);
    try {
      const r = await act(action, { goal: g.id });
      if (r?.ok) { after?.(r); await reload(); onMoved(); } else setProblem(asProblem(r, failed));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check the goal again in a moment.", nothingMoved: true, actions: [] }); }
    finally { setBusy(null); }
  };
  if (done) return <Success title={done.title} body={done.body} onDone={() => setDone(null)} />;
  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Progress" className="flex items-center gap-4 rounded-2xl bg-muted p-4" data-testid="savings-progress">
        <Ring value={progressOf(g)} size={76}><span className="text-[15px] font-extrabold tabular-nums text-foreground">{percent(g)}</span></Ring>
        <div className="min-w-0">
          <p className="text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-foreground">{naira(g.saved, 0)}</p>
          <p className="text-[13.5px] text-muted-foreground">of {naira(g.target, 0)}{left > 0 ? ` · ${naira(left, 0)} to go` : " · reached"}</p>
        </div>
      </section>
      <Lines rows={[
        [g.status === "released" ? (g.early_fee ? "Was due to open" : "Opened") : "Opens", day(g.release_on) || g.release_on],
        ...(g.status === "saving" ? [["Time left", daysLeft(g, today) === 0 ? "Today" : `${daysLeft(g, today)} day${daysLeft(g, today) === 1 ? "" : "s"}`] as [string, string]] : []),
        ...(g.every && g.step ? [["Plan", `${naira(g.step, 0)} ${RHYTHM_WORDS[g.every].every}`] as [string, string]] : []),
        ["Times added", String(g.adds)],
      ]} />
      {open ? (
        <form onSubmit={(e) => { void add(e); }} className="flex flex-col gap-4">
          {behind > 0 ? <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground" data-testid="savings-behind">Your plan is {naira(behind, 0)} ahead of what is set aside.</p> : null}
          <Field label="Set aside" lead="₦" inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value, 7))} placeholder="5000" hint="From your balance. Whole naira, from ₦100." />
          <p className="text-[13px] leading-snug text-muted-foreground">It stays in your own account but can't be spent until {day(g.release_on) || g.release_on}. A card that spends straight from your account is paused until then.</p>
          {!canPay ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Payments aren't open on this page.</p>
            : hasPin ? <><PinDots value={pin} onChange={setPin} wrong={Boolean(problem && /PIN/.test(problem.title))} /><Btn type="submit" busy={busy === "add"} disabled={pin.length !== 4 || value < 100} data-testid="savings-add"><Lock className="h-4 w-4" /> Set aside {value >= 100 ? naira(value, 0) : ""}</Btn></>
            : <Btn onClick={onPin}>Set my PIN first</Btn>}
        </form>
      ) : g.status === "released" ? (
        <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground"><LockOpen className="mr-1.5 inline h-4 w-4 align-[-3px]" />{g.early_fee ? `This goal was opened early. ${naira(Number(g.saved) - Number(g.early_fee))} went back to your balance after a fee of ${naira(g.early_fee)}.` : `This goal has opened. ${naira(g.saved, 0)} is back in your balance to spend.`}</p>
      ) : g.breaking ? (
        <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground" data-testid="savings-breaking">This goal is being opened. The fee is being confirmed; there is nothing more to do.</p>
      ) : null}
      {open ? <AutoPlan goal={g} label="Follow my plan for me" reload={reload} /> : null}
      {paused > 0 && g.status === "saving" ? <p className="rounded-2xl bg-muted p-4 text-[13.5px] leading-snug text-muted-foreground" data-testid="savings-card-paused">Your card is paused while money is set aside. It switches back on by itself when your savings open.</p> : null}
      {problem ? <Notice e={problem} /> : null}
      {early && open && !breaking ? <Btn tone="plain" onClick={() => { setBreaking(true); setProblem(null); }} data-testid="savings-early">Open early for a fee</Btn> : null}
      {early && open && breaking ? (
        <form onSubmit={(e) => { void openEarly(e); }} className="flex flex-col gap-4 rounded-2xl bg-muted p-4" data-testid="savings-early-form">
          <p className="text-[14.5px] leading-snug text-foreground">Opening before {day(g.release_on) || g.release_on} costs <b>{naira(early.fee)}</b>. <b>{naira(early.get)}</b> goes back to your balance to spend.</p>
          {!canPay ? <p className="text-[14px] text-muted-foreground">Payments aren't open on this page.</p>
            : hasPin ? <><PinDots value={breakPin} onChange={setBreakPin} autoFocus wrong={Boolean(problem && /PIN/.test(problem.title))} /><Btn type="submit" tone="danger" busy={busy === "break"} disabled={breakPin.length !== 4} data-testid="savings-early-confirm">Pay {naira(early.fee)} and open</Btn></>
            : <Btn onClick={onPin}>Set my PIN first</Btn>}
          <Btn tone="plain" onClick={() => { setBreaking(false); setBreakPin(""); }}>Keep it locked</Btn>
        </form>
      ) : null}
      {mayRelease(g, today) && !g.breaking ? <Btn tone={Number(g.saved) > 0 ? "brand" : "danger"} busy={busy === "savings.release"} onClick={() => { void run("savings.release", "That didn't go through", (r) => { if (Number(g.saved) > 0) setDone({ title: `${naira(r.amount ?? g.saved, 0)} is yours to spend`, body: `${g.name} has opened.` }); }); }} data-testid="savings-release">{Number(g.saved) > 0 ? "Open this goal" : "Remove this goal"}</Btn> : null}
      {practice && open && Number(g.saved) > 0 ? <Btn tone="soft" busy={busy === "savings.skip"} onClick={() => { void run("savings.skip", "Nothing to skip to"); }} data-testid="savings-skip">Practice: skip to the day it opens</Btn> : null}
      {children}
    </div>
  );
}
