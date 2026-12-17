import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUp, ArrowUpRight, Bitcoin, CreditCard, DollarSign, House, KeyRound, Lightbulb, LogOut, Mic, Plus, ShieldCheck, Smartphone, Tv, UserRound, Wifi, X, Zap } from "lucide-react";
import { startHostedUpgrade } from "@/lib/embed-session.functions";
import { bankSignOut, bankStartUpgrade, hostedAsk } from "@/lib/bank.functions";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import { CryptoTab, DollarsTab } from "@/components/bank/Assets";
import { CardsTab } from "@/components/bank/Cards";
import { BillSheet, PinSheet, SendSheet, type BillKind, type Prefill } from "@/components/bank/Pay";
import { heardText, speechListener, type Listener } from "@/lib/speech";
import { actionNames, type Detail, type GuideRequest, type Status } from "@/lib/guide-bridge";
import { useGuideBridge } from "@/lib/use-guide-bridge";
import { BankProvider, Btn, CopyButton, CountUp, Group, Row, Sheet, brandStyle, cx, day, naira } from "@/components/bank/kit";

export type BankTab = "home" | "cards" | "crypto" | "dollars" | "me";
const UNLOCKS: Record<string, string> = { bank_account: "Bank account", bill_payments: "Bills and airtime", bank_transfer: "Transfers", ngn_card: "Naira card", crypto: "Crypto", usd_account: "Dollar account", usd_card: "Dollar card" };
const NEEDS: Record<string, string> = { bvn_or_nin: "your BVN or NIN", id_document_and_selfie: "a photo of your ID and a short selfie", proof_of_address: "a recent utility bill or bank statement" };
const UPGRADE_ERRORS: Record<string, string> = {
  expired: "This page has expired. Open it again.", not_allowed: "Upgrades aren't available from this page. Go back to the app to continue.", nothing_to_do: "There's nothing to upgrade right now.",
  in_review: "Your last check is with our team. You'll be told as soon as it's decided.", too_many_attempts: "You've started several checks today. Please try again tomorrow.", unavailable: "We couldn't start the check. Please try again in a moment.",
};
/** How long the page keeps looking for a result after the person comes back from a check. */
const WAIT_MS = 90_000;
type Panel = { kind: "send" | "pin" | "add" | "ask" } | { kind: "bill"; bill: BillKind } | null;

/**
 * A customer's bank. `token` is the session link's secret; null when the customer signed in themselves on a
 * business's banking address (`slug` names it on Quarter's own address). `tab` lives in the page address.
 */
