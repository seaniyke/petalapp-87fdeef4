import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { quarterTopupCancel, quarterTopupCheck, quarterTopupStart } from "@/lib/quarter-console.functions";
import { creditsForPurchase, showCredits } from "@/lib/credit-units";
import { TOPUP_MAX_USD, TOPUP_MIN_USD, TOPUP_PRESETS, amountToPaste, timeLeft, topupAmount, topupPollMs } from "@/lib/topup-limits";
import type { PublicTopup } from "@/server/rails/credit-topup";
import { field, heading, naira, panel, primaryBtn, quietBtn } from "./use-console";

type Topup = PublicTopup;
const SENT_KEY = "quarter-topup-sent";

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

/**
 * Adding credit by bank transfer: pick an amount or type your own, pay the exact naira into the account shown,
 * and the credit appears by itself. The bank is asked every few seconds while the account is open; "I've sent
 * the money" only changes what is shown and how often it asks. `resume` is an account opened earlier that is
 * still waiting to be paid.
 */
export function AddCredit({ scope, live, resume }: { scope: { partner?: string }; live: boolean; resume?: Topup | null }) {
  const queryClient = useQueryClient();
  const start = useServerFn(quarterTopupStart), check = useServerFn(quarterTopupCheck), cancel = useServerFn(quarterTopupCancel);
  const [preset, setPreset] = useState<number | null>(TOPUP_PRESETS[0]);
  const [own, setOwn] = useState("");
  const [topup, setTopup] = useState<Topup | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const waiting = topup?.state === "waiting";
  const usd = own ? topupAmount(own) : preset;

  // An account opened earlier is shown again, unless the owner closed it on this visit.
  useEffect(() => { if (resume && !topup && resume.id !== closed) setTopup(resume); }, [resume, topup, closed]);

  // While the account is open, the bank is asked every few seconds whether the payment has arrived.
  const poll = useQuery({
    queryKey: ["quarter-topup", topup?.id ?? ""], enabled: waiting, refetchInterval: () => topupPollMs(sentAt, Date.now()),
    refetchIntervalInBackground: false, refetchOnWindowFocus: "always", refetchOnReconnect: "always", retry: false, staleTime: 0, gcTime: 0,
    queryFn: () => check({ data: { ...scope, id: topup?.id ?? "" } }),
  });
  const seen = poll.data && poll.data.ok ? poll.data.topup : null;
  useEffect(() => {
    if (!seen || !topup || seen.id !== topup.id || seen.state === topup.state) return;
    setTopup(seen);
    if (seen.state === "paid") {
      void queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
      void queryClient.invalidateQueries({ queryKey: ["quarter-credit"] });
    }
  }, [seen, topup, queryClient]);

  // The countdown, and a press of "I've sent the money" remembered across a refresh of the page.
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [waiting]);
  const openId = waiting ? topup?.id ?? null : null;
  useEffect(() => {
    if (!openId) return;
    try {
      const [id, at] = (window.sessionStorage.getItem(SENT_KEY) ?? "").split("|");
      if (id === openId && Number(at) > 0) setSentAt(Number(at));
    } catch { /* private browsing: the press is simply not remembered */ }
  }, [openId]);
  function sent(on: boolean) {
    const at = on ? Date.now() : null;
    setSentAt(at);
    try { if (at && topup) window.sessionStorage.setItem(SENT_KEY, `${topup.id}|${at}`); else window.sessionStorage.removeItem(SENT_KEY); } catch { /* as above */ }
    if (on) void poll.refetch();
  }

  async function open() {
    if (usd === null) return;
    setBusy(true); setError(null);
    try {
      const r = await start({ data: { ...scope, amount_usd: usd, key: crypto.randomUUID() } });
      if (r.ok) setTopup(r.topup); else setError(r.message);
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }
  async function copy(what: string, text: string) {
    if (!(await toClipboard(text))) return; // the details stay on screen to type
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
  }
  const again = () => { setClosed(topup?.id ?? null); setTopup(null); setError(null); setCopied(null); sent(false); };
  // Cancelling is saved, so the account does not come back after a refresh. A payment that had already arrived is shown instead.
  async function cancelPay() {
    if (!topup || closing) return;
    setClosing(true); setError(null);
    try {
      const r = await cancel({ data: { ...scope, id: topup.id } });
      if (!r.ok) setError(r.message);
      else if (r.cancelled) { again(); void queryClient.invalidateQueries({ queryKey: ["quarter-credit"] }); }
      else {
        setTopup(r.topup);
        if (r.topup.state === "paid") { void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); void queryClient.invalidateQueries({ queryKey: ["quarter-credit"] }); }
      }
    } catch { setError("That could not be cancelled. Check your connection and try again."); }
    setClosing(false);
  }
  const left = timeLeft(topup?.expires_at ?? null, now);
  const unreachable = waiting && (poll.isError || (poll.data ? !poll.data.ok : false));

  return (
    <section aria-labelledby="credit-h" className={panel}>
      <h2 id="credit-h" className={heading}>{waiting ? "Pay by bank transfer" : "Buy credits"}</h2>
      {!live ? <p className="mt-3 text-sm text-muted-foreground">You can buy credits once Quarter approves this business.</p>
      : waiting && topup?.account_number && sentAt === null ? (
        <div className="qd-pay-in mt-4 space-y-4" data-testid="topup-account">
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
          <button type="button" disabled={closing} className="inline-flex min-h-11 items-center text-sm font-semibold text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:opacity-50" onClick={() => { void cancelPay(); }}>{closing ? "Cancelling…" : "Cancel"}</button>
        </div>
      ) : waiting && topup ? (
        <div className="qd-pay-in mt-4 space-y-5" data-testid="topup-confirming">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
            <span className="qd-pay-ring" aria-hidden="true" />
            <div className="min-w-0">
              <p role="status" className="font-display text-lg font-bold tracking-[-0.02em] text-foreground">Looking for {naira(topup.amount_ngn)}</p>
              <p className="text-sm text-muted-foreground">{unreachable ? "Can't reach the bank just now. Still trying." : "Usually under a minute. Nothing for you to do."}</p>
            </div>
          </div>
          <PaySteps done={false} />
          <p className="text-sm text-muted-foreground">You can leave this screen. {showCredits(topup.credits)} credits are added as soon as the bank confirms.</p>
          <button type="button" className={quietBtn} onClick={() => sent(false)}>Show the account again</button>
        </div>
      ) : topup?.state === "paid" ? (
        <div className="qd-pay-in mt-4 space-y-5" data-testid="topup-paid">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
            <span className="qd-pay-tick" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </span>
            <div className="min-w-0">
              <p role="status" className="font-display text-lg font-bold tracking-[-0.02em] text-foreground">{naira(topup.amount_ngn)} received</p>
              <p className="text-sm text-muted-foreground">{showCredits(topup.credits)} credits added.</p>
            </div>
          </div>
          <PaySteps done />
          <button type="button" className={`${primaryBtn} h-12 w-full sm:w-auto`} onClick={again}>Done</button>
        </div>
      ) : topup?.state === "checking" ? (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm text-foreground">A payment arrived, but not for the amount shown. Quarter is looking at it and will add the credit or return the money.</p>
          <button type="button" className={quietBtn} onClick={again}>Close</button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {topup ? <p role="status" className="text-sm text-muted-foreground">{topup.state === "expired" ? "That account has closed. Start again to get a new one." : "That account could not be opened. Start again."}</p> : null}
          <div role="group" aria-label="Credits to buy" className="grid grid-cols-4 gap-2">
            {TOPUP_PRESETS.map((a) => (
              <button key={a} type="button" aria-pressed={!own && preset === a} onClick={() => { setPreset(a); setOwn(""); setError(null); }}
                aria-label={`${creditsForPurchase(a)} credits for $${a}`}
                className={`rounded-lg border px-1 py-2.5 text-center transition-colors ${!own && preset === a ? "border-foreground bg-foreground text-background" : "border-foreground/20 text-foreground hover:border-foreground"}`}>
                <span className="block text-base font-bold leading-tight tabular-nums">{showCredits(creditsForPurchase(a))}</span>
                <span className="block text-xs font-medium opacity-70">${a}</span>
              </button>
            ))}
          </div>
          <label className="block text-sm text-foreground">Or your own amount, in dollars
            <input inputMode="numeric" maxLength={3} placeholder={`${TOPUP_MIN_USD} to ${TOPUP_MAX_USD}`} value={own} aria-invalid={Boolean(own) && usd === null}
              onChange={(e) => { setOwn(e.target.value.replace(/\D/g, "")); setError(null); }} className={`${field} mt-1`} />
          </label>
          {own && usd === null ? <p role="alert" className="text-sm text-destructive">Enter a whole amount from ${TOPUP_MIN_USD} to ${TOPUP_MAX_USD}.</p>
          : own && usd !== null ? <p role="status" className="text-sm text-muted-foreground">You get <span className="font-semibold text-foreground">{showCredits(creditsForPurchase(usd))} credits</span>.</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="button" className={primaryBtn} disabled={busy || usd === null} onClick={() => { void open(); }}>{busy ? "Opening…" : usd === null ? "Pay by bank transfer" : `Buy ${showCredits(creditsForPurchase(usd))} credits for $${usd}`}</button>
        </div>
      )}
    </section>
  );
}
