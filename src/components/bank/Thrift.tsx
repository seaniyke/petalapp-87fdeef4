import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, HandCoins, Plus, Ticket, Users } from "lucide-react";
import { FREQUENCIES, FREQUENCY_WORDS, nextUp, potOf, type Frequency, type RoundState, type ThriftGroup, type ThriftRound } from "@/lib/quarter-thrift";
import type { Explained } from "@/server/rails/insights";
import { Btn, CopyButton, Empty, Field, Group, Lines, Notice, PinDots, Row, Segmented, Sheet, Success, day, digits, lost, naira, useAct, useBank } from "@/components/bank/kit";
import { WindowPager, useWindow } from "@/components/Pager";

const STATE: Record<RoundState, string> = { yours: "Your turn", paid: "Paid", processing: "Being processed", due: "Pay now", upcoming: "Coming up" };
const every = (g: ThriftGroup) => `${naira(g.amount, 0)} ${FREQUENCY_WORDS[g.frequency].every}`;

/** The one line under "Thrift" on the home screen: what needs paying, else whose turn, else an invitation. */
function pitch(groups: ThriftGroup[]): string {
  for (const kind of ["due", "processing", "yours", "upcoming"] as const) {
    const hit = groups.map((g) => ({ g, n: nextUp(g) })).find((x) => x.n.kind === kind);
    if (!hit?.n.round) continue;
    if (kind === "due") return `${naira(hit.g.amount, 0)} to pay in ${hit.g.name}`;
    if (kind === "processing") return `Your payment in ${hit.g.name} is being processed`;
    if (kind === "yours") return `It's your turn in ${hit.g.name}`;
    return hit.n.round.yours ? `Your turn opens ${day(hit.n.round.due)} in ${hit.g.name}` : `Next payment ${day(hit.n.round.due)} in ${hit.g.name}`;
  }
  return groups.length ? "Waiting for your group to start" : "Save together and take turns";
}

type View = { at: "list" } | { at: "create" } | { at: "join" } | { at: "group"; id: string } | { at: "round"; id: string; round: number };
type Problem = Explained | null;
const asProblem = (r: any, title: string): Explained => (r?.explained ? (r.explained as Explained) : { title, body: "Nothing was changed. Please try again in a moment.", nothingMoved: true, actions: [] });

/** The customer's groups: `undefined` while they are being read, `null` when the business does not offer thrift. */
function useThrift(stamp: unknown) {
  const act = useAct();
  const [groups, setGroups] = useState<ThriftGroup[] | null | undefined>(undefined);
  const run = useRef(0);
  const reload = useCallback(() => {
    const id = ++run.current;
    return act("thrift.home").then((d) => { if (id === run.current) setGroups(d?.ok && Array.isArray(d.groups) ? (d.groups as ThriftGroup[]) : null); }, () => { if (id === run.current) setGroups((was) => was ?? null); });
  }, [act]);
  useEffect(() => { void reload(); }, [reload, stamp]);
  return { groups, reload };
}