export function HostedWallet({ token, slug, wallet, returned, tab, onTab }: { token: string | null; slug?: string; wallet: Wallet; returned: boolean; tab?: string | undefined; onTab?: (t: BankTab) => void }) {
  const router = useRouter();
  const start = useServerFn(startHostedUpgrade), startOwn = useServerFn(bankStartUpgrade), signOut = useServerFn(bankSignOut);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [prefill, setPrefill] = useState<Prefill>({});
  const [local, setLocal] = useState<BankTab>("home");
  const pay = wallet.payments;

  const tabs = useMemo(() => ([
    { id: "home" as const, label: "Home", icon: House, on: true },
    { id: "cards" as const, label: "Cards", icon: CreditCard, on: wallet.cards !== undefined },
    { id: "crypto" as const, label: "Crypto", icon: Bitcoin, on: wallet.sections.crypto },
    { id: "dollars" as const, label: "Dollars", icon: DollarSign, on: wallet.sections.dollars },
    { id: "me" as const, label: "Me", icon: UserRound, on: true },
  ]).filter((t) => t.on), [wallet.cards, wallet.sections.crypto, wallet.sections.dollars]);
  const wanted = onTab ? tab : local;
  const current: BankTab = tabs.find((t) => t.id === wanted)?.id ?? "home";
  const go = (t: BankTab) => { if (onTab) onTab(t); else setLocal(t); window.scrollTo({ top: 0 }); };
  const waiting = returned && wallet.upgrade.state === "in_progress" && !gaveUp;

  // Back from the check: keep looking for the result for a while.
  useEffect(() => {
    if (!waiting) return;
    const tick = window.setInterval(() => { void router.invalidate(); }, 3000);
    const stop = window.setTimeout(() => setGaveUp(true), WAIT_MS);
    return () => { window.clearInterval(tick); window.clearTimeout(stop); };
  }, [waiting, router]);

  // The partner's own Custard AI agent, loaded only in the browser and removed when the page goes.
  const agent = wallet.support?.agent ?? null;
  useEffect(() => {
    if (!agent) return;
    const s = document.createElement("script");
    s.src = `https://custardai.dev/widget.js?agent=${encodeURIComponent(agent)}`;
    s.async = true;
    s.dataset["agent"] = agent;
    document.body.appendChild(s);
    return () => { s.remove(); };
  }, [agent]);

  // Someone who has just opened their account chooses their PIN before anything else.
  const firstPin = Boolean(pay?.first_pin);
  useEffect(() => { if (firstPin) setPanel({ kind: "pin" }); }, [firstPin]);

  const upgrade = useCallback(async () => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = token ? await start({ data: { token } }) : await startOwn({ data: slug ? { slug } : {} });
      if (r.url) { window.location.assign(r.url); return; }
      if (r.error) setProblem(UPGRADE_ERRORS[r.error] ?? UPGRADE_ERRORS["unavailable"]!);
      await router.invalidate();
    } catch { setProblem("We couldn't start the check. Check your connection and try again."); }
    setBusy(false);
  }, [busy, token, slug, start, startOwn, router]);

  const style = brandStyle(wallet.partner.color, wallet.partner.on_color);
  const [seq, setSeq] = useState(0);
  const open = (p: Panel, fill: Prefill = {}) => { setPrefill(fill); setSeq((n) => n + 1); setPanel(p); };
  const panelKey = panel === null ? null : panel.kind === "bill" ? `bill:${panel.bill}` : panel.kind;
  /** The form a guide asked for. News from any other form is not about its request. */
  const asked = useRef<string | null>(null);

  // The business's own Custard AI agent may ask this page to show a screen or fill in a form. It hears back what
  // really happened; it is never told who the customer is or what they hold, and it can never approve anything.
  const guide = useGuideBridge({
    surface: "bank", on: Boolean(agent),
    actions: actionNames("bank").filter((a) => a === "open_tab" || a === "start_upgrade" || Boolean(pay)),
    state: { tab: current, open: panel?.kind ?? null, tabs: tabs.map((t) => t.id), can_pay: Boolean(pay), has_pin: Boolean(pay?.has_pin), for_you: wallet.insights.map((i) => ({ id: i.id, tone: i.tone, action: i.action })) },
    run: (req: GuideRequest) => {
      const p = req.params;
      if (req.action === "open_tab") {
        const to = tabs.find((t) => t.id === p["tab"]);
        if (!to) return { status: "rejected", reason: "unavailable" };
        setPanel(null); go(to.id);
        return { status: "shown" };
      }
      // Shows where the check starts; only the customer's own tap starts one.
      if (req.action === "start_upgrade") { setPanel(null); go("me"); return { status: "shown" }; }
      if (req.action === "start_set_pin") { asked.current = "pin"; open({ kind: "pin" }); return { status: "prepared" }; }
      if (req.action === "prepare_transfer") {
        asked.current = "send";
        open({ kind: "send" }, { ...(p["amount"] ? { amount: p["amount"] } : {}), ...(p["account_number"] ? { account_number: p["account_number"] } : {}), ...(p["bank_name"] ? { bank_name: p["bank_name"] } : {}) });
        return { status: "prepared" };
      }
      if (req.action === "prepare_bill") {
        asked.current = `bill:${p["kind"]}`;
        open({ kind: "bill", bill: p["kind"] as BillKind }, { ...(p["amount"] ? { amount: p["amount"] } : {}), ...(p["phone"] ? { phone: p["phone"] } : {}), ...(p["network"] ? { network: p["network"] } : {}) });
        return { status: "prepared" };
      }
      return { status: "rejected", reason: "unknown_action" };
    },
  });
  // A form that closes, or gives way to another, ends whatever the guide had asked for.
  const { closed } = guide;
  const panelNow = useRef(panelKey); panelNow.current = panelKey;
  useEffect(() => { if (panelKey !== asked.current) { asked.current = null; closed(); } }, [panelKey, closed]);
  const tellGuide = guide.report;
  const report = useCallback((status: Status, detail?: Detail) => { if (asked.current !== null && panelNow.current === asked.current) tellGuide(status, detail); }, [tellGuide]);
  const bank = useMemo(() => ({
    style, scope: { ...(token ? { token } : {}), ...(slug ? { slug } : {}) }, canPay: Boolean(pay), hasPin: Boolean(pay?.has_pin),
    onUpgrade: () => { setPanel(null); setLocal("me"); onTab?.("me"); void upgrade(); }, onPin: () => setPanel({ kind: "pin" }), refresh: () => router.invalidate(), report,
    // The brand colours only change with the business.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [wallet.partner.color, wallet.partner.on_color, token, slug, pay?.has_pin, Boolean(pay), upgrade, router, report]);

  const act = (action: string) => {
    if (action === "upgrade") { go("me"); void upgrade(); }
    else if (action === "set_pin") open({ kind: "pin" });
    else if (action === "send") open({ kind: "send" });
    else if (action === "airtime") open({ kind: "bill", bill: "airtime" });
  };
  const name = wallet.first_name ?? "";
  const titles: Record<BankTab, string> = { home: name ? `Hello, ${name}` : "Your account", cards: "Cards", crypto: "Crypto", dollars: "Dollars", me: "Account" };

  return (
    <BankProvider value={bank}>
      <div className="qb min-h-dvh bg-background" style={style}>
        <main className="mx-auto w-full max-w-md px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
          <header className="sticky top-0 z-30 -mx-4 mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 bg-background/75 px-4 pb-3 pt-2 backdrop-blur-xl">
            <div className="min-w-0">
              {wallet.partner.name ? <p className="truncate text-[13px] font-semibold text-muted-foreground">{wallet.partner.name}</p> : null}
              <h1 key={current} className="qb-fade truncate text-[26px] font-extrabold leading-tight tracking-[-0.04em] text-foreground">{titles[current]}</h1>
            </div>
            {wallet.return_url ? <a href={wallet.return_url} className="qb-press shrink-0 rounded-xl bg-card px-4 py-2.5 text-[14px] font-bold text-foreground shadow-(--qb-shadow)">Back to app</a>
              : <button type="button" aria-label="Account" onClick={() => go("me")} className="qb-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-[16px] font-bold text-primary-foreground">{(name || wallet.partner.name || "A").charAt(0).toUpperCase()}</button>}
          </header>

          <div key={current} className="flex flex-col gap-5">
            {current === "home" ? <Home wallet={wallet} onOpen={open} onAct={act} /> : null}
            {current === "cards" ? <div className="qb-rise"><CardsTab holder={name || "Card holder"} /></div> : null}
            {current === "crypto" ? <div className="qb-rise"><CryptoTab /></div> : null}
            {current === "dollars" ? <div className="qb-rise"><DollarsTab /></div> : null}
            {current === "me" ? <Me wallet={wallet} waiting={waiting} busy={busy} problem={problem} onUpgrade={() => { void upgrade(); }} onPin={() => open({ kind: "pin" })} onSignOut={wallet.signed_in && !token ? () => { void signOut().then(() => router.invalidate(), () => router.invalidate()); } : null} /> : null}
            {token ? <p className="pt-2 text-center text-[11px] text-muted-foreground">Secured by Quarter</p> : null}
          </div>
        </main>

        {tabs.length > 2 ? (
          <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="qb-glass relative mx-auto grid w-full max-w-md rounded-[26px] border border-border/60 p-1.5 shadow-(--qb-shadow)" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
              <span aria-hidden="true" className="absolute inset-y-1.5 left-1.5 rounded-[20px] bg-primary/10 transition-transform duration-500 ease-[cubic-bezier(0.2,0.9,0.2,1)]" style={{ width: `calc((100% - 0.75rem) / ${tabs.length})`, transform: `translateX(${tabs.findIndex((t) => t.id === current) * 100}%)` }} />
              {tabs.map((t) => (
                <button key={t.id} type="button" aria-current={t.id === current ? "page" : undefined} onClick={() => go(t.id)} className={cx("qb-press relative z-10 flex h-14 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[11px] font-semibold transition-colors", t.id === current ? "text-primary" : "text-muted-foreground")}>
                  <t.icon className="h-[22px] w-[22px]" strokeWidth={t.id === current ? 2.4 : 1.9} />{t.label}
                </button>
              ))}
            </div>
          </nav>
        ) : null}

        {wallet.assistant && panel === null ? (
          <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.9rem+env(safe-area-inset-bottom))] z-40 px-4">
            <div className="mx-auto flex w-full max-w-md justify-end">
              <button type="button" onClick={() => open({ kind: "ask" })} className="qb-press qb-pop pointer-events-auto inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-4 text-[15px] font-bold text-background shadow-(--qb-shadow)"><Mic className="h-[18px] w-[18px]" />Talk to us</button>
            </div>
          </div>
        ) : null}

        <SendSheet open={panel?.kind === "send"} onClose={() => setPanel(null)} prefill={prefill} seq={seq} />
        <BillSheet kind={panel?.kind === "bill" ? panel.bill : null} onClose={() => setPanel(null)} prefill={prefill} seq={seq} />
        <PinSheet open={panel?.kind === "pin"} onClose={() => setPanel(null)} firstPin={firstPin} hint={pay?.email_hint ?? null} />
        <Sheet open={panel?.kind === "add"} onClose={() => setPanel(null)} title="Add money">
          {wallet.account?.account_number ? (
            <div className="flex flex-col gap-3">
              <p className="text-[15px] leading-snug text-muted-foreground">Send money to this account from any Nigerian bank or app. It arrives in your balance within moments.</p>
              {([["Account number", wallet.account.account_number], ["Bank", wallet.account.bank], ["Account name", wallet.account.account_name]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-muted px-4 py-3">
                  <div className="min-w-0"><p className="text-[12px] font-medium text-muted-foreground">{k}</p><p className="mt-0.5 truncate text-[17px] font-semibold tabular-nums text-foreground">{v}</p></div>
                  <CopyButton text={v!} />
                </div>
              ))}
            </div>
          ) : <p className="text-[15px] text-muted-foreground">Your account details can't be shown right now.</p>}
        </Sheet>
        {panel?.kind === "ask" ? <Assistant token={token} canPay={Boolean(pay)} onClose={() => setPanel(null)} onAction={(type, fill) => { if (type === "upgrade") { setPanel(null); go("me"); void upgrade(); } else if (type === "set_pin") open({ kind: "pin" }); else if (type === "send_money") open({ kind: "send" }, fill); else open({ kind: "bill", bill: "airtime" }, fill); }} /> : null}
      </div>
    </BankProvider>
  );
}

const TONE = { warn: "bg-[var(--qb-warn)]/15", good: "bg-[var(--qb-good)]/12", info: "bg-card" } as const;
const ACTION = { upgrade: "Upgrade now", set_pin: "Set my PIN", send: "Send money", airtime: "Buy airtime" } as const;

function Home({ wallet, onOpen, onAct }: { wallet: Wallet; onOpen: (p: Panel, fill?: Prefill) => void; onAct: (action: string) => void }) {
  const pay = wallet.payments, account = wallet.account;
  const quick: { label: string; icon: ReactNode; on: () => void }[] = pay ? [
    { label: "Send", icon: <ArrowUpRight className="h-5 w-5" />, on: () => onOpen({ kind: "send" }) },
    { label: "Add money", icon: <Plus className="h-5 w-5" />, on: () => onOpen({ kind: "add" }) },
    { label: "Airtime", icon: <Smartphone className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "airtime" }) },
    { label: "Data", icon: <Wifi className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "data" }) },
    { label: "TV", icon: <Tv className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "tv" }) },
    { label: "Electricity", icon: <Zap className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "power" }) },
  ] : [];
  return (
    <>
      {account !== undefined ? (
        <section aria-label="Balance" className="qb-card-face qb-rise relative overflow-hidden rounded-[28px] p-6 shadow-(--qb-shadow)">
          <p className="text-[15px] font-semibold opacity-80">Available balance</p>
          <p className="mt-2 text-[46px] font-extrabold leading-none tracking-[-0.055em]">
            {account ? <CountUp value={Number(account.balance)} format={(n) => naira(n)} /> : wallet.has_bank ? "—" : naira(0)}
          </p>
          {account?.account_number ? (
            <div className="mt-7 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium opacity-75">{account.bank}{account.account_name ? ` · ${account.account_name}` : ""}</p>
                <p className="mt-0.5 font-mono text-[17px] font-semibold tracking-[0.08em]">{account.account_number}</p>
              </div>
              <CopyNumber text={account.account_number} />
            </div>
          ) : <p className="mt-5 text-[14px] opacity-90">{!wallet.has_bank ? "Your bank account opens once your BVN or NIN is confirmed." : "Your balance can't be shown right now. Reopen this page to try again."}</p>}
        </section>
      ) : null}

      {quick.length ? (
        <section aria-label="Move money" className="qb-rise grid grid-cols-3 gap-2.5" style={{ animationDelay: "60ms" }}>
          {quick.map((q) => (
            <button key={q.label} type="button" onClick={q.on} className="qb-press flex flex-col items-center gap-2 rounded-[22px] bg-card py-4 text-[13px] font-semibold text-foreground shadow-(--qb-shadow)">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">{q.icon}</span>{q.label}
            </button>
          ))}
        </section>
      ) : null}

      {wallet.insights.length ? (
        <section aria-label="For you" className="qb-rise -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" style={{ animationDelay: "140ms" }}>
          {wallet.insights.map((i) => (
            <article key={i.id} className={cx("flex w-[82%] shrink-0 snap-center flex-col rounded-[22px] p-4 shadow-(--qb-shadow)", TONE[i.tone])}>
              <p className="flex items-center gap-2 text-[15px] font-bold text-foreground"><Lightbulb className="h-4 w-4 shrink-0" />{i.title}</p>
              <p className="mt-1.5 text-[14px] leading-snug text-muted-foreground">{i.body}</p>
              {i.action && (i.action !== "set_pin" || pay) ? <button type="button" onClick={() => onAct(i.action!)} className="qb-press mt-3 inline-flex h-10 w-fit items-center rounded-xl bg-foreground px-4 text-[14px] font-bold text-background">{ACTION[i.action]}</button> : null}
            </article>
          ))}
        </section>
      ) : null}

      {wallet.activity !== undefined ? (
        <div className="qb-rise" style={{ animationDelay: "180ms" }}>
          <Group title="Recent activity">
            {wallet.activity === null ? <p className="p-4 text-[14px] text-muted-foreground">Your activity can't be shown right now.</p>
              : wallet.activity.length === 0 ? <p className="p-4 text-[14px] text-muted-foreground">Nothing yet. Money you receive or send will appear here.</p>
              : wallet.activity.map((a, i) => (
                <Row key={i} icon={a.direction === "credit" ? <Plus className="h-5 w-5 text-[var(--qb-good)]" /> : <ArrowUpRight className="h-5 w-5" />} title={a.narration} sub={day(a.at)}
                  right={<span className={a.direction === "credit" ? "text-[var(--qb-good)]" : undefined}>{a.direction === "credit" ? "+" : "−"}{naira(a.amount)}</span>} />
              ))}
          </Group>
        </div>
      ) : null}
    </>
  );
}
function CopyNumber({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1800); }, () => undefined); }} className="qb-press shrink-0 rounded-xl bg-white/20 px-3.5 py-2 text-[13px] font-bold">{done ? "Copied" : "Copy"}</button>;
}

