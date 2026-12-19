import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft } from "lucide-react";
import { useEffect } from "react";
import { quarterEarnings } from "@/lib/quarter-console.functions";
import { PERIODS, PERIOD_LABEL, SERVICES, SERVICE_LABEL, inService, isMonth, isService, isWhen, kindName, whenLabel, type Service, type When } from "@/lib/quarter-earnings";
import { field, heading, hint, naira, panel, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Earnings | Quarter";
const DESCRIPTION = "What your business earned on Quarter in a period, service by service.";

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

function EarningsScreen() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const loadEarnings = useServerFn(quarterEarnings);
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
  // A request for the file belongs to Payments, where every single payment is listed.
  useEffect(() => {
    if (search.get !== "csv") return;
    void navigate({ to: "/dashboard/payments", search: { ...c.scope, ...(period === "this_month" ? {} : { period }), ...(service ? { service } : {}), get: "csv" as const }, replace: true });
  }, [search.get, navigate, c.scope, period, service]);

  if (!partner) return null;
  const lines = (earned.data?.lines ?? []).filter((l) => inService(l.kind, service));
  // The card shows naira; a service filter adds up only its own lines.
  const ngn = lines.filter((l) => l.currency === "ngn");
  const sum = (pick: (l: (typeof ngn)[number]) => string) => ngn.reduce((a, l) => a + Math.round(Number(pick(l)) * 100), 0) / 100;
  const total = { earned: sum((l) => l.earned), commission: sum((l) => l.commission), volume: sum((l) => l.volume), count: ngn.reduce((a, l) => a + l.count, 0) };
  const [whole, kobo] = naira(total.earned).slice(1).split(".");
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

      <Link to="/dashboard/payments" search={{ ...c.scope, ...(period === "this_month" ? {} : { period }), ...(service ? { service } : {}) }} className={`${quietBtn} w-full`} data-testid="see-payments">See every payment</Link>
    </div>
  );
}
