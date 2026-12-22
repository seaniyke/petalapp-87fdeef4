import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { quarterOwnerPrices, quarterOwnerSavePrice } from "@/lib/quarter-console.functions";
import { PRICE_FIELDS, PRICE_NAME, priceForm, priceLine, priceRule, priceSign, type PriceForm, type PriceRule } from "@/lib/quarter-prices";
import { toast } from "@/lib/notify";
import { field, heading, panel, primaryBtn, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Quarter's prices", DESCRIPTION = "What Quarter charges for each service, edited by Quarter's owner.";
export const Route = createFileRoute("/dashboard/prices")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PricesPage,
});

/** Quarter's own price for each service. Only Quarter's owner sees it; a business sets its own price in its Settings. */
function PricesPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterOwnerPrices);
  const admin = c.data?.access.admin === true;
  const list = useQuery({ queryKey: ["quarter-prices"], queryFn: () => load(), enabled: admin });
  const [open, setOpen] = useState<string | null>(null);
  if (!c.data) return null;
  if (!admin) return <p className="text-sm text-muted-foreground">This page is for Quarter's owner.</p>;
  const rows = list.data?.rows ?? [];
  return (
    <section aria-labelledby="prices-h" className={panel}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h1 id="prices-h" className={heading}>Quarter's prices</h1>
        <Link to="/dashboard/businesses" search={c.scope} className={`${quietBtn} shrink-0`}>Businesses</Link>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">What Quarter charges. A change is in force within a minute, for every business.</p>
      {list.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
        : list.isError || list.data?.ok === false ? <p role="alert" className="mt-4 text-sm text-destructive">The prices could not be loaded. Refresh to try again.</p>
        : (
          <ul className="mt-3 divide-y divide-border">
            {rows.map((r) => (
              <li key={r.operation} className="py-3" data-testid="price-row">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{PRICE_NAME[r.operation] ?? r.operation}</p>
                    <p className="truncate text-sm tabular-nums text-muted-foreground">{priceLine(r.operation, r.rule)}</p>
                  </div>
                  <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === r.operation} onClick={() => setOpen(open === r.operation ? null : r.operation)}>{open === r.operation ? "Close" : "Change"}</button>
                </div>
                {open === r.operation ? <PriceEditor operation={r.operation} rule={r.rule} done={() => setOpen(null)} /> : null}
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

function PriceEditor({ operation, rule, done }: { operation: string; rule: PriceRule; done: () => void }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterOwnerSavePrice);
  const [form, setForm] = useState<PriceForm>(() => priceForm(rule));
  const [review, setReview] = useState<PriceRule | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const sign = priceSign(operation);
  const edit = (next: PriceForm) => { setForm(next); setReview(null); setError(null); };
  const shown = PRICE_FIELDS.filter((f) => form.values[f.key] !== undefined);
  const band = (i: number, key: "from" | "fee" | "platform", v: string) => edit({ ...form, bands: (form.bands ?? []).map((b, n) => (n === i ? { ...b, [key]: v.replace(/[^\d.]/g, "") } : b)) });

  async function submit() {
    const built = priceRule(form);
    if (!built.ok) { setError(built.message); return; }
    if (!review) { setReview(built.rule); return; }
    setBusy(true); setError(null);
    try {
      const r = await save({ data: { operation, rule: built.rule } });
      if (r.ok) { toast.success("Price saved"); await queryClient.invalidateQueries({ queryKey: ["quarter-prices"] }); done(); }
      else setError(r.message);
    } catch { setError("That price could not be saved. Nothing changed."); }
    setBusy(false);
  }

  return (
    <div className="mt-3 rounded-lg bg-muted p-3">
      {shown.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.map((f) => (
            <label key={f.key} className="block text-sm text-foreground">{f.label}{f.kind === "money" ? ` (${sign.trim()})` : ""}
              <input inputMode="decimal" value={form.values[f.key] ?? ""} onChange={(e) => edit({ ...form, values: { ...form.values, [f.key]: e.target.value.replace(/[^\d.]/g, "") } })} className={`${field} mt-1`} />
            </label>
          ))}
        </div>
      ) : null}
      {form.bands ? (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-2 text-sm text-muted-foreground"><span>From ({sign.trim()})</span><span>Fee</span><span>Quarter's part</span><span className="w-9" /></div>
          {form.bands.map((b, i) => (
            <div key={i} className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-2">
              <input aria-label={`Band ${i + 1} starts at`} inputMode="decimal" value={b.from} onChange={(e) => band(i, "from", e.target.value)} className={field} />
              <input aria-label={`Band ${i + 1} fee`} inputMode="decimal" value={b.fee} onChange={(e) => band(i, "fee", e.target.value)} className={field} />
              <input aria-label={`Band ${i + 1} Quarter's part`} inputMode="decimal" value={b.platform} onChange={(e) => band(i, "platform", e.target.value)} className={field} />
              <button type="button" aria-label={`Remove band ${i + 1}`} className="h-11 w-9 rounded-lg text-lg text-muted-foreground hover:text-foreground disabled:opacity-40" disabled={(form.bands?.length ?? 0) <= 1} onClick={() => edit({ ...form, bands: (form.bands ?? []).filter((_, n) => n !== i) })}>×</button>
            </div>
          ))}
          <button type="button" className="text-sm font-semibold text-foreground underline underline-offset-4" disabled={(form.bands?.length ?? 0) >= 20} onClick={() => edit({ ...form, bands: [...(form.bands ?? []), { from: "", fee: "", platform: "" }] })}>Add a band</button>
        </div>
      ) : null}
      {form.platformOnly ? <p className="mt-3 text-sm text-muted-foreground">This one is always all Quarter's.</p> : null}
      {review ? <p role="status" className="mt-3 text-sm font-semibold text-foreground">{PRICE_NAME[operation] ?? operation} becomes: {priceLine(operation, review)}. Every business is charged this from now.</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void submit(); }}>{busy ? "Saving…" : review ? "Yes, save" : "Save"}</button>
        <button type="button" className={quietBtn} disabled={busy} onClick={done}>Cancel</button>
      </div>
    </div>
  );
}