function Me({ wallet, waiting, busy, problem, onUpgrade, onPin, onSignOut }: { wallet: Wallet; waiting: boolean; busy: boolean; problem: string | null; onUpgrade: () => void; onPin: () => void; onSignOut: (() => void) | null }) {
  const level = wallet.level, up = wallet.upgrade, pay = wallet.payments;
  return (
    <>
      {level ? (
        <section aria-label="Account level" className="qb-rise rounded-[24px] bg-card p-5 shadow-(--qb-shadow)">
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Account level</p><p className="mt-1 text-[22px] font-bold text-foreground">Level {level.level} · {level.name}</p></div>
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><ShieldCheck className="h-6 w-6" /></span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-1.5" role="img" aria-label={`Level ${level.level} of 3`}>
            {[1, 2, 3].map((n) => <span key={n} className={cx("h-1.5 rounded-full transition-colors duration-500", n <= level.level ? "bg-primary" : "bg-muted")} />)}
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-muted p-3.5"><dt className="text-[12px] font-medium text-muted-foreground">Each transfer</dt><dd className="mt-0.5 text-[17px] font-bold tabular-nums text-foreground">{level.limits.single_transfer === null ? "No limit" : naira(level.limits.single_transfer, 0)}</dd></div>
            <div className="rounded-2xl bg-muted p-3.5"><dt className="text-[12px] font-medium text-muted-foreground">Each day</dt><dd className="mt-0.5 text-[17px] font-bold tabular-nums text-foreground">{level.limits.daily_transfer === null ? "No limit" : naira(level.limits.daily_transfer, 0)}</dd></div>
          </dl>
          {level.unlocks.length ? <p className="mt-4 text-[14px] leading-snug text-muted-foreground">Includes {level.unlocks.map((u) => UNLOCKS[u] ?? u).join(", ").toLowerCase()}.</p> : null}
          {level.next && up.state !== "top" ? (
            <div className="mt-5 border-t border-border pt-4">
              <p className="text-[15px] font-semibold text-foreground">Next: Level {level.next.level} · {level.next.name}</p>
              <p className="mt-1 text-[14px] leading-snug text-muted-foreground">
                {up.state === "in_review" ? "Your check is with our team. You'll be told as soon as it's decided."
                  : up.state === "bank_first" ? `Confirm ${NEEDS["bvn_or_nin"]} to open your bank account.`
                  : waiting ? "Checking your result. This usually takes a few seconds."
                  : `You'll need ${level.next.requires.map((r) => NEEDS[r] ?? r).join(" and ")}. It takes about two minutes.`}
              </p>
              {up.state === "declined" ? <p className="mt-2 text-[14px] text-destructive">Your last check didn't pass. You can try again.</p> : null}
              {waiting ? <div role="status" aria-label="Checking your result" className="mt-4 h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary" /> : null}
              {!waiting && up.state === "in_progress" && up.verify_url ? <a href={up.verify_url} rel="noreferrer" className="qb-press mt-4 inline-flex h-[52px] w-full items-center justify-center rounded-2xl bg-primary px-5 text-[15px] font-semibold text-primary-foreground">Continue your check</a> : null}
              {!waiting && (up.state === "available" || up.state === "declined") ? <Btn className="mt-4" busy={busy} onClick={onUpgrade}>Upgrade to level {level.next.level}</Btn> : null}
              {problem ? <p role="alert" className="mt-3 text-[14px] text-destructive">{problem}</p> : null}
            </div>
          ) : <p className="mt-5 border-t border-border pt-4 text-[14px] text-muted-foreground">You're on the highest level.</p>}
        </section>
      ) : null}
      {pay || onSignOut ? (
        <div className="qb-rise" style={{ animationDelay: "80ms" }}>
          <Group title="Security">
            {pay ? <Row icon={<KeyRound className="h-5 w-5" />} title={pay.has_pin ? "Change or reset my PIN" : "Set my PIN"} sub={pay.locked_minutes > 0 ? `Locked for ${pay.locked_minutes} more minute${pay.locked_minutes === 1 ? "" : "s"}` : pay.has_pin ? "Approves every payment" : "Needed before you can pay"} chevron onClick={onPin} /> : null}
            {onSignOut ? <Row icon={<LogOut className="h-5 w-5" />} title="Sign out" chevron onClick={onSignOut} /> : null}
          </Group>
        </div>
      ) : null}
    </>
  );
}

type Next = { type: "send_money" | "buy_airtime" | "upgrade" | "set_pin"; fill: Prefill };
function Assistant({ token, canPay, onClose, onAction }: { token: string | null; canPay: boolean; onClose: () => void; onAction: (type: Next["type"], fill: Prefill) => void }) {
  const ask = useServerFn(hostedAsk);
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<Next | null>(null);
  const NEXT = { send_money: "Open the transfer", buy_airtime: "Open airtime", upgrade: "Upgrade now", set_pin: "Set my PIN" } as const;
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const listener = useRef<Listener | null>(null);
  const heard = useRef("");
  useEffect(() => { setCanListen(speechListener() !== null); return () => { const r = listener.current; if (!r) return; r.onend = null; r.onresult = null; r.onerror = null; heard.current = ""; listener.current = null; r.abort(); }; }, []);
  // Speaking fills the same box as typing, then asks once the customer stops.
  function listen() {
    if (listening) { listener.current?.stop(); return; }
    const Make = speechListener();
    if (!Make) return;
    const rec = new Make();
    rec.lang = "en-NG"; rec.interimResults = true; rec.continuous = false;
    heard.current = "";
    rec.onresult = (e) => { const said = heardText(e).slice(0, 500); heard.current = said; setText(said); };
    rec.onerror = () => setListening(false);
    rec.onend = () => { setListening(false); listener.current = null; if (heard.current.trim().length > 1) void run(heard.current); };
    listener.current = rec; setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  function submit(e: FormEvent) { e.preventDefault(); void run(text); }
  async function run(said: string) {
    const q = said.trim();
    if (busy || q.length < 2) return;
    setBusy(true); setAsked(q); setReply(null); setNext(null); setText("");
    try {
      const r = await ask({ data: { ...(token ? { token } : {}), text: q } });
      if (!r.ok) setReply(r.message);
      else {
        setReply(r.reply);
        const a = r.action;
        if (a) setNext({ type: a.type, fill: { ...(a.amount ? { amount: a.amount } : {}), ...(a.account_number ? { account_number: a.account_number } : {}), ...(a.bank_name ? { bank_name: a.bank_name } : {}), ...(a.phone ? { phone: a.phone } : {}), ...(a.network ? { network: a.network } : {}) } });
      }
    } catch { setReply("The assistant isn't answering right now. You can still use the buttons on your home screen."); }
    setBusy(false);
  }
  const placeholder = canPay ? "Send 5,000 to 0123456789 at GTBank" : "How much can I send today?";
  // Sits above the tab bar and leaves the screen behind it in view.
  return (
    <div className="q-co q-co-dock qb-co" role="dialog" aria-label="Talk to us">
      <div className="q-co-card">
        <button type="button" className="q-co-close" onClick={onClose} aria-label="Close"><X size={17} /></button>
        <div className="q-co-thread" aria-live="polite">
          {asked ? (
            <>
              <p className="q-co-me">{asked}</p>
              {busy ? <p className="q-co-wait" role="status"><span className="q-co-bars" aria-hidden="true"><i /><i /><i /><i /><i /></span><span className="q-co-sr">Looking at your account</span></p>
                : <div className="q-co-them"><p>{reply}</p>{next ? <button type="button" className="q-co-go" onClick={() => onAction(next.type, next.fill)}>{NEXT[next.type]}</button> : null}</div>}
            </>
          ) : <p className="q-co-hint">{listening ? "Listening. Say what you want done." : "Say or type what you want done. Anything that moves money is filled in for you to check and approve with your PIN."}</p>}
        </div>
      </div>
      <form className="q-co-box" onSubmit={submit} data-listening={listening}>
        <label className="q-co-sr" htmlFor="assistant-q">Your question</label>
        <input id="assistant-q" maxLength={500} value={text} autoComplete="off" enterKeyHint="send" onChange={(e) => setText(e.target.value)} placeholder={listening ? "Listening…" : placeholder} />
        <div className="q-co-row">
          <span />
          <span className="q-co-pair">
            {canListen ? <button type="button" className="q-co-round q-co-mic" onClick={listen} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak instead of typing"}>{listening ? <span className="q-co-bars" aria-hidden="true"><i /><i /><i /><i /><i /></span> : <Mic size={19} />}</button> : null}
            <button type="submit" className="q-co-round q-co-send" disabled={busy || text.trim().length < 2} aria-label="Ask"><ArrowUp size={20} strokeWidth={2.4} /></button>
          </span>
        </div>
      </form>
    </div>
  );
}
