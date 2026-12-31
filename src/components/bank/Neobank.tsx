import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, BarChart3, Trash2 } from "lucide-react";
import { WindowPager, useWindow } from "@/components/Pager";
import type { HistoryLine } from "@/lib/bank-history";
import { initialsOf, summarizeSpending, type Beneficiary } from "@/lib/quarter-neobank";
import { LIST_PAGE } from "@/lib/paging";
import { Group, Row, Sheet, cx, naira, useAct } from "./kit";
import type { Prefill } from "./Pay";

/** Saved transfer recipients ("Send again"): up to 4 on Home, paged in the sheet, tap any to pre-fill Send. */
export function QuickRecipients({ stamp, onPick }: { stamp: unknown; onPick: (fill: Prefill) => void }) {
  const act = useAct();
  const [items, setItems] = useState<Beneficiary[] | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(() => {
    act("beneficiaries.list", {}).then((r) => {
      if (r && Array.isArray(r.items)) setItems(r.items as Beneficiary[]);
    }, () => {});
  }, [act]);

  useEffect(() => { load(); }, [load, stamp]);

  const remove = async (id: string) => {
    if (removing) return;
    setRemoving(id);
    const r = await act("beneficiaries.remove", { id });
    if (r?.ok) setItems((was) => (was ? was.filter((b) => b.id !== id) : was));
    setRemoving(null);
  };

  const pick = (b: Beneficiary) => {
    setAllOpen(false);
    onPick({ bank_code: b.bank_code, bank_name: b.bank_name, account_number: b.account_number });
  };

  const paged = useWindow(items ?? [], { resetKey: items?.length ?? 0 });
  if (!items || items.length === 0) return null;

  return (
    <>
      <div className="qb-rise" style={{ animationDelay: "90ms" }}>
        <Group title="Send again" action={items.length > LIST_PAGE ? <button type="button" onClick={() => setAllOpen(true)} className="qb-press rounded-lg px-2 py-1 text-[14px] font-bold text-foreground">See all</button> : undefined}>
          {items.slice(0, LIST_PAGE).map((b) => (
            <Row key={b.id} icon={<span className="text-[13px] font-extrabold">{initialsOf(b.account_name)}</span>}
              title={b.account_name} sub={`${b.bank_name} · ${b.account_number}`} onClick={() => pick(b)} />
          ))}
        </Group>
      </div>
      <Sheet open={allOpen} onClose={() => setAllOpen(false)} title="Saved recipients">
        <div className="flex flex-col gap-3 pb-2">
          {items.length ? (
            <Group>
              {paged.slice.map((b) => (
                <Row key={b.id} icon={<span className="text-[13px] font-extrabold">{initialsOf(b.account_name)}</span>}
                  title={b.account_name} sub={`${b.bank_name} · ${b.account_number}`} onClick={() => pick(b)}
                  right={<button type="button" aria-label={`Remove ${b.account_name}`} disabled={removing === b.id}
                    onClick={(e) => { e.stopPropagation(); void remove(b.id); }}
                    className="qb-press flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
                    <Trash2 className="h-4 w-4" />
                  </button>} />
              ))}
              <WindowPager of={paged} label="Saved recipients pages" className="px-4 py-2.5" />
            </Group>
          ) : <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">People you send money to will appear here.</p>}
        </div>
      </Sheet>
    </>
  );
}

/** Monthly personal finance summary: Money in, Money out, and categorized spending breakdown. */
export function SpendingCard({ stamp, fallback }: { stamp: unknown; fallback: HistoryLine[] | null | undefined }) {
  const act = useAct();
  const [lines, setLines] = useState<HistoryLine[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    act("activity.list", { page: 0 }).then((r) => {
      if (live && r && Array.isArray(r.lines)) setLines(r.lines as HistoryLine[]);
    }, () => {});
    return () => { live = false; };
  }, [act, stamp]);

  const summary = useMemo(() => summarizeSpending(lines ?? fallback ?? [], Date.now()), [lines, fallback]);
  if (summary.count === 0) return null;

  return (
    <>
      <section aria-label="This month" className="qb-rise rounded-[22px] bg-card p-4 shadow-(--qb-shadow)" style={{ animationDelay: "120ms" }}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="inline-flex items-center gap-2 text-[14px] font-bold text-foreground">
            <BarChart3 className="h-4 w-4 text-muted-foreground" />{summary.monthLabel}
          </p>
          <button type="button" onClick={() => setOpen(true)} className="qb-press rounded-lg px-2 py-1 text-[13.5px] font-bold text-foreground">Breakdown</button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-muted/70 px-3.5 py-2.5">
            <p className="inline-flex items-center gap-1 text-[12px] font-semibold text-muted-foreground"><ArrowDownLeft className="h-3.5 w-3.5 text-[var(--qb-good)]" />Money in</p>
            <p className="mt-0.5 truncate text-[16px] font-extrabold tabular-nums text-foreground">{naira(summary.moneyIn)}</p>
          </div>
          <div className="rounded-2xl bg-muted/70 px-3.5 py-2.5">
            <p className="inline-flex items-center gap-1 text-[12px] font-semibold text-muted-foreground"><ArrowUpRight className="h-3.5 w-3.5" />Money out</p>
            <p className="mt-0.5 truncate text-[16px] font-extrabold tabular-nums text-foreground">{naira(summary.moneyOut)}</p>
          </div>
        </div>
        {summary.categories.length > 0 ? (
          <div className="mt-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12.5px] text-muted-foreground">
              <span>Top spend: <strong className="font-semibold text-foreground">{summary.categories[0]!.label}</strong></span>
              <span className="tabular-nums font-semibold text-foreground">{summary.categories[0]!.pct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-[var(--qb-brand)] transition-all" style={{ width: `${Math.min(100, summary.categories[0]!.pct)}%` }} />
            </div>
          </div>
        ) : null}
      </section>

      <Sheet open={open} onClose={() => setOpen(false)} title={`${summary.monthLabel} summary`}>
        <div className="flex flex-col gap-4 pb-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-muted px-4 py-3">
              <p className="text-[12px] font-semibold text-muted-foreground">Money in</p>
              <p className="mt-1 text-[18px] font-extrabold tabular-nums text-[var(--qb-good)]">+{naira(summary.moneyIn)}</p>
            </div>
            <div className="rounded-2xl bg-muted px-4 py-3">
              <p className="text-[12px] font-semibold text-muted-foreground">Money out</p>
              <p className="mt-1 text-[18px] font-extrabold tabular-nums text-foreground">−{naira(summary.moneyOut)}</p>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-card px-4 py-3 shadow-(--qb-shadow)">
            <span className="text-[14px] font-semibold text-muted-foreground">Net this month</span>
            <span className={cx("text-[16px] font-extrabold tabular-nums", summary.net >= 0 ? "text-[var(--qb-good)]" : "text-foreground")}>
              {summary.net >= 0 ? "+" : "−"}{naira(Math.abs(summary.net))}
            </span>
          </div>
          {summary.categories.length > 0 ? (
            <div className="flex flex-col gap-3 rounded-[22px] bg-card p-4 shadow-(--qb-shadow)">
              <p className="text-[14px] font-bold text-foreground">Where your money went</p>
              {summary.categories.map((c) => (
                <div key={c.key} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[13.5px]">
                    <span className="font-semibold text-foreground">{c.label} <span className="font-normal text-muted-foreground">({c.count})</span></span>
                    <span className="font-bold tabular-nums text-foreground">{naira(c.amount)} · {c.pct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-[var(--qb-brand)]" style={{ width: `${Math.min(100, c.pct)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">No outgoing spending recorded yet this month.</p>}
        </div>
      </Sheet>
    </>
  );
}