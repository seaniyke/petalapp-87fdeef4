import { PagedList, StepPager } from "@/components/Pager";
import { LIST_PAGE, pageCountOf } from "@/lib/paging";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { quarterCustomer, quarterCustomers, quarterOpenSession } from "@/lib/quarter-console.functions";
import { kindName } from "@/lib/quarter-earnings";
import { isStaff } from "@/lib/quarter-team";
import { toast } from "@/lib/notify";
import { Choices, CustomerTabs, Empty, PageHead } from "@/components/quarter/Shell";
import { field, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/customers")({
  validateSearch: (s: Record<string, unknown>): { partner?: string; q?: string; page?: number; open?: string; level?: number } => {
    const p = s["partner"], q = s["q"], page = Number(s["page"]), open = s["open"], level = s["level"] === undefined || s["level"] === "" ? NaN : Number(s["level"]);
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(typeof q === "string" && q ? { q: q.slice(0, 80) } : {}), ...(Number.isInteger(page) && page > 1 ? { page } : {}), ...(typeof open === "string" && UUID.test(open) ? { open } : {}), ...(Number.isInteger(level) && level >= 0 && level <= 3 ? { level } : {}) };
  },
  component: CustomersPage,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Customer = { on_hold?: boolean; phone?: string | null; id: string; account_type: string; funding: string; business: { company_name: string | null } | null; first_name: string | null; last_name: string | null; email: string | null; bank_account: { account_number: string } | null; identity: { status: string }; level: number | null; created_at: string };
const LEVEL = ["Guest", "Starter", "Verified", "Full"];
const IDENTITY: Record<string, string> = { unverified: "Not checked", pending: "Check started", in_review: "In review", verified: "Verified", declined: "Declined", expired: "Check expired" };
const SHOWS = [
  { id: "account", label: "Balance and activity" }, { id: "cards", label: "Cards" },
  { id: "identity", label: "Level upgrade" }, { id: "support", label: "Support chat" },
] as const;
type Show = (typeof SHOWS)[number]["id"];
const nameOf = (c: Customer) => c.business?.company_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || "Unnamed customer";

