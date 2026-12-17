import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { quarterTopupCheck, quarterTopupStart } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { TOPUP_MAX_USD, TOPUP_MIN_USD, TOPUP_PRESETS, topupAmount } from "@/lib/topup-limits";
import type { PublicTopup } from "@/server/rails/credit-topup";
import { field, heading, naira, panel, primaryBtn, quietBtn } from "./use-console";

type Topup = PublicTopup;
const closes = (v: string | null) => (v ? new Date(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");

/**
 * Adding credit by bank transfer: pick an amount or type your own, pay the exact naira into the account shown,
 * and the credit appears. `resume` is an account opened earlier that is still waiting to be paid.
 */
export function AddCredit({ scope, live, resume }: { scope: { partner?: string }; live: boolean; resume?: Topup | null }) {
  const queryClient = useQueryClient();
  const start = useServerFn(quarterTopupStart), check = useServerFn(quarterTopupCheck);
  const [preset, setPreset] = useState<number | null>(TOPUP_PRESETS[0]);
  const [own, setOwn] = useState("");
  const [topup, setTopup] = useState<Topup | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const waiting = topup?.state === "waiting";
  const usd = own ? topupAmount(own) : preset;

  // An account opened earlier is shown again, unless the owner closed it on this visit.
  useEffect(() => { if (resume && !topup && resume.id !== closed) setTopup(resume); }, [resume, topup, closed]);

  // While the account is open, the bank is asked every few seconds whether the payment has arrived.
  const poll = useQuery({
    queryKey: ["quarter-topup", topup?.id ?? ""], enabled: waiting, refetchInterval: 6000, refetchIntervalInBackground: false,
    queryFn: () => check({ data: { ...scope, id: topup?.id ?? "" } }),
  });
  const seen = poll.data && poll.data.ok ? poll.data.topup : null;
  useEffect(() => {
    if (!seen || !topup || seen.id !== topup.id || seen.state === topup.state) return;
    setTopup(seen);
    if (seen.state === "paid") {
      toast.success(`$${seen.amount_usd} of credit added`);
      void queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
      void queryClient.invalidateQueries({ queryKey: ["quarter-credit"] });
    }
  }, [seen, topup, queryClient]);

  async function open() {
    if (usd === null) return;
    setBusy(true); setError(null);
    try {
      const r = await start({ data: { ...scope, amount_usd: usd, key: crypto.randomUUID() } });
      if (r.ok) setTopup(r.topup); else setError(r.message);
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* the number is on screen to type */ }
  }
  const again = () => { setClosed(topup?.id ?? null); setTopup(null); setError(null); setCopied(false); };

  return (
    <section aria-labelledby="credit-h" className={panel}>
      <h2 id="credit-h" className={heading}>Add credit</h2>
      {!live ? <p className="mt-3 text-sm text-muted-foreground">You can add credit once Quarter approves this business.</p>
      : waiting && topup?.account_number ? (
        <div className="mt-3 space-y-3" data-testid="topup-account">
          <p className="text-sm text-muted-foreground">Send exactly <strong className="font-semibold text-foreground">{naira(topup.amount_ngn)}</strong> by bank transfer to</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg bg-muted p-3">
            <div className="min-w-0">
              <p className="font-mono text-xl font-semibold tracking-[0.06em] text-foreground">{topup.account_number}</p>
              <p className="truncate text-sm text-muted-foreground">{topup.bank}{topup.account_name ? ` · ${topup.account_name}` : ""}</p>
            </div>
            <button type="button" className={`${quietBtn} shrink-0`} onClick={() => { void copy(topup.account_number ?? ""); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <p role="status" className="text-sm text-muted-foreground">Open until {closes(topup.expires_at)}. ${topup.amount_usd} of credit shows here once the payment arrives.</p>
          <button type="button" className={quietBtn} onClick={again}>Close</button>
        </div>
      ) : topup?.state === "paid" ? (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm text-foreground">Payment received. ${topup.amount_usd} of credit was added.</p>
          <button type="button" className={quietBtn} onClick={again}>Add more</button>
        </div>
      ) : topup?.state === "checking" ? (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm text-foreground">A payment arrived, but not for the amount shown. Quarter is looking at it and will add the credit or return the money.</p>
          <button type="button" className={quietBtn} onClick={again}>Close</button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {topup ? <p role="status" className="text-sm text-muted-foreground">{topup.state === "expired" ? "That account has closed. Start again to get a new one." : "That account could not be opened. Start again."}</p> : null}
          <div role="group" aria-label="Amount of credit" className="grid grid-cols-4 gap-2">
            {TOPUP_PRESETS.map((a) => (
              <button key={a} type="button" aria-pressed={!own && preset === a} onClick={() => { setPreset(a); setOwn(""); setError(null); }}
                className={`h-11 rounded-lg border text-sm font-semibold transition-colors ${!own && preset === a ? "border-foreground bg-foreground text-background" : "border-foreground/20 text-foreground hover:border-foreground"}`}>${a}</button>
            ))}
          </div>
          <label className="block text-sm text-foreground">Or your own amount, in dollars
            <input inputMode="numeric" maxLength={3} placeholder={`${TOPUP_MIN_USD} to ${TOPUP_MAX_USD}`} value={own} aria-invalid={Boolean(own) && usd === null}
              onChange={(e) => { setOwn(e.target.value.replace(/\D/g, "")); setError(null); }} className={`${field} mt-1`} />
          </label>
          {own && usd === null ? <p role="alert" className="text-sm text-destructive">Enter a whole amount from ${TOPUP_MIN_USD} to ${TOPUP_MAX_USD}.</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="button" className={primaryBtn} disabled={busy || usd === null} onClick={() => { void open(); }}>{busy ? "Opening…" : usd === null ? "Pay by bank transfer" : `Pay $${usd} by bank transfer`}</button>
        </div>
      )}
    </section>
  );
}
