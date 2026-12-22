import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { quarterOwnerPrices, quarterOwnerSavePrice } from "@/lib/quarter-console.functions";
import { PRICE_FIELDS, PRICE_NAME, priceForm, priceLine, priceRule, priceSign, type PriceForm, type PriceRule } from "@/lib/quarter-prices";
import { toast } from "@/lib/notify";
import { Empty, OwnerTabs, PageHead } from "@/components/quarter/Shell";
import { field, panel, primaryBtn, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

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
    <div className="space-y-5">
      <PageHead title="Prices" sub="Your charges across every business." />
      <OwnerTabs scope={c.scope} on="prices" />
      <section aria-labelledby="prices-h" className={panel}>
        <h2 id="prices-h" className="sr-only">Quarter's prices</h2>
        {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p>
          : list.isError || list.data?.ok === false ? <p role="alert" className="text-sm text-destructive">The prices could not be loaded. Refresh to try again.</p>
          : rows.length === 0 ? <Empty title="No prices yet" />
          : (
            <ul className="qd-rows -my-2">
              {rows.map((r) => (
                <li key={r.operation} className="py-4" data-testid="price-row">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{PRICE_NAME[r.operation] ?? r.operation}</p>
                      <p className="mt-1 break-words text-sm tabular-nums text-muted-foreground">{priceLine(r.operation, r.rule)}</p>
                    </div>
                    <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === r.operation} onClick={() => setOpen(open === r.operation ? null : r.operation)}>{open === r.operation ? "Close" : "Change"}</button>
                  </div>
                  {open === r.operation ? <PriceEditor operation={r.operation} rule={r.rule} done={() => setOpen(null)} /> : null}
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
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
    <div className="qd-inline-form">
      {shown.length ? (
        <div className="qd-form-grid">
          {shown.map((f) => (
            <label key={f.key} className="block text-sm text-foreground">{f.label}{f.kind === "money" ? ` (${sign.trim()})` : ""}
              <input inputMode="decimal" value={form.values[f.key] ?? ""} onChange={(e) => edit({ ...form, values: { ...form.values, [f.key]: e.target.value.replace(/[^\d.]/g, "") } })} className={`${field} mt-1.5`} />
            </label>
          ))}
        </div>
      ) : null}
      {form.bands ? (
        <div className="space-y-3">
          {form.bands.map((b, i) => (
            <div key={i} className="qd-band">
              <label>From ({sign.trim()})<input aria-label={`Band ${i + 1} starts at`} inputMode="decimal" value={b.from} onChange={(e) => band(i, "from", e.target.value)} className={field} /></label>
              <label>Fee<input aria-label={`Band ${i + 1} fee`} inputMode="decimal" value={b.fee} onChange={(e) => band(i, "fee", e.target.value)} className={field} /></label>
              <label>Quarter's part<input aria-label={`Band ${i + 1} Quarter's part`} inputMode="decimal" value={b.platform} onChange={(e) => band(i, "platform", e.target.value)} className={field} /></label>
              <button type="button" aria-label={`Remove band ${i + 1}`} className="qd-band-remove" disabled={(form.bands?.length ?? 0) <= 1} onClick={() => edit({ ...form, bands: (form.bands ?? []).filter((_, n) => n !== i) })}>×</button>
            </div>
          ))}
          <button type="button" className={quietBtn} disabled={(form.bands?.length ?? 0) >= 20} onClick={() => edit({ ...form, bands: [...(form.bands ?? []), { from: "", fee: "", platform: "" }] })}>Add a band</button>
        </div>
      ) : null}
      {form.platformOnly ? <p className="text-sm text-muted-foreground">This one is always all Quarter's.</p> : null}
      {review ? <p role="status" className="qd-review">{PRICE_NAME[operation] ?? operation}: {priceLine(operation, review)}. Applies to every business.</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void submit(); }}>{busy ? "Saving…" : review ? "Yes, save" : "Review"}</button>
        <button type="button" className={quietBtn} disabled={busy} onClick={done}>Cancel</button>
      </div>
    </div>
  );
}
