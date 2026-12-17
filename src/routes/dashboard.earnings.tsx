import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, Download } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { quarterActivity, quarterEarnings } from "@/lib/quarter-console.functions";
import { PERIODS, PERIOD_LABEL, SERVICES, SERVICE_LABEL, activityCsv, inService, isMonth, isPeriod, isService, isWhen, kindName, whenLabel, type ActivityRow, type Service, type When } from "@/lib/quarter-earnings";
import { field, heading, hint, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

const TITLE = "Earnings | Quarter";
const DESCRIPTION = "What your business earned on Quarter: by service, payment by payment, with a statement you can download.";

export const Route = createFileRoute("/dashboard/earnings")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { partner?: string; period?: When; service?: Service; get?: "csv" } => {
    const p = s["partner"], period = s["period"], service = s["service"];
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(isWhen(period) ? { period } : {}), ...(isService(service) ? { service } : {}), ...(s["get"] === "csv" ? { get: "csv" as const } : {}) };
  },
  component: EarningsScreen,
});

const money = (currency: string, v: string) => (currency === "ngn" ? naira(v) : `${v} ${currency.toUpperCase()}`);
const PAY_STATE: Record<string, string> = { successful: "Done", pending: "On its way", failed: "Failed" };
/** A download stops here; a business with more than this is told so. */
const MAX_PAGES = 100;

