import { WindowPager, useWindow } from "@/components/Pager";
import { LIST_PAGE_MAX } from "@/lib/paging";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { quarterActivity } from "@/lib/quarter-console.functions";
import { isStaff } from "@/lib/quarter-team";
import { PERIODS, PERIOD_LABEL, SERVICES, SERVICE_LABEL, activityCsv, isMonth, isService, isWhen, kindName, whenLabel, type ActivityRow, type Service, type When } from "@/lib/quarter-earnings";
import { Empty, MoneyTabs, PageHead } from "@/components/quarter/Shell";
import { field, heading, hint, naira, panel, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

const TITLE = "Payments | Quarter";
const DESCRIPTION = "Every payment your customers made on Quarter: who paid, what it was, how it ended and what you earned.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCE = /^[A-Za-z0-9._:-]{4,100}$/;
const STATES = ["successful", "pending", "failed"] as const;
type State = (typeof STATES)[number];
const isState = (v: unknown): v is State => typeof v === "string" && (STATES as readonly string[]).includes(v);
const PAY_STATE: Record<string, string> = { successful: "Done", pending: "On its way", failed: "Failed" };

export const Route = createFileRoute("/dashboard/payments")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { partner?: string; period?: When; service?: Service; status?: State; customer?: string; ref?: string; get?: "csv" } => {
    const p = s["partner"], period = s["period"], service = s["service"], status = s["status"], customer = s["customer"], ref = s["ref"];
    return {
      ...(typeof p === "string" ? { partner: p } : {}), ...(isWhen(period) ? { period } : {}), ...(isService(service) ? { service } : {}), ...(isState(status) ? { status } : {}),
      ...(typeof customer === "string" && UUID.test(customer) ? { customer } : {}), ...(typeof ref === "string" && REFERENCE.test(ref) ? { ref } : {}), ...(s["get"] === "csv" ? { get: "csv" as const } : {}),
    };
  },
  component: PaymentsScreen,
});

const money = (currency: string, v: string) => (currency === "ngn" ? naira(v) : `${v} ${currency.toUpperCase()}`);
/** A download stops here; a business with more than this is told so. */
const MAX_PAGES = 100;