/** Thrift on the home screen with its own sheet. Shows nothing when the business does not offer it. */
export function Thrift({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { groups, reload } = useThrift(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  if (!groups) return null;
  const due = groups.some((g) => nextUp(g).kind === "due");
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="qb-press qb-reward qb-rise rounded-[22px]!" style={{ animationDelay: "80ms" }} data-ready={due ? "true" : undefined} data-testid="thrift-card">
        <span className="qb-ico"><Users className="h-[22px] w-[22px]" /></span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-[15px] font-bold text-foreground">Thrift</span>
          <span className="block truncate text-[13.5px] text-muted-foreground">{pitch(groups)}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
      </button>
      <ThriftSheet open={open} onClose={() => setOpen(false)} view={view} setView={setView} groups={groups} reload={reload} onMoved={onMoved} />
    </>
  );
}

/** The one thing to show first across every group: what to pay, then a payment in flight, a turn, the next date. */
function first(groups: ThriftGroup[]): { g: ThriftGroup; n: ReturnType<typeof nextUp> } | null {
  const all = groups.map((g) => ({ g, n: nextUp(g) }));
  for (const kind of ["due", "processing", "yours", "upcoming", "waiting", "done"] as const) { const hit = all.find((x) => x.n.kind === kind); if (hit) return hit; }
  return null;
}

/**
 * The home screen of a thrift product: what needs doing now, then the customer's groups, on the page itself.
 * The same sheets as everywhere else do the work, so every rule stays in one place.
 */
export function ThriftLead({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { groups, reload } = useThrift(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  const list = useWindow(groups ?? []);
  const show = (to: View) => { setView(to); setOpen(true); };
  // Until the groups are known the panel holds its place with no words, so nothing is shown and then swapped.
  if (groups === undefined) return <section aria-busy="true" aria-label="Thrift" className="qb-hero qb-rise min-h-[188px]" data-testid="thrift-lead" />;
  if (groups === null) return null;
  const top = first(groups), g = top?.g, n = top?.n, r = n?.round, others = g ? g.members.length - 1 : 0;
  const say: { eyebrow: string; figure: string; line: string; action: string; to: View } =
    !g || !n ? { eyebrow: "Thrift", figure: "Save together", line: "Everyone pays the same amount on a schedule, and each person takes a turn receiving it.", action: "Start a group", to: { at: "create" } }
    : n.kind === "due" && r ? { eyebrow: "To pay now", figure: naira(g.amount, 0), line: `To ${r.to.replace(/\.$/, "")} · ${g.name} · Round ${r.round}`, action: "Pay now", to: { at: "round", id: g.id, round: r.round } }
    : n.kind === "processing" ? { eyebrow: "Being processed", figure: naira(g.amount, 0), line: `Your payment in ${g.name}. Nothing more to do.`, action: "Open group", to: { at: "group", id: g.id } }
    : n.kind === "yours" && r ? { eyebrow: "Your turn", figure: naira(potOf(g), 0), line: `${r.paid} of ${others} have paid you · ${g.name}`, action: "See who has paid", to: { at: "round", id: g.id, round: r.round } }
    : n.kind === "upcoming" && r ? { eyebrow: r.yours ? "Your turn opens" : "Next payment", figure: day(r.due), line: r.yours ? `You receive ${naira(potOf(g), 0)} · ${g.name}` : `${naira(g.amount, 0)} to ${r.to.replace(/\.$/, "")} · ${g.name}`, action: "Open group", to: { at: "group", id: g.id } }
    : n.kind === "waiting" ? { eyebrow: "Not started yet", figure: g.name, line: `${g.members.length} of ${g.slots} people have joined · ${every(g)}`, action: g.mine ? "Invite or start" : "Open group", to: { at: "group", id: g.id } }
    : { eyebrow: "All rounds done", figure: g.name, line: "Start a new group whenever you like.", action: "Start a group", to: { at: "create" } };
  return (
    <>
      <section aria-label="Thrift" className="qb-hero qb-rise" data-testid="thrift-lead" data-kind={n?.kind ?? "none"}>
        <p className="text-[14px] font-semibold opacity-75">{say.eyebrow}</p>
        <p className={`mt-2.5 text-balance font-extrabold leading-[1.05] tracking-[-0.045em] ${say.figure.length > 14 ? "text-[30px]" : "text-[40px]"}`} data-testid="thrift-lead-figure">{say.figure}</p>
        <p className="mt-2.5 text-[14.5px] leading-snug opacity-90">{say.line}</p>
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
          <button type="button" onClick={() => show(say.to)} className="qb-press qb-hero-cta" data-testid="thrift-lead-action">{say.action}</button>
          {groups.length === 0 ? <button type="button" onClick={() => show({ at: "join" })} className="qb-press qb-hero-cta" data-tone="quiet"><Ticket className="h-4 w-4" /> Join</button> : null}
        </div>
      </section>
      {groups.length ? (
        <div className="qb-rise flex flex-col gap-3" style={{ animationDelay: "60ms" }}>
          <Group title="Your groups">
            {list.slice.map((x) => <GroupRow key={x.id} g={x} onOpen={() => show({ at: "group", id: x.id })} />)}
            <WindowPager of={list} label="Group pages" className="px-4 py-2.5" />
          </Group>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => show({ at: "create" })} className="qb-press qb-act" data-testid="thrift-create"><Plus className="h-5 w-5" strokeWidth={2.4} />New group</button>
            <button type="button" onClick={() => show({ at: "join" })} className="qb-press qb-act"><Ticket className="h-5 w-5" strokeWidth={2.2} />Join with code</button>
          </div>
        </div>
      ) : null}
      <ThriftSheet open={open} onClose={() => setOpen(false)} view={view} setView={setView} groups={groups} reload={reload} onMoved={onMoved} />
    </>
  );
}

function ThriftSheet({ open, onClose, view, setView, groups, reload, onMoved }: { open: boolean; onClose: () => void; view: View; setView: (v: View) => void; groups: ThriftGroup[]; reload: () => Promise<unknown>; onMoved: () => void }) {
  const group = view.at === "group" || view.at === "round" ? groups.find((g) => g.id === view.id) ?? null : null;
  const round = view.at === "round" && group ? group.rounds.find((r) => r.round === view.round) ?? null : null;
  const title = view.at === "create" ? "Start a group" : view.at === "join" ? "Join a group" : round ? `Round ${round.round}` : group ? group.name : "Thrift";
  const back = (to: View, label: string) => <Btn tone="plain" onClick={() => setView(to)}>{label}</Btn>;
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {view.at === "create" ? <CreateForm onDone={async (id) => { await reload(); setView({ at: "group", id }); }}>{back({ at: "list" }, "Back")}</CreateForm>
        : view.at === "join" ? <JoinForm onDone={async (id) => { await reload(); setView({ at: "group", id }); }}>{back({ at: "list" }, "Back")}</JoinForm>
        : round && group ? <RoundPay group={group} round={round} onPaid={async () => { await reload(); onMoved(); }}>{back({ at: "group", id: group.id }, `Back to ${group.name}`)}</RoundPay>
        : group ? <GroupDetail group={group} reload={reload} onMoved={onMoved} onRound={(n) => setView({ at: "round", id: group.id, round: n })} onGone={() => setView({ at: "list" })}>{back({ at: "list" }, "All groups")}</GroupDetail>
        : <GroupList groups={groups} onOpen={(id) => setView({ at: "group", id })} onCreate={() => setView({ at: "create" })} onJoin={() => setView({ at: "join" })} />}
    </Sheet>
  );
}

function GroupRow({ g, onOpen }: { g: ThriftGroup; onOpen: () => void }) {
  const n = nextUp(g);
  return <Row icon={<Users className="h-5 w-5" />} title={g.name} sub={`${every(g)} · ${g.members.length} ${g.members.length === 1 ? "person" : "people"}`} chevron onClick={onOpen}
    right={<span className="qb-chip" data-testid="thrift-state">{g.status === "open" ? "Not started" : n.kind === "due" ? "Pay now" : n.kind === "processing" ? "Processing" : n.kind === "yours" ? "Your turn" : n.kind === "done" ? "Finished" : "Up to date"}</span>} />;
}

function GroupList({ groups, onOpen, onCreate, onJoin }: { groups: ThriftGroup[]; onOpen: (id: string) => void; onCreate: () => void; onJoin: () => void }) {
  const list = useWindow(groups);
  return (
    <div className="flex flex-col gap-5">
      {groups.length ? (
        <Group title="Your groups">
          {list.slice.map((g) => <GroupRow key={g.id} g={g} onOpen={() => onOpen(g.id)} />)}
          <WindowPager of={list} label="Group pages" className="px-4 py-2.5" />
        </Group>
      ) : (
        <Empty icon={<Users className="h-6 w-6" />} title="Save together" body="Everyone in a group pays the same amount on a schedule, and each person takes a turn receiving it. Each payment goes straight to the person whose turn it is." />
      )}
      <div className="flex flex-col gap-2.5">
        <Btn onClick={onCreate} data-testid="thrift-create"><Plus className="h-4 w-4" /> Start a group</Btn>
        <Btn tone="soft" onClick={onJoin}><Ticket className="h-4 w-4" /> Join with a code</Btn>
      </div>
    </div>
  );
}

function CreateForm({ onDone, children }: { onDone: (id: string) => Promise<void>; children: React.ReactNode }) {
  const act = useAct();
  const [name, setName] = useState(""), [amount, setAmount] = useState(""), [frequency, setFrequency] = useState<Frequency>("weekly"), [slots, setSlots] = useState("5"), [order, setOrder] = useState<"joined" | "random">("joined");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<Problem>(null);
  const people = Number(slots) || 0, each = Number(amount) || 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("thrift.create", { name: name.trim(), amount, frequency, slots: people, order });
      if (r?.ok && r.id) await onDone(String(r.id)); else setProblem(asProblem(r, "The group wasn't made"));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check your groups before trying again.", nothingMoved: true, actions: [] }); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-4">
      <Field label="Group name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Family circle" autoFocus />
      <Field label="Each person pays" lead="₦" inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value, 7))} placeholder="5000" />
      <Segmented label="How often" value={frequency} onChange={setFrequency} options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_WORDS[f].label }))} />
      <Field label="How many people" inputMode="numeric" value={slots} onChange={(e) => setSlots(digits(e.target.value, 2))} hint="2 to 30, counting you" />
      <Segmented label="Order of turns" value={order} onChange={setOrder} options={[{ value: "joined", label: "As people join" }, { value: "random", label: "Shuffled" }]} />
      {each >= 100 && people >= 2 ? <p className="rounded-2xl bg-muted p-4 text-[14px] leading-snug text-muted-foreground" data-testid="thrift-pot">Each person receives <b className="text-foreground">{naira(each * (people - 1), 0)}</b> on their turn, over {people} rounds.</p> : null}
      {problem ? <Notice e={problem} /> : null}
      <Btn type="submit" busy={busy} disabled={name.trim().length < 2 || each < 100 || people < 2 || people > 30}>Make the group</Btn>
      {children}
    </form>
  );
}

