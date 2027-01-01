import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownLeft, ArrowUp, ArrowUpRight, AtSign, Bitcoin, Clock3, CreditCard, DollarSign, Download, Eye, EyeOff, House, KeyRound, Lightbulb, Lock, LogOut, MessageCircle, Mic, Plus, RefreshCw, Share2, ShieldCheck, Smartphone, Tv, UserRound, Wifi, X, Zap } from "lucide-react";
import { startHostedUpgrade } from "@/lib/embed-session.functions";
import { DiditCheckScreen } from "@/components/embed/DiditCheckScreen";
import { bankAct, bankSetUsername, bankSignOut, bankStartUpgrade, hostedAsk } from "@/lib/bank.functions";
import { usernameOf, usernameTyped } from "@/lib/bank-sign-in";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import type { HostedLine } from "@/server/rails/hosted";
import { CryptoTab, DollarsTab } from "@/components/bank/Assets";
import { CardsTab } from "@/components/bank/Cards";
import { Rewards, useCashback } from "@/components/bank/Rewards";
import { Thrift, ThriftLead } from "@/components/bank/Thrift";
import { Savings, SavingsLead } from "@/components/bank/Savings";
import { PayLinks, RemitLead } from "@/components/bank/Remit";
import { CryptoLead } from "@/components/bank/CryptoLead";
import { AkawoLead } from "@/components/bank/Akawo";
import type { StageAct } from "@/components/bank/CryptoStage";
import { QuickRecipients, SpendingCard } from "@/components/bank/Neobank";
import { HelpSheet } from "@/components/bank/Help";
import { BillSheet, PinSheet, SendSheet, type BillKind, type Prefill } from "@/components/bank/Pay";
import { heardText, speechListener, type Listener } from "@/lib/speech";
import { toolNames, type GuideRequest } from "@/lib/guide-bridge";
import { useGuideBridge, type First } from "@/lib/use-guide-bridge";
import { useAssistant } from "@/lib/custard-widget";
import { BankProvider, Btn, CopyButton, CountUp, Field, Group, Row, Sheet, SupportButton, brandStyle, cx, look, naira, useBank, type Practice, type TabAsk, type Tell } from "@/components/bank/kit";
import { PRACTICE_TOPUP_NGN } from "@/lib/bank-practice";
import { HistorySheet, LineRow } from "@/components/bank/History";
import { lagosMoment, receiptFacts, receiptText } from "@/lib/bank-history";
import { receiptImage } from "@/lib/receipt-image";

export type BankTab = "home" | "cards" | "crypto" | "dollars" | "me";
const UNLOCKS: Record<string, string> = { own_bank_withdrawal: "Withdrawing to your own bank account", bank_account: "Bank account", bill_payments: "Bills and airtime", bank_transfer: "Transfers", wallet_transfer: "Sending to other customers", ngn_card: "Naira card", crypto: "Crypto", usd_account: "Dollar account", usd_card: "Dollar card" };
const NEEDS: Record<string, string> = { bvn_or_nin: "your BVN or NIN", id_document_and_selfie: "a photo of your ID and a short selfie", proof_of_address: "a recent utility bill or bank statement" };
const UPGRADE_ERRORS: Record<string, string> = {
  expired: "This page has expired. Open it again.", not_allowed: "Upgrades aren't available from this page. Go back to the app to continue.", nothing_to_do: "There's nothing to upgrade right now.",
  in_review: "Your last check is with our team. You'll be told as soon as it's decided.", too_many_attempts: "You've started several checks today. Please try again tomorrow.", unavailable: "We couldn't start the check. Please try again in a moment.",
};
/** How long the page keeps looking for a result after the person comes back from a check. */
const WAIT_MS = 90_000;
/** `back` on a payment: it was opened from the full history, which comes back when it closes. */
type Panel = { kind: "send" | "pin" | "add" | "ask" | "help" | "history" } | { kind: "bill"; bill: BillKind } | { kind: "tx"; line: HostedLine; back?: boolean } | null;
/** How far the home screen must be pulled down before letting go refreshes it. */
const PULL_GO = 64;

/**
 * A customer's bank. `token` is the session link's secret; null when the customer signed in themselves on a
 * business's banking address (`slug` names it on Quarter's own address). `tab` lives in the page address.
 */