function CustomersPage() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const load = useServerFn(quarterCustomers);
  const [term, setTerm] = useState(search.q ?? "");
  const page = search.page ?? 1, open = search.open ?? null, level = search.level ?? null;
  // The search box follows the address, so a search the assistant ran shows in it too.
  useEffect(() => { setTerm(search.q ?? ""); }, [search.q]);
  const list = useQuery({
    queryKey: ["quarter-customers", c.scope.partner ?? null, search.q ?? "", page, level],
    queryFn: () => load({ data: { ...c.scope, q: search.q ?? "", offset: (page - 1) * LIST_PAGE, ...(level === null ? {} : { level }) } }),
    enabled: Boolean(c.data?.partner),
  });
  if (!c.data?.partner) return null;
  const rows = (list.data?.rows ?? []) as Customer[];
  const total = list.data?.total ?? null;
  const go = (next: { q?: string; page?: number; open?: string | null; level?: number | null }) => { void navigate({ to: ".", search: { ...c.scope, ...(next.q ? { q: next.q } : {}), ...(next.page && next.page > 1 ? { page: next.page } : {}), ...(next.open ? { open: next.open } : {}), ...(typeof next.level === "number" ? { level: next.level } : {}) }, resetScroll: false }); };
  // What stays when only one thing changes: the search and the level being looked at.
  const kept = { ...(search.q ? { q: search.q } : {}), level };
  const here = { ...kept, page };

  function submit(e: FormEvent) { e.preventDefault(); go({ q: term.trim(), level }); }

  return (
    <div>
      <PageHead title="Customers" {...(total !== null && total > 0 ? { sub: `${total.toLocaleString("en-NG")} ${search.q || level !== null ? "found" : "so far"}` } : {})} />
      {c.data?.partner && c.data.partner.status !== "active" && c.data.partner.path === "embed" ? <p className="mb-4 text-sm text-muted-foreground" data-testid="test-customers-note">These are test customers your product made with its test key. Real customers appear here once you are live.</p> : null}
      <CustomerTabs scope={c.scope} on="customers" />
      <div className="space-y-4">
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <label className="min-w-0"><span className="sr-only">Search customers</span>
          <input type="search" placeholder="Name, email or phone" value={term} onChange={(e) => setTerm(e.target.value)} className={field} />
        </label>
        <button type="submit" className={quietBtn}>Search</button>
      </form>
      <Choices label="Level" value={level ?? -1} options={[{ id: -1, label: "Everyone" }, ...LEVEL.map((name, id) => ({ id, label: name }))]} onPick={(l) => go({ ...(search.q ? { q: search.q } : {}), level: l < 0 ? null : l })} />
      {open && !list.isPending && !rows.some((r) => r.id === open) ? <Linked id={open} scope={c.scope} hasAgent={Boolean(c.data?.partner?.support_agent_id)} canLink={!isStaff(c.data?.role)} onClose={() => go(here)} /> : null}
      <section aria-label="Customers" className={panel}>
        {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading customers…</p>
          : list.isError || list.data?.ok === false ? <p role="alert" className="text-sm text-destructive">We couldn't load your customers. Refresh to try again.</p>
          : rows.length === 0 ? <Empty title={search.q || level !== null ? "Nobody matches that" : "No customers yet"}>{search.q || level !== null ? null : "They show up here as soon as they join."}</Empty>
          : (
            <ul className="qd-rows -my-2">
              {rows.map((r) => (
                <li key={r.id} className="py-4" data-testid="customer-row">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{nameOf(r)}</p>
                      <p className="truncate text-sm text-muted-foreground">{r.email ?? "No email"}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {r.level === null ? (r.account_type === "business" ? "Business" : "Company account") : `Level ${r.level} · ${LEVEL[r.level] ?? ""}`}
                        {" · "}{IDENTITY[r.identity.status] ?? r.identity.status}
                        {r.on_hold ? <span className="font-semibold text-destructive"> · On hold by Quarter</span> : null}
                      </p>
                    </div>
                    <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === r.id} onClick={() => go({ ...here, open: open === r.id ? null : r.id })}>{open === r.id ? "Close" : "View"}</button>
                  </div>
                  {open === r.id ? <CustomerView row={r} scope={c.scope} hasAgent={Boolean(c.data?.partner?.support_agent_id)} canLink={!isStaff(c.data?.role)} /> : null}
                </li>
              ))}
            </ul>
          )}
      </section>
      {total !== null ? <StepPager label="Customer pages" className="pt-0" page={page} pageCount={pageCountOf(total)} hasPrev={page > 1} hasNext={page * LIST_PAGE < total} busy={list.isFetching} onPrev={() => go({ ...kept, page: page - 1 })} onNext={() => go({ ...kept, page: page + 1 })} /> : null}
      </div>
    </div>
  );
}

/** A customer opened from a link (an inbox conversation, a payment) who is not on the page of the list being shown. */
function Linked({ id, scope, hasAgent, canLink, onClose }: { id: string; scope: { partner?: string }; hasAgent: boolean; canLink: boolean; onClose: () => void }) {
  const load = useServerFn(quarterCustomer);
  const view = useQuery({ queryKey: ["quarter-customer", scope.partner ?? null, id], queryFn: () => load({ data: { ...scope, customer_id: id } }), staleTime: 20_000 });
  const row = view.data?.ok ? (view.data.row as Customer) : null;
  return (
    <section aria-label="Customer" className={panel} data-testid="customer-linked">
      {view.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : !row ? <p role="alert" className="text-sm text-destructive">That customer could not be loaded.</p> : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-foreground">{nameOf(row)}</p><p className="truncate text-sm text-muted-foreground">{row.email ?? "No email"}</p></div>
            <button type="button" className={`${quietBtn} shrink-0`} onClick={onClose}>Close</button>
          </div>
          <CustomerView row={row} scope={scope} hasAgent={hasAgent} canLink={canLink} />
        </>
      )}
    </section>
  );
}

