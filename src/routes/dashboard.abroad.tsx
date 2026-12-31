import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { StepPager } from "@/components/Pager";
import { LIST_PAGE, pageCountOf } from "@/lib/paging";
import { quarterRemit } from "@/lib/quarter-console.functions";
import type { DeskRow } from "@/lib/quarter-remit";
import { CustomerTabs, Empty, PageHead, useSlider } from "@/components/quarter/Shell";
import { naira, panel, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Abroad | Quarter";
const DESCRIPTION = "Money your customers received from abroad and sent abroad on Quarter: what is waiting, what was paid out and what you earned.";

export const Route = createFileRoute("/dashboard/abroad")({
  validateSearch: (s: Record<string, unknown>): { partner?: string; side?: "out"; page?: number; open?: string } => {
    const p = s["partner"], page = Number(s["page"]), open = s["open"];
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(s["side"] === "out" ? { side: "out" as const } : {}), ...(Number.isInteger(page) && page > 1 ? { page } : {}), ...(typeof open === "string" && /^[0-9a-f-]{36}$/i.test(open) ? { open } : {}) };
  },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AbroadPage,
});

const usd = (v: string | null) => `$${Number(v ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }) : "");
const TONE: Record<DeskRow["state"], string> = {
  paid: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400", sent: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  processing: "bg-primary/10 text-primary", buying: "bg-primary/10 text-primary", sending: "bg-primary/10 text-primary",
  held: "bg-amber-500/15 text-amber-700 dark:text-amber-400", kept: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  waiting: "bg-muted text-muted-foreground", ended: "bg-muted text-muted-foreground",
};
const chip = "inline-flex h-7 shrink-0 items-center rounded-md px-2.5 text-[12.5px] font-semibold";

/** A remittance business's cross-border money: what came in, what went out, and what it earned. Read only. */
function AbroadPage() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const load = useServerFn(quarterRemit);
  const side = search.side ?? "in", page = search.page ?? 1, open = search.open ?? null;
  const seg = useSlider<HTMLElement>(side);
  const list = useQuery({
    queryKey: ["quarter-remit", c.scope.partner ?? null, side, page],
    queryFn: () => load({ data: { ...c.scope, side, offset: (page - 1) * LIST_PAGE } }),
    enabled: Boolean(c.data?.partner),
  });
  if (!c.data?.partner) return null;
  const sum = list.data?.ok ? list.data.summary : null, rows = list.data?.ok ? list.data.rows : [], total = list.data?.ok ? list.data.total : null;
  const go = (next: { side?: "in" | "out"; page?: number; open?: string | null }) => {
    const to = next.side ?? side;
    void navigate({ to: ".", search: { ...c.scope, ...(to === "out" ? { side: "out" as const } : {}), ...(next.page && next.page > 1 ? { page: next.page } : {}), ...(next.open ? { open: next.open } : {}) }, resetScroll: false });
  };
  const moving = sum ? sum.in_waiting + sum.in_moving + sum.out_moving : 0;
  const head = sum && sum.in_total + sum.out_total > 0 ? `${sum.in_paid} paid out · ${sum.out_sent} sent${moving > 0 ? ` · ${moving} in progress` : ""}` : undefined;
  return (
    <div>
      <PageHead title="Customers" sub={head} />
      <CustomerTabs scope={c.scope} on="abroad" />
      <div className="space-y-4">
        {sum ? (
          <section aria-label="Totals" className={`${panel} grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3`} data-testid="abroad-totals">
            <Figure label="Came in" value={usd(sum.in_usd)} sub={`${naira(sum.in_naira)} paid out`} />
            <Figure label="Sent abroad" value={usd(sum.out_usd)} sub={`${naira(sum.out_naira)} paid in`} />
            <Figure label="You earned" value={naira(sum.earned)} sub="From exchange fees" />
          </section>
        ) : null}
        <nav aria-label="Direction" className="qd-seg" ref={seg}>
          <button type="button" data-on={side === "in"} {...(side === "in" ? { "aria-current": "page" as const } : {})} onClick={() => go({ side: "in" })}>Coming in</button>
          <button type="button" data-on={side === "out"} {...(side === "out" ? { "aria-current": "page" as const } : {})} onClick={() => go({ side: "out" })}>Going out</button>
        </nav>
        <section aria-label={side === "in" ? "Money from abroad" : "Money sent abroad"} className={panel}>
          {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p>
            : !sum ? <p role="status" className="text-sm text-muted-foreground">This could not be loaded. Refresh to try again.</p>
            : rows.length === 0 ? <Empty title={side === "in" ? "Nothing has come in yet" : "Nothing has been sent yet"}>{c.data.partner.status === "active" ? (side === "in" ? "A customer's link shows here as soon as they make one." : "A customer's send shows here as soon as they approve one.") : "Your customers use this in your app once you are live."}</Empty>
            : (
              <ul className="qd-rows -my-2">
                {rows.map((r) => (
                  <li key={r.id} className="py-4" data-testid="abroad-row">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{r.dollars ? usd(r.dollars) : "Any amount"} · {r.customer}</p>
                        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span className={`${chip} ${TONE[r.state]}`} data-testid="abroad-state">{r.label}</span>{day(r.created_at)}</p>
                      </div>
                      <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === r.id} onClick={() => go({ page, open: open === r.id ? null : r.id })}>{open === r.id ? "Close" : "View"}</button>
                    </div>
                    {open === r.id ? (
                      <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm" data-testid="abroad-view">
                        <dt className="text-muted-foreground">Status</dt><dd className="text-foreground">{r.message}</dd>
                        {r.naira ? <><dt className="text-muted-foreground">{r.side === "in" ? "Paid out" : "Paid in"}</dt><dd className="text-foreground">{naira(r.naira)}</dd></> : null}
                        {r.who ? <><dt className="text-muted-foreground">{r.side === "in" ? "From" : "To"}</dt><dd className="truncate text-foreground">{r.who}</dd></> : null}
                        {r.note ? <><dt className="text-muted-foreground">{r.side === "in" ? "For" : "Wallet"}</dt><dd className="truncate text-foreground">{r.note}</dd></> : null}
                        <dt className="text-muted-foreground">Reference</dt><dd className="tabular-nums text-foreground">{r.ref}</dd>
                        {r.customer_id ? <><dt className="sr-only">Customer</dt><dd className="col-span-2 pt-1"><Link to="/dashboard/customers" search={{ ...c.scope, open: r.customer_id }} className={quietBtn}>Open {r.customer}</Link></dd></> : null}
                      </dl>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
        </section>
        {total !== null ? <StepPager label={side === "in" ? "Money from abroad pages" : "Money sent abroad pages"} className="pt-0" page={page} pageCount={pageCountOf(total)} hasPrev={page > 1} hasNext={page * LIST_PAGE < total} busy={list.isFetching} onPrev={() => go({ page: page - 1 })} onNext={() => go({ page: page + 1 })} /> : null}
      </div>
    </div>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-display text-[22px] font-semibold tracking-[-0.03em] text-foreground tabular-nums">{value}</p>
      <p className="truncate text-[13px] text-muted-foreground">{sub}</p>
    </div>
  );
}
