import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { PagedList, StepPager } from "@/components/Pager";
import { LIST_PAGE, pageCountOf } from "@/lib/paging";
import { quarterThrift } from "@/lib/quarter-console.functions";
import { FREQUENCY_WORDS, deskRoundLine, deskState, type DeskGroup } from "@/lib/quarter-thrift";
import { CustomerTabs, Empty, PageHead } from "@/components/quarter/Shell";
import { naira, panel, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Groups | Quarter";
const DESCRIPTION = "Your customers' thrift groups on Quarter: who is in each group, which round it is on and who has not paid.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/dashboard/groups")({
  validateSearch: (s: Record<string, unknown>): { partner?: string; page?: number; open?: string } => {
    const p = s["partner"], page = Number(s["page"]), open = s["open"];
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(Number.isInteger(page) && page > 1 ? { page } : {}), ...(typeof open === "string" && UUID.test(open) ? { open } : {}) };
  },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: GroupsPage,
});

const whole = (v: unknown) => naira(v).replace(/\.00$/, "");
const day = (v: string | null) => (v ? new Date(`${v}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
const TONE = { late: "bg-destructive/10 text-destructive", good: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400", quiet: "bg-muted text-muted-foreground" } as const;
const chip = "inline-flex h-7 shrink-0 items-center rounded-md px-2.5 text-[12.5px] font-semibold";

/** Where a group has got to, in one line. */
function progress(g: DeskGroup): string {
  if (g.status === "open") return `${g.members} of ${g.slots} joined`;
  const at = `Round ${Math.max(1, g.round ?? 1)} of ${g.members}`;
  return g.next_due ? `${at} · next ${day(g.next_due)}` : at;
}

/** A business's thrift groups: how each one stands, most overdue first. The groups are run by their members. */
function GroupsPage() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const load = useServerFn(quarterThrift);
  const page = search.page ?? 1, open = search.open ?? null;
  const list = useQuery({
    queryKey: ["quarter-thrift", c.scope.partner ?? null, page],
    queryFn: () => load({ data: { ...c.scope, offset: (page - 1) * LIST_PAGE } }),
    enabled: Boolean(c.data?.partner),
  });
  if (!c.data?.partner) return null;
  const sum = list.data?.ok ? list.data.summary : null;
  const rows = sum?.groups ?? [], total = sum?.total ?? null;
  const go = (next: { page?: number; open?: string | null }) => { void navigate({ to: ".", search: { ...c.scope, ...(next.page && next.page > 1 ? { page: next.page } : {}), ...(next.open ? { open: next.open } : {}) }, resetScroll: false }); };
  const head = sum && sum.total > 0
    ? `${sum.total} ${sum.total === 1 ? "group" : "groups"} · ${sum.people} ${sum.people === 1 ? "person" : "people"}${sum.missed > 0 ? ` · ${sum.missed} ${sum.missed === 1 ? "payment" : "payments"} overdue` : ""}`
    : undefined;
  return (
    <div>
      <PageHead title="Customers" sub={head} />
      <CustomerTabs scope={c.scope} on="groups" />
      <div className="space-y-4">
        <section aria-label="Groups" className={panel}>
          {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading groups…</p>
            : !sum ? <p role="status" className="text-sm text-muted-foreground">Your groups could not be loaded. Refresh to try again.</p>
            : rows.length === 0 ? <Empty title="No groups yet">{c.data.partner.status === "active" ? "They show up here as soon as a customer starts one." : "Your customers start groups in your app once you are live."}</Empty>
            : (
              <ul className="qd-rows -my-2">
                {rows.map((g) => {
                  const state = deskState(g);
                  return (
                    <li key={g.id} className="py-4" data-testid="group-row">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{g.name}</p>
                          <p className="truncate text-sm text-muted-foreground">{whole(g.amount)} {FREQUENCY_WORDS[g.frequency].every}</p>
                          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span className={`${chip} ${TONE[state.tone]}`} data-testid="group-state">{state.label}</span>{progress(g)}</p>
                        </div>
                        <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === g.id} onClick={() => go({ page, open: open === g.id ? null : g.id })}>{open === g.id ? "Close" : "View"}</button>
                      </div>
                      {open === g.id ? <GroupView id={g.id} scope={c.scope} /> : null}
                    </li>
                  );
                })}
              </ul>
            )}
        </section>
        {total !== null ? <StepPager label="Group pages" className="pt-0" page={page} pageCount={pageCountOf(total)} hasPrev={page > 1} hasNext={page * LIST_PAGE < total} busy={list.isFetching} onPrev={() => go({ page: page - 1 })} onNext={() => go({ page: page + 1 })} /> : null}
      </div>
    </div>
  );
}

/** One group opened: each round with who is still to pay, then its members. Names open the customer. */
function GroupView({ id, scope }: { id: string; scope: { partner?: string } }) {
  const load = useServerFn(quarterThrift);
  const view = useQuery({ queryKey: ["quarter-thrift-group", scope.partner ?? null, id], queryFn: () => load({ data: { ...scope, group: id } }), staleTime: 20_000 });
  const g = view.data?.ok ? view.data.group : null;
  if (view.isPending) return <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>;
  if (!g) return <p role="status" className="mt-4 text-sm text-muted-foreground">This group could not be loaded. Close it and try again.</p>;
  const head = "mb-1 mt-5 text-[13px] font-semibold text-muted-foreground";
  return (
    <div data-testid="group-view">
      {g.status === "open" ? <p className="mt-4 text-sm text-muted-foreground">Not started yet. The person who made it starts it once everyone has joined.</p> : (
        <>
          <h3 className={head}>Rounds</h3>
          <PagedList className="qd-rows" label="Round pages">
            {g.rounds.map((r) => (
              <li key={r.round} className="py-3" data-testid="group-round">
                <p className="text-sm font-semibold text-foreground">Round {r.round} · {r.to} receives {whole(Number(g.amount) * Math.max(0, g.members.length - 1))}</p>
                <p className={`text-sm ${r.late && r.unpaid.length ? "text-destructive" : "text-muted-foreground"}`}>{day(r.due)} · {deskRoundLine(r, g.members.length)}</p>
              </li>
            ))}
          </PagedList>
        </>
      )}
      <h3 className={head}>People</h3>
      <PagedList className="qd-rows" label="People pages">
        {g.members.map((m) => (
          <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{m.name}</p>
              <p className="truncate text-sm text-muted-foreground">{m.position ? `Turn ${m.position}` : "Waiting to start"}{m.owner ? " · Started the group" : ""}{m.missed > 0 ? ` · ${m.missed} overdue` : ""}</p>
            </div>
            <Link to="/dashboard/customers" search={{ ...scope, open: m.id }} className={`${quietBtn} shrink-0`}>Open</Link>
          </li>
        ))}
      </PagedList>
    </div>
  );
}