function EarningsScreen() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const loadEarnings = useServerFn(quarterEarnings), loadActivity = useServerFn(quarterActivity);
  const partner = c.data?.partner;
  const period: When = search.period ?? "this_month", service = search.service ?? null;
  const set = (next: { period?: When; service?: Service | null }) => {
    const p = next.period ?? period, sv = next.service === undefined ? service : next.service;
    void navigate({ to: ".", search: { ...c.scope, ...(p === "this_month" ? {} : { period: p }), ...(sv ? { service: sv } : {}) }, resetScroll: false });
  };

  const earned = useQuery({
    queryKey: ["quarter-earnings", partner?.id ?? null, period], enabled: Boolean(partner),
    queryFn: async () => { const r = await loadEarnings({ data: { ...c.scope, period } }); if (!r.ok) throw new Error(r.message); return r; },
    // Changing the period keeps the last figures on screen until the new ones arrive.
    placeholderData: keepPreviousData,
  });
  const page = useCallback(async (before: string | null) => {
    const r = await loadActivity({ data: { ...c.scope, period, ...(service ? { service } : {}), ...(before ? { before } : {}) } });
    if (!r.ok) throw new Error(r.message);
    return r;
  }, [loadActivity, c.scope.partner, period, service]); // eslint-disable-line react-hooks/exhaustive-deps
  const activity = useInfiniteQuery({
    queryKey: ["quarter-activity", partner?.id ?? null, period, service], enabled: Boolean(partner),
    initialPageParam: null as string | null, queryFn: ({ pageParam }) => page(pageParam), getNextPageParam: (last) => last.next,
  });

  const [file, setFile] = useState<"idle" | "busy" | "failed" | "cut">("idle");
  const download = useCallback(async () => {
    setFile("busy");
    try {
      const all: ActivityRow[] = [];
      let before: string | null = null, pages = 0;
      // Every page is read to the end, so the file holds every payment the screen can show.
      do { const r = await page(before); all.push(...r.rows); before = r.next; pages += 1; } while (before && pages < MAX_PAGES);
      const url = URL.createObjectURL(new Blob(["\uFEFF", activityCsv(all)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `quarter-statement-${period}${service ? `-${service}` : ""}.csv`;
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
    void navigate({ to: ".", search: { ...c.scope, ...(period === "this_month" ? {} : { period }), ...(service ? { service } : {}) }, replace: true, resetScroll: false });
  }, [search.get, partner, download, navigate, c.scope, period, service]);

  if (!partner) return null;
  const lines = (earned.data?.lines ?? []).filter((l) => inService(l.kind, service));
  // The card shows naira; a service filter adds up only its own lines.
  const ngn = lines.filter((l) => l.currency === "ngn");
  const sum = (pick: (l: (typeof ngn)[number]) => string) => ngn.reduce((a, l) => a + Math.round(Number(pick(l)) * 100), 0) / 100;
  const total = { earned: sum((l) => l.earned), commission: sum((l) => l.commission), volume: sum((l) => l.volume), count: ngn.reduce((a, l) => a + l.count, 0) };
  const [whole, kobo] = naira(total.earned).slice(1).split(".");
  const rows = (activity.data?.pages ?? []).flatMap((p) => p.rows);
  // Until the figures arrive nothing is shown as zero.
  const known = Boolean(earned.data);
  const wait = earned.isError ? "—" : <span className="qd-wait" role="status" aria-label="Loading" />;

  return (
    <div className="space-y-6">
      <Link to="/dashboard" search={c.scope} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
        <ChevronLeft size={18} aria-hidden="true" />Overview
      </Link>

      <section aria-labelledby="earned-h" className="qd-wallet">
        <div className="qd-wallet-top">
          <h2 id="earned-h">You earned</h2>
          <span className="qd-wallet-chip">{whenLabel(period)}</span>
        </div>
        <p className="qd-wallet-sum" data-testid="earned-total">
          {!known ? wait : <><span className="qd-wallet-sign">₦</span>{whole}<span className="qd-wallet-kobo">.{kobo ?? "00"}</span></>}
        </p>
        <dl className="qd-wallet-pods">
          <div><dt>Payments</dt><dd data-testid="earned-count">{known ? total.count.toLocaleString("en-NG") : wait}</dd></div>
          <div><dt>Money moved</dt><dd>{known ? naira(total.volume) : wait}</dd></div>
          <div><dt>From commission</dt><dd>{known ? naira(total.commission) : wait}</dd></div>
        </dl>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0"><span className="sr-only">Period</span>
          <select aria-label="Period" value={period} onChange={(e) => { if (isWhen(e.target.value)) set({ period: e.target.value }); }} className={field}>
            {PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
            {/* A named month the assistant opened stays selectable while it is on screen. */}
            {isMonth(period) ? <option value={period}>{whenLabel(period)}</option> : null}
          </select>
        </label>
        <label className="min-w-0"><span className="sr-only">Service</span>
          <select aria-label="Service" value={service ?? ""} onChange={(e) => set({ service: isService(e.target.value) ? e.target.value : null })} className={field}>
            <option value="">All services</option>
            {(Object.keys(SERVICES) as Service[]).map((sv) => <option key={sv} value={sv}>{SERVICE_LABEL[sv]}</option>)}
          </select>
        </label>
      </div>

      <section aria-labelledby="svc-h" className={panel}>
        <h2 id="svc-h" className={heading}>By service</h2>
        {earned.isPending ? <p className={hint}>Loading…</p> : earned.isError ? (
          <div className="mt-3 space-y-3"><p role="alert" className="text-sm text-destructive">Your earnings could not be loaded just now.</p><button type="button" className={quietBtn} onClick={() => { void earned.refetch(); }}>Try again</button></div>
        ) : lines.length === 0 ? <p className={hint}>Nothing in this period.</p> : (
          <ul className="mt-3 divide-y divide-border" data-testid="earned-lines">
            {lines.map((l) => (
              <li key={l.group} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-sm">
                <div className="min-w-0"><p className="truncate font-medium text-foreground">{kindName(l.kind)}</p><p className="truncate text-muted-foreground">{l.count} {l.count === 1 ? "payment" : "payments"} · {money(l.currency, l.volume)} moved</p></div>
                <p className="shrink-0 font-semibold tabular-nums text-foreground">{money(l.currency, l.earned)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pay-h" className={panel}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 id="pay-h" className={heading}>Payments</h2>
          <button type="button" className={`${primaryBtn} h-10 gap-2 px-4`} disabled={file === "busy" || rows.length === 0} onClick={() => { void download(); }}>
            <Download size={16} aria-hidden="true" />{file === "busy" ? "Preparing…" : "Download"}
          </button>
        </div>
        {file === "failed" ? <p role="alert" className="mt-2 text-sm text-destructive">The statement could not be prepared. Try again.</p> : null}
        {file === "cut" ? <p role="status" className="mt-2 text-sm text-muted-foreground">The file holds the newest {(MAX_PAGES * 50).toLocaleString("en-NG")} payments. Choose a shorter period for the rest.</p> : null}
        {activity.isPending ? <p className={hint}>Loading…</p> : activity.isError ? (
          <div className="mt-3 space-y-3"><p role="alert" className="text-sm text-destructive">Your payments could not be loaded just now.</p><button type="button" className={quietBtn} onClick={() => { void activity.refetch(); }}>Try again</button></div>
        ) : rows.length === 0 ? <p className={hint}>Nothing in this period.</p> : (
          <>
            <ul className="mt-3 divide-y divide-border" data-testid="pay-rows">
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium text-foreground">{kindName(r.kind)} <span className="font-normal tabular-nums text-muted-foreground">· {money(r.currency, r.amount)}</span></p><p className="truncate text-muted-foreground">{when(r.created_at)} · {PAY_STATE[r.status] ?? r.status}</p></div>
                  <p className={`shrink-0 font-semibold tabular-nums ${Number(r.earned) > 0 ? "text-foreground" : "text-muted-foreground"}`}>+{money(r.currency, r.earned)}</p>
                </li>
              ))}
            </ul>
            {activity.hasNextPage ? <button type="button" className={`${quietBtn} mt-3`} disabled={activity.isFetchingNextPage} onClick={() => { void activity.fetchNextPage(); }}>{activity.isFetchingNextPage ? "Loading…" : "Show earlier"}</button> : null}
          </>
        )}
      </section>
    </div>
  );
}