function PaymentsScreen() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const loadActivity = useServerFn(quarterActivity);
  const partner = c.data?.partner;
  // What the business earned on each payment is the owner's to see.
  const staff = isStaff(c.data?.role);
  // One customer's or one reference's payments are looked for across all time unless a period is chosen.
  const narrowed = Boolean(search.customer || search.ref);
  const period: When = search.period ?? (narrowed ? "all" : "this_month");
  const service = search.service ?? null, status = search.status ?? null, customer = search.customer ?? null, ref = search.ref ?? null;
  const [term, setTerm] = useState(ref ?? "");
  useEffect(() => { setTerm(ref ?? ""); }, [ref]);
  const [open, setOpen] = useState<string | null>(null);

  type Next = { period?: When; service?: Service | null; status?: State | null; customer?: string | null; ref?: string | null };
  const set = (next: Next) => {
    const pick = <T,>(v: T | null | undefined, now: T | null) => (v === undefined ? now : v);
    const sv = pick(next.service, service), st = pick(next.status, status), cu = pick(next.customer, customer), rf = pick(next.ref, ref);
    const pd = next.period ?? search.period;
    void navigate({ to: ".", search: { ...c.scope, ...(pd ? { period: pd } : {}), ...(sv ? { service: sv } : {}), ...(st ? { status: st } : {}), ...(cu ? { customer: cu } : {}), ...(rf ? { ref: rf } : {}) }, resetScroll: false });
  };

  const page = useCallback(async (before: string | null, limit?: number) => {
    const r = await loadActivity({ data: { ...c.scope, period, ...(service ? { service } : {}), ...(status ? { status } : {}), ...(customer ? { customer_id: customer } : {}), ...(ref ? { reference: ref } : {}), ...(before ? { before } : {}), ...(limit ? { limit } : {}) } });
    if (!r.ok) throw new Error(r.message);
    return r;
  }, [loadActivity, c.scope.partner, period, service, status, customer, ref]); // eslint-disable-line react-hooks/exhaustive-deps
  const activity = useInfiniteQuery({
    queryKey: ["quarter-payments", partner?.id ?? null, period, service, status, customer, ref], enabled: Boolean(partner),
    initialPageParam: null as string | null, queryFn: ({ pageParam }) => page(pageParam), getNextPageParam: (last) => last.next,
  });

  const [file, setFile] = useState<"idle" | "busy" | "failed" | "cut">("idle");
  const download = useCallback(async () => {
    setFile("busy");
    try {
      const all: ActivityRow[] = [];
      let before: string | null = null, pages = 0;
      // Every page is read to the end, so the file holds every payment the screen can show.
      do { const r = await page(before, LIST_PAGE_MAX); all.push(...r.rows); before = r.next; pages += 1; } while (before && pages < MAX_PAGES);
      const url = URL.createObjectURL(new Blob(["\uFEFF", activityCsv(all)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `quarter-payments-${period}${service ? `-${service}` : ""}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setFile(before ? "cut" : "idle");
    } catch { setFile("failed"); }
  }, [page, period, service]);
  // The assistant can ask for the file: it starts once, and the request is taken out of the address.
  const asked = useRef(false);
  useEffect(() => {
    if (search.get !== "csv" || asked.current || !partner) return;
    asked.current = true;
    void download();
    void navigate({ to: ".", search: ({ get: _get, ...rest }) => rest, replace: true, resetScroll: false });
  }, [search.get, partner, download, navigate]);

  const rows = (activity.data?.pages ?? []).flatMap((p) => p.rows);
  const list = useWindow(rows, { hasMore: Boolean(activity.hasNextPage), fetchMore: () => activity.fetchNextPage(), busy: activity.isFetchingNextPage, resetKey: `${period}|${service}|${status}|${customer}|${ref}` });
  if (!partner) return null;
  const who = customer ? rows.find((r) => r.customer_name)?.customer_name || "one customer" : null;
  function find(e: FormEvent) { e.preventDefault(); const v = term.trim(); if (!v) set({ ref: null }); else if (REFERENCE.test(v)) set({ ref: v }); }

  return (
    <div>
      <PageHead title={staff ? "Payments" : "Money"} />
      {staff ? null : <MoneyTabs scope={c.scope} on="payments" />}
      <div className="space-y-4">
      <form onSubmit={find} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <label className="min-w-0"><span className="sr-only">Find a payment by its reference</span>
          <input type="search" placeholder="Find a payment by its reference" value={term} onChange={(e) => setTerm(e.target.value)} className={field} />
        </label>
        <button type="submit" className={quietBtn}>Find</button>
      </form>

      <div className="qd-filters">
        <label className="min-w-0"><span className="sr-only">Period</span>
          <select aria-label="Period" value={period} onChange={(e) => { if (isWhen(e.target.value)) set({ period: e.target.value }); }} className={`${field} px-3`}>
            {PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
            {isMonth(period) ? <option value={period}>{whenLabel(period)}</option> : null}
          </select>
        </label>
        <label className="min-w-0"><span className="sr-only">Service</span>
          <select aria-label="Service" value={service ?? ""} onChange={(e) => set({ service: isService(e.target.value) ? e.target.value : null })} className={`${field} px-3`}>
            <option value="">Everything</option>
            {(Object.keys(SERVICES) as Service[]).map((sv) => <option key={sv} value={sv}>{SERVICE_LABEL[sv]}</option>)}
          </select>
        </label>
        <label className="min-w-0"><span className="sr-only">Status</span>
          <select aria-label="Status" value={status ?? ""} onChange={(e) => set({ status: isState(e.target.value) ? e.target.value : null })} className={`${field} px-3`}>
            <option value="">Any result</option>
            {STATES.map((st) => <option key={st} value={st}>{PAY_STATE[st]}</option>)}
          </select>
        </label>
      </div>

      {who ? (
        <p className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-muted px-4 py-2 text-sm text-foreground" data-testid="pay-customer">
          <span className="min-w-0 truncate">Showing payments by <strong className="font-semibold">{who}</strong></span>
          <button type="button" className="min-h-9 shrink-0 font-semibold underline underline-offset-4" onClick={() => set({ customer: null })}>Show everyone</button>
        </p>
      ) : null}

      <section aria-labelledby="pay-h" className={panel}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 id="pay-h" className={heading}>Payments</h2>
          <button type="button" className={`${quietBtn} h-10 gap-2 px-3.5`} disabled={file === "busy" || rows.length === 0} onClick={() => { void download(); }}>
            <Download size={16} aria-hidden="true" />{file === "busy" ? "Preparing…" : "Download"}
          </button>
        </div>
        {file === "failed" ? <p role="alert" className="mt-2 text-sm text-destructive">The file could not be prepared. Try again.</p> : null}
        {file === "cut" ? <p role="status" className="mt-2 text-sm text-muted-foreground">The file holds the newest {(MAX_PAGES * LIST_PAGE_MAX).toLocaleString("en-NG")} payments. Choose a shorter period for the rest.</p> : null}
        {activity.isPending ? <p className={hint}>Loading…</p> : activity.isError ? (
          <div className="mt-3 space-y-3"><p role="alert" className="text-sm text-destructive">We couldn't load your payments.</p><button type="button" className={quietBtn} onClick={() => { void activity.refetch(); }}>Try again</button></div>
        ) : rows.length === 0 ? <Empty title={ref ? "No payment has that reference" : "No payments here"}>{ref ? null : "Try another period."}</Empty> : (
          <>
            <ul className="qd-rows" data-testid="pay-rows">
              {list.slice.map((r) => (
                <li key={r.id} data-testid="pay-row">
                  <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-left text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground">{kindName(r.kind)} <span className="font-normal tabular-nums text-muted-foreground">· {money(r.currency, r.amount)}</span></span>
                      <span className="block truncate text-muted-foreground">{r.customer_name ? `${r.customer_name} · ` : ""}{when(r.created_at)} · {PAY_STATE[r.status] ?? r.status}</span>
                    </span>
                    {staff ? null : <span className={`shrink-0 font-semibold tabular-nums ${Number(r.earned) > 0 ? "text-foreground" : "text-muted-foreground"}`}>+{money(r.currency, r.earned)}</span>}
                  </button>
                  {open === r.id ? <Detail row={r} scope={c.scope} staff={staff} /> : null}
                </li>
              ))}
            </ul>
            <WindowPager of={list} label="Payment pages" />
          </>
        )}
      </section>
      </div>
    </div>
  );
}

/** One payment opened up: who made it, what it cost them, what the business kept, and the reference to quote. */
function Detail({ row, scope, staff }: { row: ActivityRow & { fee: string; customer_id: string | null; customer_name: string; customer_ref: string }; scope: { partner?: string }; staff: boolean }) {
  const [copied, setCopied] = useState(false);
  const fact = "min-w-0 rounded-xl bg-background p-3";
  return (
    <dl className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-muted p-3 text-sm" data-testid="pay-detail">
      <div className={`${fact} col-span-2`}>
        <dt className="text-muted-foreground">Customer</dt>
        <dd className="mt-0.5 truncate font-medium text-foreground">
          {row.customer_id ? <Link to="/dashboard/customers" search={{ ...scope, open: row.customer_id, ...(row.customer_ref ? { q: row.customer_ref } : {}) }} className="underline underline-offset-4">{row.customer_name || "Open customer"}</Link> : "No customer"}
        </dd>
        {row.customer_ref ? <dd className="mt-0.5 truncate text-muted-foreground">Your ID for them: {row.customer_ref}</dd> : null}
      </div>
      <div className={fact}><dt className="text-muted-foreground">Fee they paid</dt><dd className="mt-0.5 font-medium tabular-nums text-foreground">{money(row.currency, row.fee)}</dd></div>
      {staff ? null : <div className={fact}><dt className="text-muted-foreground">You earned</dt><dd className="mt-0.5 font-medium tabular-nums text-foreground">{money(row.currency, row.earned)}</dd></div>}
      <div className={`${fact} col-span-2`}>
        <dt className="text-muted-foreground">Reference</dt>
        <dd className="mt-0.5">
          <button type="button" title="Copy" className="max-w-full break-all text-left font-mono text-xs text-foreground" onClick={() => { void navigator.clipboard.writeText(row.id).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); }).catch(() => undefined); }}>{row.id}</button>
          <span role="status" className="ml-2 text-xs text-muted-foreground">{copied ? "Copied" : ""}</span>
        </dd>
      </div>
    </dl>
  );
}