function JoinForm({ onDone, children }: { onDone: (id: string) => Promise<void>; children: React.ReactNode }) {
  const act = useAct();
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState<Problem>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("thrift.join", { code });
      if (r?.ok && r.id) await onDone(String(r.id)); else setProblem(asProblem(r, "You weren't added"));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check your groups before trying again.", nothingMoved: true, actions: [] }); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-4">
      <p className="text-[15px] leading-snug text-muted-foreground">Enter the code from the person who started the group. Only join a group of people you know.</p>
      <Field label="Group code" value={code} autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={7} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase())} autoFocus />
      {problem ? <Notice e={problem} /> : null}
      <Btn type="submit" busy={busy} disabled={code.length !== 7}>Join</Btn>
      {children}
    </form>
  );
}

function GroupDetail({ group: g, reload, onMoved, onRound, onGone, children }: { group: ThriftGroup; reload: () => Promise<unknown>; onMoved: () => void; onRound: (n: number) => void; onGone: () => void; children: React.ReactNode }) {
  const act = useAct(), { practice } = useBank();
  const members = useWindow(g.members), rounds = useWindow(g.rounds);
  const [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<Problem>(null);
  const run = async (action: string, input: Record<string, unknown>, failed: string, after?: (r: any) => void) => {
    if (busy) return;
    setBusy(action); setProblem(null);
    try {
      const r = await act(action, { group: g.id, ...input });
      if (r?.ok) { after?.(r); await reload(); onMoved(); } else setProblem(asProblem(r, failed));
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check the group again in a moment.", nothingMoved: true, actions: [] }); }
    finally { setBusy(null); }
  };
  const n = nextUp(g), others = g.members.length - 1;
  const share = async () => {
    const text = `Join my thrift group "${g.name}": ${every(g)}. Use the code ${g.code} in the app.`;
    try { if (typeof navigator.share === "function") await navigator.share({ text }); else await navigator.clipboard.writeText(text); } catch { /* the share sheet was closed */ }
  };
  return (
    <div className="flex flex-col gap-5">
      <Lines rows={[["Each person pays", every(g)], ["On your turn you receive", naira(g.status === "open" ? Number(g.amount) * (g.slots - 1) : potOf(g), 0)], ["People", g.status === "open" ? `${g.members.length} of ${g.slots}` : String(g.members.length)], ...(Number(g.fee ?? 0) > 0 ? [["Fee on each payment", naira(g.fee)] as [string, string]] : [])]} />
      {g.status === "open" ? (
        <>
          {g.code ? (
            <section aria-label="Group code" className="rounded-2xl bg-muted p-4">
              <p className="text-[13px] font-semibold text-muted-foreground">Share this code with people you know</p>
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <span className="font-display text-[28px] font-extrabold tracking-[0.12em] text-foreground" data-testid="thrift-code">{g.code}</span>
                <CopyButton text={g.code} />
              </div>
              <Btn tone="soft" className="mt-3 bg-card" onClick={() => { void share(); }}>Share invite</Btn>
              {practice ? <p className="mt-3 text-[13px] leading-snug text-muted-foreground">In practice mode, sample members have joined for you.</p> : null}
            </section>
          ) : null}
          <Group title="Members">
            {members.slice.map((m) => <Row key={m.id} icon={<Users className="h-5 w-5" />} title={m.me ? `${m.name} (you)` : m.name} sub={m.owner ? "Started the group" : "Member"}
              right={g.mine && !m.me && !practice ? <button type="button" className="qb-press rounded-lg px-2.5 py-1.5 text-[13px] font-bold text-destructive" onClick={() => { void run("thrift.leave", { member: m.id }, "They weren't removed"); }}>Remove</button> : undefined} />)}
            <WindowPager of={members} label="Member pages" className="px-4 py-2.5" />
          </Group>
          {problem ? <Notice e={problem} /> : null}
          {g.mine ? (
            <div className="flex flex-col gap-2.5">
              <Btn busy={busy === "thrift.start"} disabled={g.members.length < 2} onClick={() => { void run("thrift.start", {}, "The group didn't start"); }} data-testid="thrift-start">Start the group</Btn>
              <p className="text-center text-[13px] leading-snug text-muted-foreground">{g.members.length < 2 ? "Start once someone has joined." : `The first round is today. After it starts, nobody can join or leave.`}</p>
              <Btn tone="danger" busy={busy === "thrift.leave"} onClick={() => { void run("thrift.leave", {}, "The group wasn't closed", onGone); }}>Close this group</Btn>
            </div>
          ) : <Btn tone="soft" busy={busy === "thrift.leave"} onClick={() => { void run("thrift.leave", {}, "You're still in the group", onGone); }}>Leave this group</Btn>}
        </>
      ) : (
        <>
          <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground" data-testid="thrift-next">
            {n.kind === "due" && n.round ? `Round ${n.round.round} is open: pay ${naira(g.amount, 0)} to ${n.round.to.replace(/\.$/, "")}.`
              : n.kind === "processing" ? "Your payment is being processed. Nothing more to do."
              : n.kind === "yours" && n.round ? `It's your turn. ${n.round.paid} of ${others} have paid you so far; each payment goes straight to your balance.`
              : n.kind === "upcoming" && n.round ? (n.round.yours ? `You're up to date. Your turn opens ${day(n.round.due)}.` : `You're up to date. Round ${n.round.round} opens ${day(n.round.due)}.`)
              : "Every round is done. Start a new group whenever you like."}
          </p>
          <Group title="Rounds">
            {rounds.slice.map((r) => <Row key={r.round} icon={<HandCoins className="h-5 w-5" />} title={`Round ${r.round} · ${r.yours ? "You" : r.to}`} sub={`${day(r.due)} · ${r.paid} of ${others} paid`} chevron onClick={() => onRound(r.round)}
              right={<span className="qb-chip" data-state={r.state === "yours" && !r.open ? "upcoming" : r.state}>{r.state === "yours" && !r.open ? STATE.upcoming : STATE[r.state]}</span>} tone={r.state === "due" ? "brand" : "plain"} />)}
            <WindowPager of={rounds} label="Round pages" className="px-4 py-2.5" />
          </Group>
          {problem ? <Notice e={problem} /> : null}
          {practice && n.kind !== "done" && n.kind !== "due" ? <Btn tone="soft" busy={busy === "thrift.skip"} onClick={() => { void run("thrift.skip", {}, "Nothing to skip to"); }} data-testid="thrift-skip">Practice: skip to the next round</Btn> : null}
        </>
      )}
      {children}
    </div>
  );
}

function RoundPay({ group: g, round: r, onPaid, children }: { group: ThriftGroup; round: ThriftRound; onPaid: () => Promise<void>; children: React.ReactNode }) {
  const act = useAct(), { canPay, hasPin, onPin } = useBank();
  const [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState<Problem>(null), [done, setDone] = useState<"paid" | "processing" | null>(null);
  const others = g.members.length - 1, fee = Number(g.fee ?? 0);
  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || pin.length !== 4) return;
    setBusy(true); setProblem(null);
    try {
      const res = await act("thrift.pay", { group: g.id, round: r.round, pin });
      if (res?.ok) { setDone(res.status === "paid" ? "paid" : "processing"); await onPaid(); } else { setPin(""); setProblem(asProblem(res, "That didn't go through")); }
    } catch { setProblem(lost); }
    finally { setBusy(false); }
  };
  if (done) return <Success title={done === "paid" ? `${naira(g.amount, 0)} paid to ${r.to}` : "Your payment is being processed"} body={done === "paid" ? `Round ${r.round} of ${g.name} is done for you.` : "It will show as paid here once it lands. There is nothing more to do, and please don't pay it again."} onDone={() => setDone(null)} />;
  return (
    <div className="flex flex-col gap-5">
      <Lines rows={[["Goes to", r.yours ? "You" : r.to], ["Opens", day(r.due) || r.due], ["Amount", naira(g.amount, 0)], ...(fee > 0 && !r.yours ? [["Fee", naira(fee)] as [string, string]] : []), ["Paid so far", `${r.paid} of ${others}`]]} />
      {r.state === "due" ? (
        <form onSubmit={(e) => { void pay(e); }} className="flex flex-col gap-4">
          {!canPay ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Payments aren't open on this page.</p>
            : hasPin ? <><PinDots value={pin} onChange={setPin} autoFocus wrong={Boolean(problem && /PIN/.test(problem.title))} /><Btn type="submit" busy={busy} disabled={pin.length !== 4} data-testid="thrift-pay">Pay {naira(Number(g.amount) + fee, fee > 0 ? 2 : 0)}</Btn></>
            : <Btn onClick={onPin}>Set my PIN first</Btn>}
          {problem ? <Notice e={problem} /> : null}
        </form>
      ) : (
        <p className="rounded-2xl bg-muted p-4 text-[14.5px] leading-snug text-foreground">
          {r.state === "paid" ? "You've paid this round."
            : r.state === "processing" ? "Your payment for this round is being processed. Please don't pay it again."
            : r.state === "yours" ? (r.open ? `This is your turn. The others pay you ${naira(g.amount, 0)} each, straight to your balance.` : `This is your turn. It opens ${day(r.due)}, and the others then pay you ${naira(g.amount, 0)} each.`)
            : `This round opens ${day(r.due)}.`}
        </p>
      )}
      {children}
    </div>
  );
}
