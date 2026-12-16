import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterCustomers, quarterOpenSession } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { field, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/customers")({
  validateSearch: (s: Record<string, unknown>): { partner?: string; q?: string; page?: number } => {
    const p = s["partner"], q = s["q"], page = Number(s["page"]);
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(typeof q === "string" && q ? { q: q.slice(0, 80) } : {}), ...(Number.isInteger(page) && page > 1 ? { page } : {}) };
  },
  component: CustomersPage,
});

type Customer = { id: string; account_type: string; funding: string; business: { company_name: string | null } | null; first_name: string | null; last_name: string | null; email: string | null; bank_account: { account_number: string } | null; identity: { status: string }; level: number | null; created_at: string };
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
  const [open, setOpen] = useState<string | null>(null);
  const page = search.page ?? 1;
  const list = useQuery({
    queryKey: ["quarter-customers", c.scope.partner ?? null, search.q ?? "", page],
    queryFn: () => load({ data: { ...c.scope, q: search.q ?? "", offset: (page - 1) * 25 } }),
    enabled: Boolean(c.data?.partner),
  });
  if (!c.data?.partner) return null;
  const rows = (list.data?.rows ?? []) as Customer[];
  const total = list.data?.total ?? null;
  const go = (next: { q?: string; page?: number }) => { void navigate({ to: ".", search: { ...c.scope, ...(next.q ? { q: next.q } : {}), ...(next.page && next.page > 1 ? { page: next.page } : {}) } }); };

  function submit(e: FormEvent) { e.preventDefault(); go({ q: term.trim() }); }

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <label className="min-w-0"><span className="sr-only">Search customers</span>
          <input type="search" placeholder="Search by name, email or phone" value={term} onChange={(e) => setTerm(e.target.value)} className={field} />
        </label>
        <button type="submit" className={quietBtn}>Search</button>
      </form>
      <section aria-label="Customers" className={panel}>
        {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading customers…</p>
          : list.isError || list.data?.ok === false ? <p role="alert" className="text-sm text-destructive">Your customers could not be loaded. Refresh to try again.</p>
          : rows.length === 0 ? <p className="text-sm text-muted-foreground">{search.q ? "No customer matches that search." : "No customers yet. They appear here as soon as your app registers them."}</p>
          : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id} className="py-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{nameOf(r)}</p>
                      <p className="truncate text-sm text-muted-foreground">{r.email ?? "No email"} · joined {when(r.created_at)}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {r.level === null ? (r.account_type === "business" ? "Business" : "Company account") : `Level ${r.level} · ${LEVEL[r.level] ?? ""}`}
                        {" · "}Identity: {IDENTITY[r.identity.status] ?? r.identity.status}{" · "}{r.bank_account ? `Account ${r.bank_account.account_number}` : "No bank account"}
                      </p>
                    </div>
                    {r.level !== null ? <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>Open their page</button> : null}
                  </div>
                  {open === r.id ? <OpenPage customerId={r.id} scope={c.scope} hasAgent={Boolean(c.data?.partner?.support_agent_id)} /> : null}
                </li>
              ))}
            </ul>
          )}
      </section>
      {total !== null && total > 25 ? (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm text-muted-foreground">
          <button type="button" className={quietBtn} disabled={page <= 1} onClick={() => go({ ...(search.q ? { q: search.q } : {}), page: page - 1 })}>Previous</button>
          <p>{(page - 1) * 25 + 1}–{Math.min(page * 25, total)} of {total}</p>
          <button type="button" className={quietBtn} disabled={page * 25 >= total} onClick={() => go({ ...(search.q ? { q: search.q } : {}), page: page + 1 })}>Next</button>
        </nav>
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
    <div className="mt-4 rounded-xl bg-muted p-4">
      <p className="text-sm text-foreground">Make a private link to this customer's hosted page. Anyone holding the link sees what you tick here, so send it only to the customer.</p>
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
