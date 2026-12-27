import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { quarterInvoice, quarterInvoiceCancel, quarterInvoiceCheck, quarterInvoiceFile, quarterInvoicePay } from "@/lib/quarter-console.functions";
import { afterPaidPath, paidWords, usd } from "@/lib/quarter-invoice";
import { amountToPaste, timeLeft, topupPollMs } from "@/lib/topup-limits";
import type { PublicTopup } from "@/server/rails/credit-topup";
import { Empty } from "./Shell";
import { naira, panel, primaryBtn, quietBtn, when } from "./use-console";

type Scope = { partner?: string };
const SENT_KEY = "quarter-invoice-sent";

/** Puts text on the clipboard, with the older way as a fallback for browsers that refuse the new one. */
export async function toClipboard(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const t = document.createElement("textarea");
    t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  } catch { return false; }
}

/** One line of the payment details with its own copy button. */
export function PayRow({ label, value, big, copyText, copyLabel, copied, onCopy }: { label: string; value: string; big?: boolean; copyText?: string; copyLabel?: string; copied: boolean; onCopy: (text: string) => void }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={big ? "mt-0.5 font-display text-[26px] font-bold leading-tight tracking-[-0.03em] text-foreground" : "mt-0.5 text-base font-semibold text-foreground [overflow-wrap:anywhere]"}>{value}</p>
      </div>
      {copyText ? (
        <button type="button" aria-label={copied ? `${copyLabel ?? label} copied` : `Copy ${(copyLabel ?? label).toLowerCase()}`} onClick={() => onCopy(copyText)}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-foreground/15 bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:border-foreground active:scale-[0.97]">
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? "Copied" : "Copy"}
        </button>
      ) : null}
    </div>
  );
}

