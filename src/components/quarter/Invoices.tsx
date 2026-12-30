import { WindowPager, useWindow } from "@/components/Pager";
import { Link } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Download } from "lucide-react";
import { quarterInvoiceFile, quarterInvoices, quarterOwnerInvoiceFile, quarterOwnerInvoices } from "@/lib/quarter-console.functions";
import { usd } from "@/lib/quarter-invoice";
import { savePdf } from "./PayInvoice";
import { Empty } from "./Shell";
import { heading, panel, quietBtn, when } from "./use-console";

type Row = { id: string; number: string; description: string; amount_usd: string; status: "open" | "paid" | "void"; issued_at: string; paid_at: string | null; business?: string };

/**
 * Every invoice Quarter has issued: one business's own (under Money), or all of them for Quarter's owner. Each
 * can be downloaded as the same PDF, before it is paid and as the receipt after. An unpaid one opens its payment.
 */
export function Invoices({ scope, all }: { scope: { partner?: string }; all?: boolean }) {
  const mine = useServerFn(quarterInvoices), every = useServerFn(quarterOwnerInvoices);
  const file = useServerFn(quarterInvoiceFile), anyFile = useServerFn(quarterOwnerInvoiceFile);
  const [getting, setGetting] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ["quarter-invoices", all ? "all" : scope.partner ?? null],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const r = all ? await every({ data: pageParam ? { before: pageParam } : {} }) : await mine({ data: { ...scope, ...(pageParam ? { before: pageParam } : {}) } });
      if (!r.ok) throw new Error(r.message);
      return r;
    },
    getNextPageParam: (last) => last.next,
  });
  const rows = (list.data?.pages ?? []).flatMap((p) => p.rows as Row[]);

  const shown = useWindow(rows, { hasMore: Boolean(list.hasNextPage), fetchMore: () => list.fetchNextPage(), busy: list.isFetchingNextPage });

  async function download(id: string) {
    if (getting) return;
    setGetting(id); setError(null);
    try {
      const r = all ? await anyFile({ data: { invoice: id } }) : await file({ data: { ...scope, invoice: id } });
      if (r.ok) savePdf(r.base64, r.filename); else setError(r.message);
    } catch { setError("That could not be downloaded. Try again."); }
    setGetting(null);
  }

  return (
    <section aria-labelledby="invoices-h" className={panel}>
      <h2 id="invoices-h" className={heading}>Invoices</h2>
      {list.isPending ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p>
      : list.isError ? (
        <div className="mt-3 space-y-3">
          <p role="alert" className="text-sm text-destructive">We couldn't load the invoices.</p>
          <button type="button" className={quietBtn} onClick={() => { void list.refetch(); }}>Try again</button>
        </div>
      ) : rows.length === 0 ? <Empty title="No invoices yet">{all ? "Invoices appear here as businesses buy." : "Anything you buy from Quarter shows here, with its receipt."}</Empty> : (
        <>
          {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
          <ul className="qd-rows" data-testid="invoice-rows">
            {shown.slice.map((r) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3.5 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{all && r.business ? `${r.business} · ` : ""}{r.description}</p>
                  <p className="text-muted-foreground">{r.number} · {r.status === "paid" ? `Paid ${when(r.paid_at ?? r.issued_at).split(",")[0]}` : `Issued ${when(r.issued_at).split(",")[0]}`}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="qd-status" data-status={r.status === "paid" ? "active" : "testing"}>{r.status === "paid" ? "Paid" : "Not paid yet"}</span>
                    {r.status === "open" && !all ? <Link to="/dashboard/pay" search={{ ...scope, invoice: r.id }} className="font-semibold text-foreground underline underline-offset-4">Pay now</Link> : null}
                  </p>
                </div>
                <div className="grid shrink-0 justify-items-end gap-1.5">
                  <p className="font-semibold tabular-nums text-foreground">{usd(r.amount_usd)}</p>
                  <button type="button" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50" disabled={getting === r.id}
                    aria-label={`Download ${r.status === "paid" ? "receipt" : "invoice"} ${r.number}`} onClick={() => { void download(r.id); }}>
                    <Download size={15} aria-hidden="true" />{getting === r.id ? "Getting it…" : r.status === "paid" ? "Receipt" : "Invoice"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <WindowPager of={shown} label="Invoice pages" />
        </>
      )}
    </section>
  );
}
