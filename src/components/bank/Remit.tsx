import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Globe, Plus } from "lucide-react";
import { REMIT_DAYS, type RemitRequest } from "@/lib/quarter-remit";
import type { Explained } from "@/server/rails/insights";
import { Btn, CopyButton, Empty, Field, Group, Lines, Notice, Row, Sheet, day, dollars, money, naira, newKey, useAct, useBank } from "@/components/bank/kit";
import { WindowPager, useWindow } from "@/components/Pager";

const CHIP: Record<RemitRequest["state"], string> = { waiting: "Waiting", processing: "Processing", paid: "Paid", held: "Arrived", ended: "Ended" };
const who = (r: RemitRequest) => r.from || "Anyone with the link";
const what = (r: RemitRequest) => (r.received ? dollars(r.received) : r.amount ? dollars(r.amount) : "Any amount");
type View = { at: "list" } | { at: "create" } | { at: "one"; id: string };

/** The customer's requests: `undefined` while they are being read, `null` when the business does not offer this. */
function useRemit(stamp: unknown) {
  const act = useAct();
  const [list, setList] = useState<RemitRequest[] | null | undefined>(undefined);
  const run = useRef(0);
  const reload = useCallback(() => {
    const id = ++run.current;
    return act("remit.home").then((d) => { if (id === run.current) setList(d?.ok && Array.isArray(d.requests) ? (d.requests as RemitRequest[]) : null); }, () => { if (id === run.current) setList((was) => was ?? null); });
  }, [act]);
  useEffect(() => { void reload(); }, [reload, stamp]);
  // Money in flight is looked at again by itself, so the screen moves on without a tap.
  const moving = Boolean(list?.some((r) => r.state === "waiting" || r.state === "processing"));
  useEffect(() => {
    if (!moving) return;
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 25_000);
    return () => window.clearInterval(t);
  }, [moving, reload]);
  return { list, reload };
}

/**
 * The home screen of a remittance product: money on its way first, then the customer's links, on the page
 * itself. Someone at home makes a link, shares it, and whoever is abroad pays it; the naira lands in this
 * customer's own bank account.
 */
export function RemitLead({ stamp, onMoved }: { stamp: unknown; onMoved: () => void }) {
  const { list, reload } = useRemit(stamp);
  const [open, setOpen] = useState(false), [view, setView] = useState<View>({ at: "list" });
  const rows = useWindow(list ?? []);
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
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
          <button type="button" onClick={() => show(say.to)} className="qb-press qb-hero-cta" data-testid="remit-lead-action">{say.action}</button>
          {top ? <button type="button" onClick={() => show({ at: "create" })} className="qb-press qb-hero-cta" data-tone="quiet" data-testid="remit-new"><Plus className="h-4 w-4" /> New</button> : null}
        </div>
      </section>
      {list.length ? (
        <div className="qb-rise" style={{ animationDelay: "60ms" }}>
          <Group title="Your links">
            {rows.slice.map((r) => <RequestRow key={r.id} r={r} onOpen={() => show({ at: "one", id: r.id })} />)}
            <WindowPager of={rows} label="Link pages" className="px-4 py-2.5" />
          </Group>
        </div>
      ) : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={view.at === "create" ? "New link" : view.at === "one" ? "Money from abroad" : "Your links"}>
        {view.at === "create" ? <CreateForm onDone={async (id) => { await reload(); setView({ at: "one", id }); }} />
          : view.at === "one" ? <One r={list.find((x) => x.id === view.id) ?? null} reload={reload} onMoved={onMoved} onNew={() => setView({ at: "create" })} />
          : <Empty icon={<Globe className="h-6 w-6" />} title="Get paid from anywhere" body="Make a link and share it with whoever is sending you money."><Btn onClick={() => setView({ at: "create" })}>Make a link</Btn></Empty>}
      </Sheet>
    </>
  );
}

function RequestRow({ r, onOpen }: { r: RemitRequest; onOpen: () => void }) {
  return <Row icon={<Globe className="h-5 w-5" />} title={what(r)} sub={`${who(r)} · ${day(r.created_at)}`} chevron onClick={onOpen} right={<span className="qb-chip" data-state={r.state === "paid" ? "paid" : r.state === "ended" ? "upcoming" : "processing"} data-testid="remit-state">{CHIP[r.state]}</span>} />;
}

function CreateForm({ onDone }: { onDone: (id: string) => Promise<void> }) {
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
      <p className="text-[15px] leading-snug text-muted-foreground">The person abroad opens your link and pays in dollars by card, bank or wallet. It is paid into your account here in naira.</p>
      <Field label="Amount in dollars (optional)" lead="$" inputMode="decimal" value={amount} onChange={(e) => setAmount(money(e.target.value, 8))} placeholder="100" hint={fine ? "Leave empty to let them choose. From $10." : "Use an amount between $10 and $10,000."} />
      <Field label="Who is sending it (optional)" value={from} maxLength={60} onChange={(e) => setFrom(e.target.value)} placeholder="Uncle Emeka" />
      <Field label="What it is for (optional)" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder="School fees" hint="They see this on the link." />
      {problem ? <Notice e={problem} /> : null}
      <Btn type="submit" busy={busy} disabled={!fine} data-testid="remit-make">Make my link</Btn>
      <p className="text-center text-[13px] leading-snug text-muted-foreground">A link stays open for {REMIT_DAYS} days and takes one payment.</p>
    </form>
  );
}

const TRACK = ["Link shared", "Dollars arrived", "On its way to your bank", "In your account"];
function One({ r, reload, onMoved, onNew }: { r: RemitRequest | null; reload: () => Promise<unknown>; onMoved: () => void; onNew: () => void }) {
  const act = useAct(), { practice } = useBank();
  const [busy, setBusy] = useState(false);
  if (!r) return <Empty icon={<Globe className="h-6 w-6" />} title="That link isn't here" body="It may have ended."><Btn onClick={onNew}>Make a link</Btn></Empty>;
  const share = async () => {
    if (!r.link) return;
    const text = `Send me ${r.amount ? dollars(r.amount) : "money"} here: ${r.link}`;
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
          <p className="text-[13px] font-semibold text-muted-foreground">Share this link with the person sending you money</p>
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <span className="truncate text-[15px] font-semibold text-foreground" data-testid="remit-link">{r.link.replace(/^https?:\/\//, "")}</span>
            <CopyButton text={r.link} />
          </div>
          <Btn className="mt-3" onClick={() => { void share(); }} data-testid="remit-share">Share link</Btn>
        </section>
      ) : null}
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
