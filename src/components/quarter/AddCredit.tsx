import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { quarterInvoiceOpen } from "@/lib/quarter-console.functions";
import { creditsForPurchase, showCredits } from "@/lib/credit-units";
import { TOPUP_MAX_USD, TOPUP_MIN_USD, TOPUP_PRESETS, topupAmount } from "@/lib/topup-limits";
import { PayInvoice } from "./PayInvoice";
import { field, heading, panel, primaryBtn } from "./use-console";

/**
 * Buying credits: pick an amount or type your own, and Quarter opens an invoice for it. The invoice is paid by
 * bank transfer like every other, with the same PDF to download before and after. `resume` is the invoice of a
 * purchase started earlier whose bank account is still open.
 */
export function AddCredit({ scope, live, resume }: { scope: { partner?: string }; live: boolean; resume?: string | null }) {
  const queryClient = useQueryClient();
  const openFn = useServerFn(quarterInvoiceOpen);
  const [preset, setPreset] = useState<number | null>(TOPUP_PRESETS[0]);
  const [own, setOwn] = useState("");
  const [invoice, setInvoice] = useState<string | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usd = own ? topupAmount(own) : preset;

  // A purchase started earlier is shown again, unless the owner closed it on this visit.
  useEffect(() => { if (resume && !invoice && resume !== closed) setInvoice(resume); }, [resume, invoice, closed]);

  async function open() {
    if (usd === null) return;
    setBusy(true); setError(null);
    try {
      const r = await openFn({ data: { ...scope, kind: "credit", amount_usd: usd } });
      if (r.ok) setInvoice(r.invoice); else setError(r.message);
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }
  function again() {
    setClosed(invoice); setInvoice(null); setError(null);
    void queryClient.invalidateQueries({ queryKey: ["quarter-credit"] });
  }

  if (invoice && live) return <div data-testid="credit-invoice"><PayInvoice scope={scope} invoice={invoice} onDone={again} onCancel={again} /></div>;
  return (
    <section aria-labelledby="credit-h" className={panel}>
      <h2 id="credit-h" className={heading}>Buy credits</h2>
      {!live ? <p className="mt-3 text-sm text-muted-foreground">You can buy credits once Quarter approves this business.</p> : (
        <div className="mt-3 space-y-3">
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
            <input inputMode="numeric" maxLength={String(TOPUP_MAX_USD).length} placeholder={`${TOPUP_MIN_USD} to ${TOPUP_MAX_USD}`} value={own} aria-invalid={Boolean(own) && usd === null}
              onChange={(e) => { setOwn(e.target.value.replace(/\D/g, "")); setError(null); }} className={`${field} mt-1`} />
          </label>
          {own && usd === null ? <p role="alert" className="text-sm text-destructive">Enter a whole amount from ${TOPUP_MIN_USD} to ${TOPUP_MAX_USD}.</p>
          : own && usd !== null ? <p role="status" className="text-sm text-muted-foreground">You get <span className="font-semibold text-foreground">{showCredits(creditsForPurchase(usd))} credits</span>.</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="button" className={primaryBtn} disabled={busy || usd === null} onClick={() => { void open(); }}>{busy ? "Opening your invoice…" : usd === null ? "Pay by bank transfer" : `Buy ${showCredits(creditsForPurchase(usd))} credits for $${usd}`}</button>
          <p className="text-sm text-muted-foreground">Paid by bank transfer. You get an invoice and a receipt.</p>
        </div>
      )}
    </section>
  );
}