const CARD_STATE: Record<string, string> = { active: "Active", frozen: "Frozen", inactive: "Frozen", pending: "Being made", terminated: "Closed", canceled: "Closed" };
const PAY_STATE: Record<string, string> = { successful: "Done", pending: "On its way", failed: "Failed" };
const amount = (currency: string, v: string) => (currency === "ngn" ? naira(v) : `${v} ${currency.toUpperCase()}`);

/** Everything a business needs about one customer, on one card: who they are, their account, cards and recent activity. */
function CustomerView({ row, scope, hasAgent, canLink }: { row: Customer; scope: { partner?: string }; hasAgent: boolean; /** Making a link to a customer's page is the owner's. */ canLink: boolean }) {
  const load = useServerFn(quarterCustomer);
  const [copied, setCopied] = useState(false);
  const view = useQuery({ queryKey: ["quarter-customer", scope.partner ?? null, row.id], queryFn: () => load({ data: { ...scope, customer_id: row.id } }), staleTime: 20_000 });
  const d = view.data?.ok ? view.data : null;
  const account = row.bank_account?.account_number ?? null;
  const fact = "min-w-0 rounded-xl bg-background p-3";

  return (
    <div className="mt-4 space-y-4 rounded-2xl bg-muted p-4" data-testid="customer-view">
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className={`${fact} col-span-2`}>
          <dt className="text-muted-foreground">{d?.balance?.wallet ? "Wallet balance" : "Balance"}</dt>
          <dd className="mt-0.5 font-display text-2xl font-bold tracking-[-0.03em] text-foreground" data-testid="customer-balance">
            {view.isPending ? <span className="qd-wait" role="status" aria-label="Loading" /> : d?.balance ? amount(d.balance.currency, d.balance.available) : d?.balance_state === "unavailable" ? <span className="text-base font-medium text-muted-foreground">The bank did not answer. <button type="button" className="underline underline-offset-4" onClick={() => { void view.refetch(); }}>Try again</button></span> : <span className="text-base font-medium text-muted-foreground">No bank account yet</span>}
          </dd>
          {d?.balance?.wallet && d.balance.limit ? <dd className="mt-1 text-sm text-muted-foreground">Can hold up to {naira(d.balance.limit)} until they confirm their BVN or NIN.</dd> : null}
        </div>
        <div className={`${fact} col-span-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3`}>
          <div className="min-w-0">
            <dt className="text-muted-foreground">Account number</dt>
            <dd className="mt-0.5 truncate font-medium tabular-nums text-foreground">{account ? `${account} · Safe Haven MFB` : "None yet"}</dd>
          </div>
          {account ? <button type="button" className={`${quietBtn} h-9 shrink-0 px-3`} onClick={() => { void navigator.clipboard.writeText(account).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); }).catch(() => undefined); }}>{copied ? "Copied" : "Copy"}</button> : null}
        </div>
        {d?.your_id ? <div className={`${fact} col-span-2`}><dt className="text-muted-foreground">Your ID for them</dt><dd className="mt-0.5 break-all font-medium text-foreground" data-testid="customer-your-id">{d.your_id}</dd></div> : null}
        <div className={`${fact} col-span-2`}><dt className="text-muted-foreground">Phone</dt><dd className="mt-0.5 truncate font-medium text-foreground">{row.phone || "None"}</dd></div>
        <div className={`${fact} col-span-2`}><dt className="text-muted-foreground">Joined</dt><dd className="mt-0.5 truncate font-medium text-foreground">{when(row.created_at).split(",")[0]}</dd></div>
      </dl>

      {view.isError || view.data?.ok === false ? <p role="alert" className="text-sm text-destructive">The rest could not be loaded. <button type="button" className="underline underline-offset-4" onClick={() => { void view.refetch(); }}>Try again</button></p> : null}

      {d && d.cards.length > 0 ? (
        <section aria-label="Cards">
          <h3 className="text-sm font-semibold text-foreground">Cards</h3>
          <PagedList className="mt-2 divide-y divide-border rounded-xl bg-background px-3">
            {d.cards.map((k) => (
              <li key={k.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2.5 text-sm">
                <p className="min-w-0 truncate text-foreground">{k.currency.toUpperCase() === "USD" ? "Dollar card" : "Naira card"} <span className="tabular-nums text-muted-foreground">· {k.masked.slice(-9)}{k.linked ? " · spends from their account" : ""}</span></p>
                <p className="shrink-0 text-muted-foreground">{CARD_STATE[k.status] ?? k.status}</p>
              </li>
            ))}
          </PagedList>
        </section>
      ) : null}

      <section aria-label="Recent activity">
        <h3 className="text-sm font-semibold text-foreground">Recent activity</h3>
        {view.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : !d || d.activity.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nothing yet.</p> : (
          <PagedList className="mt-2 divide-y divide-border rounded-xl bg-background px-3" data-testid="customer-activity">
            {d.activity.map((t) => (
              <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2.5 text-sm">
                <div className="min-w-0"><p className="truncate font-medium text-foreground">{kindName(t.kind)}</p><p className="truncate text-muted-foreground">{when(t.created_at)} · {PAY_STATE[t.status] ?? t.status}</p></div>
                <p className="shrink-0 font-medium tabular-nums text-foreground">{amount(t.currency, t.amount)}</p>
              </li>
            ))}
          </PagedList>
        )}
        {d && d.activity.length > 0 ? <Link to="/dashboard/payments" search={{ ...scope, customer: row.id }} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-foreground underline underline-offset-4" data-testid="customer-all-payments">{d.more_activity ? "See all their payments" : "Open in Payments"}</Link> : null}
      </section>

      {row.level !== null && canLink ? (
        <details className="rounded-xl bg-background px-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-foreground">Send them a link to their page</summary>
          <OpenPage customerId={row.id} scope={scope} hasAgent={hasAgent} />
        </details>
      ) : null}
    </div>
  );
}