/** The three steps shown while Quarter waits for the bank. */
export function PaySteps({ done, last = "Credit added" }: { done: boolean; last?: string }) {
  const steps = [
    { label: "You sent the transfer", state: "done" },
    { label: done ? "The bank confirmed it" : "Waiting for the bank to confirm", state: done ? "done" : "now" },
    { label: last, state: done ? "done" : "next" },
  ];
  return (
    <ol className="space-y-3">
      {steps.map((s) => (
        <li key={s.label} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-[15px]">
          <span className={`qd-pay-mark ${s.state === "done" ? "qd-pay-mark-done" : s.state === "now" ? "qd-pay-mark-now" : ""}`} aria-hidden="true">
            {s.state === "done" ? <Check size={14} strokeWidth={3} /> : null}
          </span>
          <span className={s.state === "next" ? "text-muted-foreground" : "font-medium text-foreground"}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}


/** Saves a PDF the server sent as base64. */
export function savePdf(base64: string, filename: string) {
  const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Paying an invoice in one place, by bank transfer only. Arriving here from the email opens the payment straight
 * away: the bank account and the exact amount. The screen watches for the money by itself and the business goes live the moment it arrives.
 */
export function PayInvoice({ scope, invoice, onDone, onCancel }: { scope: Scope; invoice?: string | undefined; onDone?: () => void; onCancel?: () => void }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterInvoice), pay = useServerFn(quarterInvoicePay), check = useServerFn(quarterInvoiceCheck), file = useServerFn(quarterInvoiceFile), cancel = useServerFn(quarterInvoiceCancel);
  const view = useQuery({ queryKey: ["quarter-invoice", scope.partner ?? null, invoice ?? null], queryFn: () => load({ data: { ...scope, ...(invoice ? { invoice } : {}) } }), staleTime: 0 });
  const data = view.data && view.data.ok ? view.data : null;
  const [topup, setTopup] = useState<PublicTopup | null>(null);
  const [done, setDone] = useState<{ live: boolean } | null>(null);
  const [busy, setBusy] = useState(false), [getting, setGetting] = useState(false), [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const opened = useRef(false);
  const id = data?.invoice.id ?? null;
  const paid = done !== null || data?.invoice.status === "paid";
  const waiting = !paid && topup?.state === "waiting";

  async function finish(live: boolean) {
    setDone({ live });
    await Promise.all(["quarter-console", "quarter-invoice", "quarter-invoices", "quarter-credit", "quarter-product"].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  }
  /** Opens the bank account for exactly the invoice's amount. */
  async function transfer() {
    if (!id) return;
    setBusy(true); setError(null);
    try {
      const r = await pay({ data: { ...scope, invoice: id, key: crypto.randomUUID() } });
      if (!r.ok) setError(r.message);
      else if (r.state === "transfer") setTopup(r.topup);
      else await finish(false);
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }
  // Arriving with an invoice to pay opens the payment itself: no button to find first.
  useEffect(() => {
    if (!data || opened.current || data.invoice.status !== "open") return;
    opened.current = true;
    if (data.topup) setTopup(data.topup);
    else void transfer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // While the account is open the bank is asked every few seconds; the invoice is paid when the money is there.
  const poll = useQuery({
    queryKey: ["quarter-invoice-check", id ?? "", topup?.id ?? ""], enabled: waiting && Boolean(id), refetchInterval: () => topupPollMs(sentAt, Date.now()),
    refetchIntervalInBackground: false, refetchOnWindowFocus: "always", refetchOnReconnect: "always", retry: false, staleTime: 0, gcTime: 0,
    queryFn: () => check({ data: { ...scope, invoice: id ?? "", ...(topup ? { topup: topup.id } : {}) } }),
  });
  const seen = poll.data && poll.data.ok ? poll.data : null;
  useEffect(() => {
    if (!seen) return;
    if (seen.invoice.status === "paid" && !done) { void finish(seen.live); return; }
    if (seen.topup && topup && seen.topup.id === topup.id && seen.topup.state !== topup.state) setTopup(seen.topup);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [waiting]);

  // A press of "I've sent the money" is remembered across a refresh of the page.
  const openId = waiting ? topup?.id ?? null : null;
  useEffect(() => {
    if (!openId) return;
    try {
      const [was, at] = (window.sessionStorage.getItem(SENT_KEY) ?? "").split("|");
      if (was === openId && Number(at) > 0) setSentAt(Number(at));
    } catch { /* private browsing: the press is simply not remembered */ }
  }, [openId]);
  function sent(on: boolean) {
    const at = on ? Date.now() : null;
    setSentAt(at);
    try { if (at && topup) window.sessionStorage.setItem(SENT_KEY, `${topup.id}|${at}`); else window.sessionStorage.removeItem(SENT_KEY); } catch { /* as above */ }
    if (on) void poll.refetch();
  }
  /** Only a purchase the owner started themselves (credits) can be cancelled. A payment that already arrived is shown instead. */
  async function cancelPay() {
    if (!id || closing || !onCancel) return;
    setClosing(true); setError(null);
    try {
      const r = await cancel({ data: { ...scope, invoice: id, ...(topup ? { topup: topup.id } : {}) } });
      if (!r.ok) setError(r.message);
      else if (r.cancelled) { sent(false); await queryClient.invalidateQueries({ queryKey: ["quarter-credit"] }); onCancel(); }
      else await poll.refetch();
    } catch { setError("That could not be cancelled. Check your connection and try again."); }
    setClosing(false);
  }
  async function copy(what: string, text: string) {
    if (!(await toClipboard(text))) return;
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
  }
  async function download() {
    if (!id || getting) return;
    setGetting(true); setError(null);
    try {
      const r = await file({ data: { ...scope, invoice: id } });
      if (!r.ok) setError(r.message);
      else savePdf(r.base64, r.filename);
    } catch { setError("The invoice could not be downloaded. Try again."); }
    setGetting(false);
  }

  if (view.isPending) return <p role="status" className="text-sm text-muted-foreground">Opening your invoice…</p>;
  if (!data) return <section className={panel}><Empty title="Nothing to pay">{view.data && !view.data.ok && view.data.code !== "not_found" ? view.data.message : "You have no open invoice."}</Empty><Link to="/dashboard" search={scope} className={`${quietBtn} mt-4`}>Back to Home</Link></section>;
  const inv = data.invoice, amount = usd(inv.amount_usd), left = timeLeft(topup?.expires_at ?? null, now);
  const words = paidWords(inv.kind, inv.amount_usd, data.business, inv.kind === "launch" ? (done?.live === true || inv.went_live || data.live) : inv.kind === "credit" && inv.went_live === true);
  const unreachable = waiting && (poll.isError || (poll.data ? !poll.data.ok : false));

  return (
    <div className="qp">
      <section aria-labelledby="inv-h" className="qp-card" data-paid={paid}>
        <div className="qp-card-top">
          <h2 id="inv-h">Invoice {inv.number}</h2>
          <span className="qp-chip" data-paid={paid}>{paid ? "Paid" : "Due now"}</span>
        </div>
        <p className="qp-sum" data-testid="invoice-amount">{amount}</p>
        <p className="qp-for">{inv.description} · {data.business}</p>
        <div className="qp-card-foot">
          <span>Issued {when(inv.issued_at).split(",")[0]}</span>
          <button type="button" onClick={() => { void download(); }} disabled={getting}><Download size={16} aria-hidden="true" />{getting ? "Getting it…" : paid ? "Download receipt" : "Download invoice"}</button>
        </div>
      </section>

      <section aria-label="Payment" className={panel}>
        {paid ? (
          <div className="qd-pay-in space-y-5" data-testid="invoice-paid">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
              <span className="qd-pay-tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
              <div className="min-w-0">
                <p role="status" className="font-display text-lg font-bold tracking-[-0.02em] text-foreground">{words.title}</p>
                <p className="text-sm text-muted-foreground">Your receipt is in your email, and under Money, Invoices.</p>
              </div>
            </div>
            {onDone ? <button type="button" className={`${primaryBtn} h-12 w-full sm:w-auto`} onClick={onDone}>Done</button>
            : <Link to={afterPaidPath(inv.kind)} search={scope} className={`${primaryBtn} h-12 w-full sm:w-auto`}>{inv.kind === "domain" ? "Add your domain name" : inv.kind === "credit" ? "See your credits" : "Open your dashboard"}</Link>}
          </div>
        ) : waiting && topup?.account_number && sentAt === null ? (
          <div className="qd-pay-in space-y-4" data-testid="invoice-transfer">
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-muted/60">
              <PayRow label="Send exactly" value={naira(topup.amount_ngn)} big copyText={amountToPaste(topup.amount_ngn)} copyLabel="Amount" copied={copied === "amount"} onCopy={(t) => { void copy("amount", t); }} />
              <PayRow label="Account number" value={topup.account_number} big copyText={topup.account_number} copied={copied === "account"} onCopy={(t) => { void copy("account", t); }} />
              <PayRow label="Bank" value={topup.bank} copied={false} onCopy={() => undefined} />
              {topup.account_name ? <PayRow label="Account name" value={topup.account_name} copied={false} onCopy={() => undefined} /> : null}
            </div>
            <p role="status" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 text-sm text-muted-foreground">
              <span className="qd-pay-dot" aria-hidden="true" />
              <span>{unreachable ? "Can't reach the bank just now. Still trying." : <>Watching for your payment{left ? <> · closes in <span className="font-semibold text-foreground">{left}</span></> : null}</>}</span>
            </p>
            <button type="button" className={`${primaryBtn} h-12 w-full`} onClick={() => sent(true)}>I've sent the money</button>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {onCancel ? <button type="button" disabled={closing} className="inline-flex min-h-11 items-center text-sm font-semibold text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:opacity-50" onClick={() => { void cancelPay(); }}>{closing ? "Cancelling…" : "Cancel"}</button> : null}
          </div>
        ) : waiting && topup ? (
          <div className="qd-pay-in space-y-5" data-testid="invoice-confirming">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
              <span className="qd-pay-ring" aria-hidden="true" />
              <div className="min-w-0">
                <p role="status" className="font-display text-lg font-bold tracking-[-0.02em] text-foreground">Looking for {naira(topup.amount_ngn)}</p>
                <p className="text-sm text-muted-foreground">{unreachable ? "Can't reach the bank just now. Still trying." : "Usually under a minute. Nothing for you to do."}</p>
              </div>
            </div>
            <PaySteps done={false} last={inv.kind === "credit" ? "Credits added" : "Invoice paid"} />
            <p className="text-sm text-muted-foreground">You can leave this screen. Your invoice is paid as soon as the bank confirms.</p>
            <button type="button" className={quietBtn} onClick={() => sent(false)}>Show the account again</button>
          </div>
        ) : topup?.state === "checking" ? (
          <p role="status" className="text-sm text-foreground">A payment arrived, but not for the amount shown. Quarter is looking at it and will write to you.</p>
        ) : (
          <div className="space-y-3">
            <p role="status" className="text-sm text-muted-foreground">{busy ? "Opening your payment…" : topup?.state === "expired" ? "That account has closed. Open a new one to pay." : error ?? "Paid by bank transfer only."}</p>
            {busy ? null : <button type="button" className={`${primaryBtn} h-12 w-full sm:w-auto`} onClick={() => { setTopup(null); void transfer(); }}>Pay by bank transfer</button>}
          </div>
        )}
      </section>
    </div>
  );
}
