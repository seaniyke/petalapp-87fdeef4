import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { StepPager } from "@/components/Pager";
import { LIST_PAGE, pageCountOf } from "@/lib/paging";
import { quarterSavings } from "@/lib/quarter-console.functions";
import { RHYTHM_WORDS, daysLeft, lagosToday, progressOf, type DeskGoal } from "@/lib/quarter-savings";
import { CustomerTabs, Empty, PageHead } from "@/components/quarter/Shell";
import { naira, panel, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Savings | Quarter";
const DESCRIPTION = "Your customers' savings goals on Quarter: what each one has set aside, its target and the day it opens.";

export const Route = createFileRoute("/dashboard/savings")({
  validateSearch: (s: Record<string, unknown>): { partner?: string; page?: number } => {
    const p = s["partner"], page = Number(s["page"]);
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(Number.isInteger(page) && page > 1 ? { page } : {}) };
  },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SavingsPage,
});

const whole = (v: unknown) => naira(v).replace(/\.00$/, "");
const day = (v: string | null) => (v ? new Date(`${v}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const chip = "inline-flex h-7 shrink-0 items-center rounded-md px-2.5 text-[12.5px] font-semibold";

/** When a goal opens, in the words its owner reads. */
function opens(g: DeskGoal, today: string): { label: string; soon: boolean } {
  const left = daysLeft(g, today);
  return left === 0 ? { label: "Opens today", soon: true } : { label: left === 1 ? "Opens tomorrow" : `Opens in ${left} days`, soon: left <= 7 };
}

/** A business's customers' savings goals: what is set aside and when each opens, soonest first. The goals are their owners'. */
function SavingsPage() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const load = useServerFn(quarterSavings);
  const page = search.page ?? 1;
  const list = useQuery({
    queryKey: ["quarter-savings", c.scope.partner ?? null, page],
    queryFn: () => load({ data: { ...c.scope, offset: (page - 1) * LIST_PAGE } }),
    enabled: Boolean(c.data?.partner),
  });
  if (!c.data?.partner) return null;
  const desk = list.data?.ok ? list.data.desk : null;
  const rows = desk?.goals ?? [], total = desk?.total ?? null, today = lagosToday(Date.now());
  const go = (next: number) => { void navigate({ to: ".", search: { ...c.scope, ...(next > 1 ? { page: next } : {}) }, resetScroll: false }); };
  const head = desk && desk.total > 0
    ? `${whole(desk.saved)} set aside · ${desk.savers} ${desk.savers === 1 ? "saver" : "savers"} · ${desk.total} ${desk.total === 1 ? "goal" : "goals"}${desk.due_soon > 0 ? ` · ${desk.due_soon} opening this week` : ""}`
    : undefined;
  return (
    <div>
      <PageHead title="Customers" sub={head} />
      <CustomerTabs scope={c.scope} on="savings" />
      <div className="space-y-4">
        <section aria-label="Savings goals" className={panel}>
          {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading savings…</p>
            : !desk ? <p role="status" className="text-sm text-muted-foreground">Your customers' savings could not be loaded. Refresh to try again.</p>
            : rows.length === 0 ? <Empty title="No goals yet">{c.data.partner.status === "active" ? "They show up here as soon as a customer starts one." : "Your customers start savings goals in your app once you are live."}</Empty>
            : (
              <ul className="qd-rows -my-2">
                {rows.map((g) => {
                  const when = opens(g, today), done = Math.round(progressOf(g) * 100);
                  return (
                    <li key={g.id} className="py-4" data-testid="goal-row">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{g.name}</p>
                          <p className="truncate text-sm text-muted-foreground">{g.customer || "Customer"}{g.kind === "akawo" && g.step ? ` · Akawo card · ${Math.floor(Number(g.saved) / Number(g.step))} of ${Math.round(Number(g.target) / Number(g.step))} days marked` : g.every && g.step ? ` · ${whole(g.step)} ${RHYTHM_WORDS[g.every].every}` : ""}</p>
                        </div>
                        <p className="shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">{whole(g.saved)}<span className="block text-xs font-normal text-muted-foreground">of {whole(g.target)}</span></p>
                      </div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={done} aria-label={`${g.name}: ${done}% of target`}>
                        <div className="h-full rounded-full bg-foreground" style={{ width: `${done}%` }} />
                      </div>
                      <p className="mt-2.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span className={`${chip} ${when.soon ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`} data-testid="goal-state">{when.label}</span>{day(g.release_on)}</p>
                    </li>
                  );
                })}
              </ul>
            )}
        </section>
        {total !== null ? <StepPager label="Savings pages" className="pt-0" page={page} pageCount={pageCountOf(total)} hasPrev={page > 1} hasNext={page * LIST_PAGE < total} busy={list.isFetching} onPrev={() => go(page - 1)} onNext={() => go(page + 1)} /> : null}
        <p className="text-sm text-muted-foreground">Each goal or card belongs to the customer who made it. The money stays in their own account, set aside until its day, and opens by itself. When an Akawo card closes, one day's amount comes to you as the fee and shows under Money.</p>
      </div>
    </div>
  );
}