export function HostedWallet({ token, slug, wallet, returned, tab, onTab, only, sample, practice }: { token: string | null; slug?: string; wallet: Wallet; returned: boolean; tab?: string | undefined; onTab?: (t: BankTab) => void; /** Show one part only, such as buying and selling crypto, when it is switched on. */ only?: BankTab | undefined; /** Example answers for a still picture; see `sample` in the bank kit. */ sample?: Record<string, unknown>; /** Practice mode: every request is answered in this browser; see `practice` in the bank kit. */ practice?: Practice }) {
  const router = useRouter();
  const start = useServerFn(startHostedUpgrade), startOwn = useServerFn(bankStartUpgrade), signOut = useServerFn(bankSignOut);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [checkUrl, setCheckUrl] = useState<string | null>(null);
  const [checkFinished, setCheckFinished] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [prefill, setPrefill] = useState<Prefill>({});
  const [local, setLocal] = useState<BankTab>("home");
  const pay = wallet.payments;
  // An answer from the team shows as new until the conversation has been opened on this visit.
  const [helpSeen, setHelpSeen] = useState(false);
  const newReply = wallet.help?.unread === true && !helpSeen;

  const tabs = useMemo(() => ([
    { id: "home" as const, label: "Home", icon: House, on: true },
    { id: "cards" as const, label: "Cards", icon: CreditCard, on: wallet.cards !== undefined },
    { id: "crypto" as const, label: "Crypto", icon: Bitcoin, on: wallet.sections.crypto },
    { id: "dollars" as const, label: "Dollars", icon: DollarSign, on: wallet.sections.dollars },
    { id: "me" as const, label: "Me", icon: UserRound, on: true },
  ]).filter((t) => t.on).filter((t) => !only || t.id === only || t.id === "me"), [wallet.cards, wallet.sections.crypto, wallet.sections.dollars, only]);
  const focused = tabs.length === 1 ? tabs[0]!.id : null;
  const wanted = onTab ? tab : local;
  const current: BankTab = tabs.find((t) => t.id === wanted)?.id ?? (only && tabs.some((t) => t.id === only) ? only : focused ?? "home");
  const go = (t: BankTab) => { if (onTab) onTab(t); else setLocal(t); window.scrollTo({ top: 0 }); };
  const waiting = (returned || checkFinished) && wallet.upgrade.state === "in_progress" && !gaveUp;

  // Back from the check: keep looking for the result for a while.
  useEffect(() => {
    if (!waiting) return;
    const tick = window.setInterval(() => { void router.invalidate(); }, 3000);
    const stop = window.setTimeout(() => setGaveUp(true), WAIT_MS);
    return () => { window.clearInterval(tick); window.clearTimeout(stop); };
  }, [waiting, router]);

  // The business's own assistant on Custard AI. Its floating button stays hidden: Support opens it.
  const agent = wallet.support?.agent ?? null;
  const assistant = useAssistant(agent);

  // Someone who has just opened their account chooses their PIN before anything else.
  const firstPin = Boolean(pay?.first_pin);
  useEffect(() => { if (firstPin) setPanel({ kind: "pin" }); }, [firstPin]);

  const upgrade = useCallback(async () => {
    if (busy) return;
    setBusy(true); setProblem(null); setGaveUp(false); setCheckFinished(false);
    try {
      // Practice mode has no identity check to send anyone to: the level simply moves up.
      if (practice) { await practice.call("upgrade", {}); setBusy(false); return; }
      const r = token ? await start({ data: { token } }) : await startOwn({ data: slug ? { slug } : {} });
      if (r.url) { setCheckUrl(r.url); setBusy(false); return; }
      if (r.error) setProblem(UPGRADE_ERRORS[r.error] ?? UPGRADE_ERRORS["unavailable"]!);
      await router.invalidate();
    } catch { setProblem("We couldn't start the check. Check your connection and try again."); }
    setBusy(false);
  }, [busy, token, slug, start, startOwn, router, practice]);

  const style = brandStyle(wallet.partner.color, wallet.partner.on_color);
  // The business's own design for its app. Without one, every screen keeps the standard look.
  const design = wallet.partner.design ?? null;
  const scope = useMemo(() => ({ ...(token ? { token } : {}), ...(slug ? { slug } : {}) }), [token, slug]);
  const [seq, setSeq] = useState(0);
  const [txKept, setTxKept] = useState<HostedLine | null>(null);
  const open = (p: Panel, fill: Prefill = {}) => { setPrefill(fill); setSeq((n) => n + 1); if (p?.kind === "tx") setTxKept(p.line); setPanel(p); };
  const panelKey = panel === null ? null : panel.kind === "bill" ? `bill:${panel.bill}` : panel.kind;
  /** The form a guide asked for. News from any other form is not about its request. */
  const asked = useRef<string | null>(null);

  /** A form the assistant asked for on the cards or crypto tab; the tab opens it. */
  const [tabAsk, setTabAsk] = useState<TabAsk | null>(null);
  const count = useRef(0);
  const bankDo = useServerFn(bankAct);
  const hasCards = wallet.cards !== undefined && Boolean(pay), hasCrypto = wallet.sections.crypto;

  // The business's own assistant may ask this page to show a screen or fill in a form, and hears once what really
  // happened. It can never approve anything: the customer checks the details and enters their PIN. It is told which
  // customer this is and their naira balance (owner decision, 17 Dec 2026), so it can answer "how much do I have?".
  const balance = wallet.account ? Number(wallet.account.balance) : null;
  const guide = useGuideBridge({
    surface: "customer_bank", on: Boolean(agent),
    tools: toolNames("customer_bank").filter((t) => t !== "start_signup" && (t === "open_tab" || t === "start_upgrade" || t === "schedule_payment"
      || (t === "message_team" && Boolean(wallet.help)) || ((t === "send_money" || t === "pay_bill" || t === "start_set_pin") && Boolean(pay)) || ((t === "card_action" || t === "quarter_bank_customer_action") && hasCards) || ((t === "crypto_quote" || t === "crypto_swap") && hasCrypto))),
    state: { partner_id: wallet.partner.id, customer_id: wallet.customer_id, ...(balance !== null && Number.isFinite(balance) ? { balance, balance_currency: "NGN" } : {}), environment: wallet.partner.live ? "live" : "test", signed_in: true, screen: current, open_form: panelKey, available_routes: tabs.map((t) => t.id), can_pay: Boolean(pay), has_pin: Boolean(pay?.has_pin) },
    run: async (req: GuideRequest): Promise<First> => {
      const p = req.params;
      const word = (k: string) => (p[k] === undefined ? undefined : String(p[k]));
      /** Kobo or cents as naira or dollars, the way the forms take them. */
      const major = (k: string) => (typeof p[k] === "number" ? String((p[k] as number) / 100) : undefined);
      const no = (reason: First["reason"] = "unavailable"): First => ({ stage: "rejected", ...(reason ? { reason } : {}) });
      const onTabForm = (tab: BankTab, form: string, fill: Record<string, string | undefined>): First => {
        if (!tabs.some((t) => t.id === tab)) return no();
        count.current += 1;
        asked.current = `tab:${count.current}`;
        setPanel(null); go(tab);
        setTabAsk({ seq: count.current, form, fill: Object.fromEntries(Object.entries(fill).filter((e): e is [string, string] => e[1] !== undefined)) });
        return { stage: "prepared" };
      };
      switch (req.tool) {
        case "open_tab": {
          const to = tabs.find((t) => t.id === p["tab"]);
          if (!to) return no();
          setPanel(null); go(to.id);
          return { stage: "shown", figures: { tab: to.id } };
        }
        // Shows where the check starts; only the customer's own tap starts one.
        case "start_upgrade": setPanel(null); go("me"); return { stage: "shown", figures: { tab: "me" } };
        case "start_set_pin": asked.current = "pin"; open({ kind: "pin" }); return { stage: "prepared" };
        // Handing over to a person: the box opens with the assistant's summary and the customer sends it themselves.
        case "message_team": {
          if (!wallet.help) return no();
          const summary = word("summary");
          asked.current = "help"; setHelpSeen(true);
          open({ kind: "help" }, summary ? { note: summary } : {});
          return { stage: "prepared" };
        }
        case "send_money": {
          const amount = major("amount_kobo"), account_number = word("destination_account_number"), bank_name = word("destination_bank_name"), note = word("narration");
          asked.current = "send";
          open({ kind: "send" }, { ...(amount ? { amount } : {}), ...(account_number ? { account_number } : {}), ...(bank_name ? { bank_name } : {}), ...(note ? { note } : {}) });
          return { stage: "prepared" };
        }
        case "pay_bill": {
          const bill: BillKind = p["category"] === "electricity" ? "power" : (p["category"] as BillKind);
          const amount = major("amount_kobo"), network = word("biller"), plan = word("plan"), ref = word("customer_reference");
          const phone = ref && /^0[7-9]\d{9}$/.test(ref) ? ref : undefined;
          asked.current = `bill:${bill}`;
          open({ kind: "bill", bill }, { ...(amount ? { amount } : {}), ...(network ? { network } : {}), ...(plan ? { plan } : {}), ...(bill === "airtime" || bill === "data" ? (phone ? { phone } : {}) : ref ? { number: ref.replace(/[^A-Za-z0-9]/g, "") } : {}) });
          return { stage: "prepared" };
        }
        // Planned payments are not offered yet: every payment is approved with the PIN when it is made.
        case "schedule_payment": return no("not_offered");
        case "card_action": {
          const usd = p["card_currency"] === "USD", a = p["action"];
          if (a === "issue") return onTabForm("cards", usd ? "cards:dollar" : "cards:naira", { amount: usd ? major("amount_minor") : undefined });
          return onTabForm("cards", a === "fund" ? "cards:topup" : "cards:details", { currency: p["card_currency"] ? (usd ? "usd" : "ngn") : undefined, amount: major("amount_minor") });
        }
        case "quarter_bank_customer_action":
          // There is no code to scan in the bank; the account number is on the home screen.
          if (p["action"] === "show_qr") return no("not_offered");
          return onTabForm("cards", "cards:freeze", { frozen: p["action"] === "freeze_card" ? "1" : "0" });
        case "crypto_quote": {
          const side = String(p["side"]), asset = String(p["asset"]), coin = asset.toLowerCase(), paidIn = word("amount_in") ?? (side === "buy" ? "NGN" : asset);
          // Buying is priced from a naira amount, selling from an amount of the coin.
          if ((side === "buy") !== (paidIn === "NGN")) return { stage: "rejected", reason: "not_offered", figures: { note: side === "buy" ? "Give the amount to spend in naira." : `Give the amount of ${asset} to sell.` } };
          const r = await bankDo({ data: { ...scope, action: side === "buy" ? "crypto.buy_quote" : "crypto.quote", input: side === "buy" ? { coin, amount: String(p["amount"]) } : { from: coin, to: "ngn", amount: String(p["amount"]) } } });
          if (!r?.ok) return { stage: "rejected", reason: "refused", figures: typeof r?.explained?.title === "string" ? { note: r.explained.title.slice(0, 120) } : {} };
          return { stage: "shown", figures: side === "buy"
            ? { side, asset, currency: "NGN", pay: Number(r.pay), receive: Number(r.get), rate: Number(r.rate), fee: Number(r.exchange_fee) }
            : { side, asset, currency: "NGN", pay: Number(p["amount"]), receive: Number(r.get), fee: Number(r.exchange_fee), quote_id: String(r.quote_id) } };
        }
        case "crypto_swap": {
          const side = String(p["side"]), coin = String(p["asset"]).toLowerCase(), paidIn = word("amount_in") ?? (side === "buy" ? "NGN" : String(p["asset"]));
          if ((side === "buy") !== (paidIn === "NGN")) return no("not_offered");
          return onTabForm("crypto", side === "buy" ? "crypto:buy" : "crypto:swap", side === "buy" ? { coin, amount: word("amount") } : { from: coin, amount: word("amount") });
        }
        default: return no("unknown_action");
      }
    },
  });
  // A form that closes, or gives way to another, ends whatever the assistant had asked for.
  const { closed } = guide;
  const panelNow = useRef(panelKey); panelNow.current = panelKey;
  useEffect(() => { if (asked.current !== null && !asked.current.startsWith("tab:") && panelKey !== asked.current) { asked.current = null; closed(); } }, [panelKey, closed]);
  const askClosed = useCallback((seq: number) => { if (asked.current === `tab:${seq}`) { asked.current = null; setTabAsk(null); closed(); } }, [closed]);
  const tellGuide = guide.report;
  const report = useCallback<Tell>((stage, detail, figures) => { if (asked.current !== null && (asked.current.startsWith("tab:") || panelNow.current === asked.current)) tellGuide(stage, detail, figures); }, [tellGuide]);
  const bank = useMemo(() => ({
    style, scope, canPay: Boolean(pay), hasPin: Boolean(pay?.has_pin),
    onUpgrade: () => { setPanel(null); setLocal("me"); onTab?.("me"); void upgrade(); }, onPin: () => setPanel({ kind: "pin" }), refresh: practice ? async () => undefined : () => router.invalidate(), report, ask: tabAsk, askClosed, ...(sample ? { sample } : {}), ...(practice ? { practice } : {}), design,
    // The brand colours only change with the business.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [wallet.partner.color, wallet.partner.on_color, scope, pay?.has_pin, Boolean(pay), upgrade, router, report, tabAsk, askClosed, sample, practice, design]);

  const act = (action: string) => {
    if (action === "upgrade") { go("me"); void upgrade(); }
    else if (action === "set_pin") open({ kind: "pin" });
    else if (action === "send") open({ kind: "send" });
    else if (action === "airtime") open({ kind: "bill", bill: "airtime" });
  };
  const name = wallet.first_name ?? "";
  // Refresh: the page asks for the account again. Pulling the home screen down does the same as the button.
  const [refreshing, setRefreshing] = useState(false);
  const refreshingNow = useRef(false);
  const refresh = useCallback(async () => {
    if (refreshingNow.current) return;
    refreshingNow.current = true; setRefreshing(true);
    const shown = new Promise((r) => window.setTimeout(r, 500));
    try { if (!practice) await router.invalidate(); } catch { /* the page keeps what it had */ }
    await shown;
    refreshingNow.current = false; setRefreshing(false);
  }, [router, practice]);
  const [pull, setPull] = useState(0);
  const mainRef = useRef<HTMLElement | null>(null);
  const [cryptoStart, setCryptoStart] = useState<StageAct | null>(null);
  const cryptoStarted = useCallback(() => setCryptoStart(null), []);
  const canPull = current === "home" && panel === null && !sample;
  useEffect(() => {
    const el = mainRef.current;
    if (!el || !canPull) return;
    let from: { x: number; y: number } | null = null, dist = 0;
    const start = (e: TouchEvent) => { const t = e.touches[0]; from = t && e.touches.length === 1 && window.scrollY <= 0 ? { x: t.clientX, y: t.clientY } : null; dist = 0; };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!from || !t) return;
      const dy = t.clientY - from.y, dx = Math.abs(t.clientX - from.x);
      // Scrolling up the page, or swiping the cards sideways, is not a pull.
      if (dy <= 0 || window.scrollY > 0 || (dist === 0 && dx > dy)) { if (dist) setPull(0); from = null; dist = 0; return; }
      dist = Math.min(96, dy * 0.45);
      if (e.cancelable) e.preventDefault();
      setPull(dist);
    };
    const end = () => { if (dist >= PULL_GO) void refresh(); from = null; dist = 0; setPull(0); };
    el.addEventListener("touchstart", start, { passive: true }); el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
    return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  }, [canPull, refresh]);
  // Support is one button on every screen: the business's assistant when it is there, else the built-in helper,
  // else a message to the team. Help about one payment goes to the team with the payment already written out.
  const canSupport = assistant.ready || wallet.assistant || Boolean(wallet.help);
  const toTeam = (note?: string) => { setHelpSeen(true); open({ kind: "help" }, note ? { note } : {}); };
  const support = (note?: string) => {
    if (note && wallet.help) { toTeam(note); return; }
    if (assistant.open()) return;
    if (wallet.assistant) open({ kind: "ask" }); else if (wallet.help) toTeam();
  };
  // The last payment looked at stays drawn while its sheet slides away.
  const txNow = panel?.kind === "tx" ? panel.line : null;
  const titles: Record<BankTab, string> = { home: name ? `Hello, ${name}` : "Your account", cards: "Cards", crypto: only === "crypto" ? "Your wallet" : "Crypto", dollars: "Dollars", me: "Account" };

  return (
    <BankProvider value={bank}>
      <div className="qb qb-page min-h-dvh bg-background" style={style} {...look(design)}>
        <div aria-hidden={!refreshing} role="status" className="qb-pull" data-on={refreshing || pull >= PULL_GO ? "true" : undefined} data-busy={refreshing ? "true" : undefined} style={{ transform: `translate(-50%, ${refreshing ? 64 : pull}px)`, opacity: refreshing ? 1 : Math.min(1, pull / PULL_GO) }}>
          <RefreshCw className="h-[18px] w-[18px]" strokeWidth={2.4} style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)` }} /><span className="sr-only">{refreshing ? "Refreshing" : ""}</span>
        </div>
        <main ref={mainRef} className="mx-auto w-full max-w-md px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
          <header className="qb-bar z-30 -mx-4 mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 pb-3 pt-[calc(max(1rem,env(safe-area-inset-top))+0.5rem)]">
            <div className="min-w-0">
              {wallet.partner.logo ? <img src={wallet.partner.logo} alt={wallet.partner.name ?? "Bank"} className="mb-1 h-5 w-auto max-w-[140px] object-contain object-left" />
                : wallet.partner.name ? <p className="truncate text-[13px] font-semibold text-muted-foreground">{wallet.partner.name}</p> : null}
              <h1 key={current} className="qb-fade truncate text-[26px] font-extrabold leading-tight tracking-[-0.04em] text-foreground">{titles[current]}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-2">
            {canSupport ? <SupportButton onClick={() => support()} fresh={newReply && !assistant.ready && !wallet.assistant} /> : null}
            {wallet.return_url ? <a href={wallet.return_url} className="qb-press inline-flex h-9 shrink-0 items-center rounded-lg bg-card px-3 text-[13px] font-semibold text-foreground shadow-(--qb-shadow)">Back to app</a>
              : focused ? null : <button type="button" aria-label="Account" onClick={() => go("me")} className="qb-press qb-btn-brand flex h-9 w-9 shrink-0 items-center justify-center bg-primary text-[14px] font-bold text-primary-foreground">{(name || wallet.partner.name || "A").charAt(0).toUpperCase()}</button>}
            </div>
          </header>

          <div key={current} className="flex flex-col gap-5">
            {current === "home" ? <Home wallet={wallet} {...(tabs.some((t) => t.id === "cards") ? { onCards: () => go("cards") } : {})} onCrypto={(a) => { setCryptoStart(a); go("crypto"); }} onOpen={open} onAct={act} onRefresh={() => { void refresh(); }} refreshing={refreshing} canLink={Boolean(wallet.signed_in) && !token && !practice} /> : null}
            {current === "cards" ? <div className="qb-rise"><CardsTab holder={name || "Card holder"} /></div> : null}
            {current === "crypto" ? <div className="qb-rise"><CryptoTab start={cryptoStart} onStarted={cryptoStarted} /></div> : null}
            {current === "dollars" ? <div className="qb-rise"><DollarsTab /></div> : null}
            {current === "me" ? <Me wallet={wallet} waiting={waiting} busy={busy} problem={problem} onUpgrade={() => { void upgrade(); }} onPin={() => open({ kind: "pin" })} help={wallet.help ? { team: wallet.partner.name ?? "the team", fresh: newReply, open: () => { setHelpSeen(true); open({ kind: "help" }); } } : null} onSignOut={wallet.signed_in && !token ? () => { if (practice) void practice.call("signout", {}); else void signOut().then(() => router.invalidate(), () => router.invalidate()); } : null} /> : null}
            {token ? <p className="pt-2 text-center text-[11px] text-muted-foreground">Secured by Quarter</p> : null}
          </div>
        </main>

        {tabs.length >= 2 ? (
          <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="qb-dock relative mx-auto grid w-full max-w-md" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, "--n": tabs.length, "--i": Math.max(0, tabs.findIndex((t) => t.id === current)) } as CSSProperties}>
              <span aria-hidden="true" className="qb-dock-on" />
              {tabs.map((t) => (
                <button key={t.id} type="button" aria-current={t.id === current ? "page" : undefined} onClick={() => go(t.id)} className={cx("qb-press relative z-10 flex h-[54px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors", t.id === current ? "" : "text-muted-foreground")}>
                  <t.icon className="h-[22px] w-[22px]" strokeWidth={t.id === current ? 2.4 : 1.9} /><span className="qb-dock-word">{t.label}</span>
                  {t.id === "me" && newReply ? <span className="absolute right-[calc(50%-1.1rem)] top-2 h-2.5 w-2.5 rounded-full bg-destructive ring-2 ring-background"><span className="sr-only">New reply</span></span> : null}
                </button>
              ))}
            </div>
          </nav>
        ) : null}

        <SendSheet open={panel?.kind === "send"} onClose={() => setPanel(null)} prefill={prefill} seq={seq} />
        <BillSheet kind={panel?.kind === "bill" ? panel.bill : null} onClose={() => setPanel(null)} prefill={prefill} seq={seq} />
        <HelpSheet open={panel?.kind === "help"} onClose={() => setPanel(null)} team={wallet.partner.name ?? "the team"} draft={prefill.note} seq={seq} />
        {wallet.activity !== undefined ? <HistorySheet open={panel?.kind === "history"} onClose={() => setPanel(null)} onPick={(line) => open({ kind: "tx", line, back: true })} stamp={wallet.activity} /> : null}
        <Sheet open={txNow !== null} onClose={() => setPanel(panel?.kind === "tx" && panel.back ? { kind: "history" } : null)} title="Payment details">
          {txKept ? <Receipt line={txKept} business={wallet.partner.name} color={wallet.partner.color} onHelp={canSupport ? support : null} /> : null}
        </Sheet>
        <PinSheet open={panel?.kind === "pin"} onClose={() => setPanel(null)} firstPin={firstPin} hint={pay?.email_hint ?? null} />
        <Sheet open={panel?.kind === "add"} onClose={() => setPanel(null)} title="Add money">
          {practice ? (
            <div className="flex flex-col gap-4">
              <p className="text-[15px] leading-snug text-muted-foreground">Once you are live, your customers see their own account number here and add money from any Nigerian bank. In practice mode, add practice money instead.</p>
              <Btn onClick={() => { void practice.call("topup", {}).then(() => setPanel(null)); }}>Add {naira(PRACTICE_TOPUP_NGN, 0)} practice money</Btn>
            </div>
          ) : wallet.account?.account_number ? (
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
        {checkUrl ? <DiditCheckScreen
          overlay
          url={checkUrl}
          partner={wallet.partner.name}
          brand={{ color: wallet.partner.color, on_color: wallet.partner.on_color, logo: wallet.partner.logo }}
          onCancel={() => setCheckUrl(null)}
          onComplete={() => { setCheckUrl(null); setCheckFinished(true); void router.invalidate(); }}
        /> : null}
      </div>
    </BankProvider>
  );
}

const TONE = { warn: "bg-[var(--qb-warn)]/15", good: "bg-[var(--qb-good)]/12", info: "bg-card" } as const;
const ACTION = { upgrade: "Upgrade now", set_pin: "Set my PIN", send: "Send money", airtime: "Buy airtime" } as const;

function Home({ wallet, onOpen, onCrypto, onCards, onAct, onRefresh, refreshing, canLink }: { wallet: Wallet; /** Opens the cards tab, when the app has one. */ onCards?: () => void; onOpen: (p: Panel, fill?: Prefill) => void; /** Opens the crypto tab, on a form when one is named. */ onCrypto: (start: StageAct | null) => void; onAct: (action: string) => void; onRefresh: () => void; refreshing: boolean; /** Whether this page's own address is safe to share as an invite link. */ canLink: boolean }) {
  const pay = wallet.payments, account = wallet.account, { design } = useBank();
  // Hiding the balance is remembered on this device, for opening the app where others can see the screen.
  const hideKey = `qb:hide:${wallet.partner.id}`;
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { setHidden(window.localStorage.getItem(hideKey) === "1"); } catch { /* storage is off */ } }, [hideKey]);
  const toggle = () => setHidden((was) => { try { if (was) window.localStorage.removeItem(hideKey); else window.localStorage.setItem(hideKey, "1"); } catch { /* storage is off */ } return !was; });
  const bills: { label: string; icon: ReactNode; on: () => void }[] = [
    { label: "Airtime", icon: <Smartphone className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "airtime" }) },
    { label: "Data", icon: <Wifi className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "data" }) },
    { label: "TV", icon: <Tv className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "tv" }) },
    { label: "Electricity", icon: <Zap className="h-5 w-5" />, on: () => onOpen({ kind: "bill", bill: "power" }) },
  ];
  // The kobo sit small beside the naira, and a long balance is set smaller so it never runs off the card.
  const figure = (n: number) => { const [whole = "", part] = naira(n).split("."); return <>{whole}{part ? <span className="qb-kobo">.{part}</span> : null}</>; };
  const length = naira(account ? Number(account.balance) : 0).length;
  // A thrift product opens on the customer's groups; the balance and moving money sit quietly under them.
  const thrift = wallet.lead === "thrift", saver = wallet.lead === "savings", daily = wallet.lead === "akawo", coins = wallet.lead === "crypto" && wallet.sections.crypto, lead = thrift || saver || daily || wallet.lead === "remittance" || coins;
  // A designed app may show the balance as the first of two cards to swipe; the account's details are the second.
  const deck = Boolean(design?.deck) && !lead && Boolean(account?.account_number);
  const deckRef = useRef<HTMLDivElement>(null);
  const [card, setCard] = useState(0);
  useEffect(() => {
    const el = deckRef.current;
    if (!el) return;
    const seen = () => setCard(el.scrollLeft > el.clientWidth / 2 ? 1 : 0);
    el.addEventListener("scroll", seen, { passive: true });
    return () => el.removeEventListener("scroll", seen);
  }, [deck]);
  const orbs: { label: string; icon: ReactNode; on: () => void }[] = [
    { label: "Send", icon: <ArrowUpRight className="h-[22px] w-[22px]" strokeWidth={2.4} />, on: () => onOpen({ kind: "send" }) },
    { label: "Add money", icon: <Plus className="h-[22px] w-[22px]" strokeWidth={2.4} />, on: () => onOpen({ kind: "add" }) },
    ...bills.map((b) => ({ ...b, label: b.label === "Electricity" ? "Light" : b.label })),
    ...(onCards ? [{ label: "Cards", icon: <CreditCard className="h-[22px] w-[22px]" />, on: onCards }] : []),
    ...(wallet.activity ? [{ label: "History", icon: <Clock3 className="h-[22px] w-[22px]" />, on: () => onOpen({ kind: "history" }) }] : []),
  ];
  const balanceCard = account !== undefined && lead ? (
        <section aria-label="Balance" className="qb-rise rounded-[22px] bg-card p-4 shadow-(--qb-shadow)" style={{ animationDelay: "100ms" }}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <p className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-muted-foreground">Available balance
              <button type="button" aria-label={hidden ? "Show balance" : "Hide balance"} aria-pressed={hidden} onClick={toggle} className="qb-press -my-2 flex h-9 w-9 items-center justify-center rounded-lg">{hidden ? <EyeOff className="h-[17px] w-[17px]" /> : <Eye className="h-[17px] w-[17px]" />}</button>
            </p>
            <button type="button" aria-label="Refresh" disabled={refreshing} onClick={onRefresh} className="qb-press -my-2 flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-foreground" data-busy={refreshing ? "true" : undefined}><RefreshCw className={cx("h-4 w-4", refreshing && "animate-spin")} strokeWidth={2.3} /></button>
          </div>
          <p className="mt-1 text-[28px] font-extrabold leading-tight tracking-[-0.045em] text-foreground">
            {hidden ? <span aria-label="Balance hidden">₦ ••••••</span> : account ? <CountUp value={Number(account.balance)} format={figure} /> : wallet.has_bank ? "—" : figure(0)}
          </p>
          <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{account?.account_number ? (thrift ? "Payments to your groups come from this balance." : saver ? "What you can spend. Money in your goals is set aside from it." : daily ? "What you can spend. The days you mark are set aside from it." : coins ? "Crypto you sell is paid here in naira, and this balance pays for what you buy." : "Money sent to you from abroad lands here in naira.") : !wallet.has_bank ? "Your bank account opens once your BVN or NIN is confirmed." : "Your balance can't be shown right now. Reopen this page to try again."}</p>
        </section>
      ) : account !== undefined ? (
        <section aria-label="Balance" className="qb-hero qb-rise">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <p className="inline-flex items-center gap-1 text-[14px] font-semibold"><span className="opacity-75">Available balance</span>
              <button type="button" aria-label={hidden ? "Show balance" : "Hide balance"} aria-pressed={hidden} onClick={toggle} className="qb-press -my-2 flex h-9 w-9 items-center justify-center rounded-lg opacity-80">{hidden ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}</button>
            </p>
            <button type="button" aria-label="Refresh" disabled={refreshing} onClick={onRefresh} className="qb-press qb-hero-btn -my-2" data-busy={refreshing ? "true" : undefined}><RefreshCw className="h-[17px] w-[17px]" strokeWidth={2.3} /></button>
          </div>
          <p className={cx("mt-2.5 font-extrabold leading-none tracking-[-0.055em]", length > 16 ? "text-[30px]" : length > 13 ? "text-[36px]" : "text-[44px]")}>
            {hidden ? <span aria-label="Balance hidden">₦ ••••••</span> : account ? <CountUp value={Number(account.balance)} format={figure} /> : wallet.has_bank ? "—" : figure(0)}
          </p>
          {account?.saved && !hidden ? <p className="mt-2.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold opacity-85" data-testid="balance-saved"><Lock className="h-3.5 w-3.5" strokeWidth={2.6} />{naira(account.saved, 0)} more is set aside in savings</p> : null}
          {account?.account_number && !deck ? (
            <div className="qb-pod mt-7 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-medium opacity-75">{account.bank}{account.account_name ? ` · ${account.account_name}` : ""}</p>
                <p className="mt-0.5 text-[17px] font-bold tracking-[0.1em]">{account.account_number}</p>
              </div>
              <CopyNumber text={account.account_number} />
            </div>
          ) : account?.account_number ? <p className="mt-7 text-[13.5px] font-semibold opacity-75">Swipe for your account details</p>
            : <p className="mt-5 text-[14px] leading-snug opacity-90">{!wallet.has_bank ? "Your bank account opens once your BVN or NIN is confirmed." : "Your balance can't be shown right now. Reopen this page to try again."}</p>}
        </section>
      ) : null;
  return (
    <>
      {thrift ? <ThriftLead stamp={wallet.activity} onMoved={onRefresh} /> : saver ? <SavingsLead stamp={wallet.activity} onMoved={onRefresh} /> : daily ? <AkawoLead stamp={wallet.activity} onMoved={onRefresh} /> : wallet.lead === "remittance" ? <RemitLead stamp={wallet.activity} onMoved={onRefresh} /> : coins ? <CryptoLead stamp={wallet.activity} onGo={onCrypto} /> : null}
      {deck && account?.account_number ? (
        <div className="qb-rise">
          <div ref={deckRef} className="qb-deck" role="group" aria-label="Your account, two cards">
            {balanceCard}
            <section aria-label="Account details" className="qb-hero flex flex-col">
              <p className="text-[14px] font-semibold opacity-75">Your account</p>
              <p className="mt-2.5 text-[30px] font-extrabold leading-none tracking-[0.04em]">{account.account_number}</p>
              <p className="mt-2 truncate text-[14px] font-medium opacity-80">{account.bank}{account.account_name ? ` · ${account.account_name}` : ""}</p>
              <div className="qb-pod mt-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <p className="min-w-0 text-[13px] font-medium leading-snug opacity-80">Send to this number from any Nigerian bank.</p>
                <CopyNumber text={account.account_number} />
              </div>
            </section>
          </div>
          <div className="qb-deck-dots" aria-hidden="true"><span data-on={card === 0 ? "true" : undefined} /><span data-on={card === 1 ? "true" : undefined} /></div>
        </div>
      ) : balanceCard}

      {pay ? (
        design?.actions === "orbs" ? (
          <section aria-label="Move money" className="qb-orbs qb-rise" style={{ animationDelay: "60ms" }}>
            {orbs.map((o, i) => <button key={o.label} type="button" onClick={o.on} className="qb-press" style={{ "--i": i } as CSSProperties}><span>{o.icon}</span><span>{o.label}</span></button>)}
          </section>
        ) : (
        <section aria-label="Move money" className="qb-rise flex flex-col gap-3" style={{ animationDelay: "60ms" }}>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => onOpen({ kind: "send" })} className="qb-press qb-act qb-act-ink"><ArrowUpRight className="h-5 w-5" strokeWidth={2.4} />Send</button>
            <button type="button" onClick={() => onOpen({ kind: "add" })} className="qb-press qb-act"><Plus className="h-5 w-5" strokeWidth={2.4} />Add money</button>
          </div>
          {/* Bills are part of every product, a thrift one included: a payout is spent on airtime and light too. */}
          <div className="qb-bills">
            {bills.map((q) => <button key={q.label} type="button" onClick={q.on}><span className="qb-ico">{q.icon}</span>{q.label}</button>)}
          </div>
        </section>
        )
      ) : null}

      {pay && !lead ? <QuickRecipients stamp={wallet.activity} onPick={(fill) => onOpen({ kind: "send" }, fill)} /> : null}
      {!lead && wallet.activity !== undefined ? <SpendingCard stamp={wallet.activity} fallback={wallet.activity} /> : null}

      {thrift ? null : <Thrift stamp={wallet.activity} onMoved={onRefresh} />}
      {saver || daily ? null : <Savings stamp={wallet.activity} onMoved={onRefresh} />}
      {coins ? <PayLinks stamp={wallet.activity} onMoved={onRefresh} /> : null}

      <Rewards stamp={wallet.activity} business={wallet.partner.name ?? "this app"} canLink={canLink} onMoved={onRefresh} />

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
          <Group title="Recent activity" action={wallet.activity?.length ? <button type="button" onClick={() => onOpen({ kind: "history" })} className="qb-press rounded-lg px-2 py-1 text-[14px] font-bold text-foreground">See all</button> : undefined}>
            {wallet.activity === null ? <p className="p-4 text-[14px] text-muted-foreground">Your activity can't be shown right now.</p>
              : wallet.activity.length === 0 ? <p className="p-4 text-[14px] text-muted-foreground">Nothing yet. Money you receive or send will appear here.</p>
              : wallet.activity.map((a, i) => <LineRow key={i} line={a} onPick={(line) => onOpen({ kind: "tx", line })} />)}
          </Group>
        </div>
      ) : null}
    </>
  );
}
/** Everything about one line of activity: what it was, when, its reference to quote, and a way to ask about it. */
function Receipt({ line, business, color, onHelp }: { line: HostedLine; business: string | null; color: string | null; onHelp: ((note: string) => void) | null }) {
  const credit = line.direction === "credit", sign = credit ? "+" : "−", when = lagosMoment(line.at);
  const cashback = useCashback(credit ? null : line.reference);
  // The receipt is a picture drawn here from what this screen already shows; nothing is uploaded anywhere.
  const [canShare, setCanShare] = useState(false);
  const [making, setMaking] = useState<"share" | "save" | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setCanShare(typeof navigator.share === "function"); }, []);
  const send = async (how: "share" | "save") => {
    if (making) return;
    setMaking(how); setFailed(false);
    const facts = receiptFacts(line, business), words = receiptText(facts);
    try {
      const blob = await receiptImage(facts, color);
      const file = new File([blob], `receipt-${(line.reference ?? String(Date.now())).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "payment"}.png`, { type: "image/png" });
      if (how === "share" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: `${facts.business} receipt` });
      else if (how === "share") await navigator.share({ title: `${facts.business} receipt`, text: words });
      else { const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 4000); }
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setFailed(true); } // closing the share sheet is not a failure
    setMaking(null);
  };
  const type = line.type ?? (credit ? "Money in" : "Money out");
  const facts: [string, string][] = [["Description", line.narration], ...(when ? [["Date and time", when] as [string, string]] : []), ["Type", type], ...(line.balance_after ? [["Balance after", naira(line.balance_after)] as [string, string]] : [])];
  const note = `I need help with this payment: ${sign}${naira(line.amount)}, ${line.narration}${when ? `, ${when}` : ""}${line.reference ? `, reference ${line.reference}` : ""}.`;
  return (
    <div className="flex flex-col gap-5 pb-2">
      <div className="qb-rise flex flex-col items-center gap-3 pt-2 text-center">
        <span className="qb-ico" {...(credit ? { "data-tone": "good" } : { "data-tone": "plain" })}>{credit ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}</span>
        <p className={cx("text-[38px] font-extrabold leading-none tracking-[-0.05em] tabular-nums", credit ? "text-[var(--qb-good)]" : "text-foreground")}>{sign}{naira(line.amount)}</p>
        <p className="inline-flex items-center gap-2 text-[14px] font-semibold text-muted-foreground"><span aria-hidden="true" className={cx("h-2 w-2 rounded-full", line.reversal ? "bg-[var(--qb-warn)]" : "bg-[var(--qb-good)]")} />{line.reversal ? "Reversed" : credit ? "Received" : "Completed"}</p>
      </div>
      <dl className="qb-rise overflow-hidden rounded-[22px] bg-card shadow-(--qb-shadow) [&>*+*]:border-t [&>*+*]:border-border/70" style={{ animationDelay: "60ms" }}>
        {facts.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 px-4 py-3.5">
            <dt className="text-[14px] text-muted-foreground">{k}</dt>
            <dd className="break-words text-right text-[15px] font-semibold text-foreground">{v}</dd>
          </div>
        ))}
        {cashback ? (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 px-4 py-3.5">
            <dt className="text-[14px] text-muted-foreground">Cashback earned</dt>
            <dd className="text-right text-[15px] font-semibold text-[var(--qb-good)]">+{naira(cashback)}</dd>
          </div>
        ) : null}
        {line.reference ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5">
            <div className="min-w-0"><dt className="text-[14px] text-muted-foreground">Reference</dt><dd className="mt-0.5 break-all text-[14px] font-semibold tabular-nums text-foreground">{line.reference}</dd></div>
            <CopyButton text={line.reference} />
          </div>
        ) : null}
      </dl>
      <div className={cx("grid gap-3", canShare ? "grid-cols-2" : "grid-cols-1")}>
        {canShare ? <Btn busy={making === "share"} disabled={making !== null} onClick={() => { void send("share"); }}><Share2 className="h-[18px] w-[18px]" />Share receipt</Btn> : null}
        <Btn tone={canShare ? "soft" : "brand"} busy={making === "save"} disabled={making !== null} onClick={() => { void send("save"); }}><Download className="h-[18px] w-[18px]" />{canShare ? "Download" : "Download receipt"}</Btn>
      </div>
      {failed ? <p role="alert" className="text-center text-[14px] text-muted-foreground">The receipt couldn't be made on this device. Copy the reference instead.</p> : null}
      {onHelp ? <Btn tone="soft" onClick={() => onHelp(note)}><Mic className="h-[18px] w-[18px]" />Get support with this payment</Btn> : null}
    </div>
  );
}
/** The customer's own username: chosen once here, then usable to sign in instead of their email. */
function UsernameRow({ username }: { username: string | null }) {
  const router = useRouter(), { practice } = useBank();
  const real = useServerFn(bankSetUsername);
  const save = (a: { data: { username: string } }): Promise<{ ok: boolean; message?: string }> => (practice ? practice.call("username", a.data) : real(a));
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(username ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ok = usernameOf(value) !== null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setProblem(null);
    void save({ data: { username: value } }).then(async (r) => { if (r.ok) { if (!practice) await router.invalidate(); setOpen(false); } else setProblem(r.message ?? "Your username could not be saved."); }, () => setProblem("Your username could not be saved. Check your connection and try again.")).finally(() => setBusy(false));
  };
  return (
    <>
      <Row icon={<AtSign className="h-5 w-5" />} title={username ? `@${username}` : "Choose a username"} sub={username ? "Your username for signing in" : "Sign in with it instead of your email"} chevron onClick={() => { setValue(username ?? ""); setProblem(null); setOpen(true); }} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Username">
        <form onSubmit={submit} className="flex flex-col gap-3 pb-2">
          <Field label="Username" lead="@" autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20} placeholder="yourname" value={value} onChange={(e) => setValue(usernameTyped(e.target.value))} hint="3 to 20 letters, numbers or underscores, starting with a letter." />
          {problem ? <p role="alert" className="rounded-2xl bg-destructive/8 p-4 text-[14px] font-medium text-foreground">{problem}</p> : null}
          <Btn type="submit" busy={busy} disabled={!ok || value === username}>Save username</Btn>
        </form>
      </Sheet>
    </>
  );
}
function CopyNumber({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1800); }, () => undefined); }} className="qb-press shrink-0 px-3.5 py-2 text-[13px] font-bold">{done ? "Copied" : "Copy"}</button>;
}

function Me({ wallet, waiting, busy, problem, onUpgrade, onPin, onSignOut, help }: { wallet: Wallet; waiting: boolean; busy: boolean; problem: string | null; onUpgrade: () => void; onPin: () => void; onSignOut: (() => void) | null; help: { team: string; fresh: boolean; open: () => void } | null }) {
  const level = wallet.level, up = wallet.upgrade, pay = wallet.payments;
  return (
    <>
      {level ? (
        <section aria-label="Account level" className="qb-rise rounded-[26px] bg-card p-5 shadow-(--qb-shadow)">
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Account level</p><p className="mt-1 text-[22px] font-bold text-foreground">Level {level.level} · {level.name}</p></div>
            <span className="qb-ico"><ShieldCheck className="h-[22px] w-[22px]" /></span>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-1.5" role="img" aria-label={`Level ${level.level} of 3`}>
            {[1, 2, 3].map((n) => <span key={n} className="qb-level-bar" data-on={n <= level.level} />)}
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-muted p-3.5"><dt className="text-[12px] font-medium text-muted-foreground">Each transfer</dt><dd className="mt-0.5 text-[17px] font-bold tabular-nums text-foreground">{level.limits.single_transfer === null ? "No limit" : naira(level.limits.single_transfer, 0)}</dd></div>
            <div className="rounded-2xl bg-muted p-3.5"><dt className="text-[12px] font-medium text-muted-foreground">Each day</dt><dd className="mt-0.5 text-[17px] font-bold tabular-nums text-foreground">{level.limits.daily_transfer === null ? "No limit" : naira(level.limits.daily_transfer, 0)}</dd></div>
          </dl>
          {level.unlocks.length ? <p className="mt-4 text-[14px] leading-snug text-muted-foreground">Includes {level.unlocks.map((u) => UNLOCKS[u] ?? u.replace(/_/g, " ")).join(", ").toLowerCase()}.</p> : null}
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
              {!waiting && up.state === "in_progress" && up.verify_url ? <Btn className="mt-4" busy={busy} onClick={onUpgrade}>Continue your check</Btn> : null}
              {!waiting && (up.state === "available" || up.state === "declined") ? <Btn className="mt-4" busy={busy} onClick={onUpgrade}>Upgrade to level {level.next.level}</Btn> : null}
              {problem ? <p role="alert" className="mt-3 text-[14px] text-destructive">{problem}</p> : null}
            </div>
          ) : <p className="mt-5 border-t border-border pt-4 text-[14px] text-muted-foreground">You're on the highest level.</p>}
        </section>
      ) : null}
      {help ? (
        <div className="qb-rise" style={{ animationDelay: "60ms" }}>
          <Group title="Help">
            <Row tone="brand" icon={<MessageCircle className="h-5 w-5" />} title={`Message ${help.team}`} sub={help.fresh ? "You have a new reply" : "A person answers here"} right={help.fresh ? <span className="h-2.5 w-2.5 rounded-full bg-destructive" aria-hidden="true" /> : undefined} chevron onClick={help.open} />
          </Group>
        </div>
      ) : null}
      {pay || onSignOut ? (
        <div className="qb-rise" style={{ animationDelay: "80ms" }}>
          <Group title="Security">
            {pay ? <Row icon={<KeyRound className="h-5 w-5" />} title={pay.has_pin ? "Change or reset my PIN" : "Set my PIN"} sub={pay.locked_minutes > 0 ? `Locked for ${pay.locked_minutes} more minute${pay.locked_minutes === 1 ? "" : "s"}` : pay.has_pin ? "Approves every payment" : "Needed before you can pay"} chevron onClick={onPin} /> : null}
            {onSignOut ? <UsernameRow username={wallet.username} /> : null}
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
    <div className="q-co q-co-dock qb-co" role="dialog" aria-label="Support">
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