function OpenPage({ customerId, scope, hasAgent }: { customerId: string; scope: { partner?: string }; hasAgent: boolean }) {
  const create = useServerFn(quarterOpenSession);
  const [shows, setShows] = useState<Show[]>(["account", "cards", "identity"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; expires_at: string } | null>(null);

  async function make() {
    setBusy(true); setError(null); setLink(null);
    try {
      const r = await create({ data: { ...scope, customer_id: customerId, capabilities: shows } });
      if (r.ok) setLink({ url: r.url, expires_at: r.expires_at }); else setError(r.message);
    } catch { setError("The page could not be opened. Try again."); }
    setBusy(false);
  }

  return (
    <div className="pb-3">
      <p className="text-sm text-muted-foreground">Anyone with the link sees what you tick. Send it only to them.</p>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        {SHOWS.filter((s) => s.id !== "support" || hasAgent).map((s) => (
          <label key={s.id} className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={shows.includes(s.id)} onChange={(e) => setShows(e.target.checked ? [...shows, s.id] : shows.filter((x) => x !== s.id))} />{s.label}
          </label>
        ))}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      {link ? (
        <div className="mt-3">
          <p className="break-all rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground" data-testid="session-link">{link.url}</p>
          <p className="mt-2 text-xs text-muted-foreground">Works until {when(link.expires_at)}. It is not shown again.</p>
          <button type="button" className={`${quietBtn} mt-2`} onClick={() => { void navigator.clipboard.writeText(link.url).then(() => toast.success("Link copied")); }}>Copy link</button>
        </div>
      ) : <button type="button" className={`${primaryBtn} mt-3`} disabled={busy || shows.length === 0} onClick={() => { void make(); }}>{busy ? "Making the link…" : "Make link"}</button>}
    </div>
  );
}
