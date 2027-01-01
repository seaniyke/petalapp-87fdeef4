import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { quarterOwnerSaveLimits } from "@/lib/quarter-console.functions";
import { LEVEL_FIELDS, LEVEL_PROOF, WALLET_FIELDS, limitForm, limitText, limitsFrom, limitsLine, opensLine, type LimitField, type LimitForm } from "@/lib/quarter-limits";
import { toast } from "@/lib/notify";
import { heading, field, panel, primaryBtn, quietBtn } from "@/components/quarter/use-console";

type Limits = Record<string, string | null>;
export type LevelLimitsRow = { level: number; name: string; opens: string[]; limits: Limits };

/** Each level's limits and the verified wallet's, with a change form that opens in place. */
export function LimitsView({ levels, wallet }: { levels: readonly LevelLimitsRow[]; wallet: { limits: Limits } | null }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <section aria-labelledby="levels-h" className={panel}>
        <h2 id="levels-h" className={heading}>Customer levels</h2>
        <p className="mt-1 text-sm text-muted-foreground">A change applies to every business within a minute.</p>
        <ul className="qd-rows -mb-2">
          {levels.map((l) => {
            const id = `level-${l.level}`;
            return (
              <li key={id} className="py-4" data-testid="limit-row">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground"><span className="text-muted-foreground">Level {l.level}</span> · {l.name}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{LEVEL_PROOF[l.level] ?? ""}</p>
                  </div>
                  <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>{open === id ? "Close" : "Change"}</button>
                </div>
                <Figures fields={LEVEL_FIELDS} limits={l.limits} columns="grid-cols-3" />
                {l.opens.length ? <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{opensLine(l.opens)}</p> : null}
                {open === id ? <LimitEditor title={`Level ${l.level} (${l.name})`} fields={LEVEL_FIELDS} limits={l.limits} level={l.level} done={() => setOpen(null)} /> : null}
              </li>
            );
          })}
        </ul>
      </section>
      {wallet ? (
        <section aria-labelledby="wallet-h" className={panel}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <h2 id="wallet-h" className={heading}>Verified wallet</h2>
              <p className="mt-1 text-sm text-muted-foreground">ID checked, no bank account.</p>
            </div>
            <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === "wallet"} onClick={() => setOpen(open === "wallet" ? null : "wallet")}>{open === "wallet" ? "Close" : "Change"}</button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Opens bills, sending to other customers, withdrawing to their own bank and a dollar card.</p>
          <Figures fields={WALLET_FIELDS} limits={wallet.limits} columns="grid-cols-2" />
          {open === "wallet" ? <LimitEditor title="Verified wallet" fields={WALLET_FIELDS} limits={wallet.limits} done={() => setOpen(null)} /> : null}
        </section>
      ) : null}
    </>
  );
}

function Figures({ fields, limits, columns }: { fields: readonly LimitField[]; limits: Limits; columns: string }) {
  return (
    <dl className={`mt-4 grid ${columns} gap-x-3 gap-y-4`}>
      {fields.map((f) => (
        <div key={f.key} className="min-w-0">
          <dt className="text-xs leading-snug text-muted-foreground">{f.short}</dt>
          <dd className="mt-1 break-words text-[15px] font-semibold tabular-nums tracking-[-0.01em] text-foreground">{limitText(limits[f.key], f.sign)}</dd>
        </div>
      ))}
    </dl>
  );
}

function LimitEditor({ title, fields, limits, level, done }: { title: string; fields: readonly LimitField[]; limits: Limits; level?: number; done: () => void }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterOwnerSaveLimits);
  const [form, setForm] = useState<LimitForm>(() => limitForm(fields, limits));
  const [review, setReview] = useState<Limits | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);

  async function submit() {
    const built = limitsFrom(fields, form);
    if (!built.ok) { setError(built.message); return; }
    if (!review) { setReview(built.limits); return; }
    setBusy(true); setError(null);
    try {
      const r = await save({ data: { ...(level === undefined ? {} : { level }), limits: built.limits } });
      if (r.ok) { toast.success("Limits saved"); await queryClient.invalidateQueries({ queryKey: ["quarter-limits"] }); done(); }
      else setError(r.message);
    } catch { setError("Those limits could not be saved. Nothing changed."); }
    setBusy(false);
  }

  return (
    <div className="qd-inline-form">
      <div className="qd-form-grid">
        {fields.map((f) => (
          <label key={f.key} className="block text-sm text-foreground">{f.label} ({f.sign})
            <input inputMode="decimal" placeholder="No limit" value={form[f.key] ?? ""} className={`${field} mt-1.5 tabular-nums`}
              onChange={(e) => { setForm({ ...form, [f.key]: e.target.value.replace(/[^\d.,]/g, "") }); setReview(null); setError(null); }} />
          </label>
        ))}
      </div>
      <p className="text-[13px] text-muted-foreground">Leave a box empty for no limit. Enter 0 to allow none.</p>
      {review ? <p role="status" className="qd-review">{title}. {limitsLine(fields, review)}.</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void submit(); }}>{busy ? "Saving…" : review ? "Yes, save" : "Review"}</button>
        <button type="button" className={quietBtn} disabled={busy} onClick={done}>Cancel</button>
      </div>
    </div>
  );
}
