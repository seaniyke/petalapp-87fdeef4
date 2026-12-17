import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterAddBusiness, quarterBusinesses } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { field, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/businesses")({ component: BusinessesPage });

const STATUS: Record<string, string> = { active: "Live", testing: "Test mode", suspended: "Switched off" };

/** The platform owner's list of every business, and the way to add one. */
function BusinessesPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterBusinesses);
  const admin = c.data?.access.admin === true;
  const list = useQuery({ queryKey: ["quarter-businesses"], queryFn: () => load(), enabled: admin });
  if (!c.data) return null;
  if (!admin) return <p className="text-sm text-muted-foreground">This page is for Quarter's owner.</p>;
  const rows = list.data?.rows ?? [];

  return (
    <div className="space-y-6">
      <AddBusiness />
      <section aria-labelledby="all-h" className={panel}>
        <h2 id="all-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">All businesses</h2>
        {list.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
          : list.isError || list.data?.ok === false ? <p role="alert" className="mt-4 text-sm text-destructive">The businesses could not be loaded. Refresh to try again.</p>
          : rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No businesses yet.</p>
          : (
            <ul className="mt-2 divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{r.name} <span className="font-normal text-muted-foreground">· {STATUS[r.status] ?? r.status}</span></p>
                    <p className="truncate text-sm text-muted-foreground">
                      {r.owner ? (r.owner.waiting ? `Waiting for ${r.owner.email} to sign in` : `Owner: ${r.owner.email ?? "linked"}`) : "No owner yet"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {r.customers === null ? "Customers: —" : `${r.customers} customer${r.customers === 1 ? "" : "s"}`} · keeps {r.revenue_share_pct}% of fees · added {when(r.created_at)}
                    </p>
                    <p className="mt-1 truncate text-sm text-muted-foreground">
                      {r.site_slug ? <>Bank: <Link to="/bank/$slug" params={{ slug: r.site_slug }} target="_blank" className="font-medium text-foreground underline underline-offset-4">/bank/{r.site_slug}</Link></> : "Bank: no address yet"}
                      {r.site_host ? ` · ${r.site_host}` : ""}
                    </p>
                  </div>
                  <Link to="/dashboard" search={{ partner: r.id }} className={`${quietBtn} shrink-0`}>Open dashboard</Link>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}

function AddBusiness() {
  const queryClient = useQueryClient();
  const add = useServerFn(quarterAddBusiness);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [share, setShare] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await add({ data: { name: name.trim(), owner_email: email.trim().toLowerCase() || null, revenue_share_pct: share === "" ? null : Number(share), site_slug: slug.trim().toLowerCase() || null } });
      if (r.ok) {
        toast.success(r.warning ?? (r.invited ? "Added. Their dashboard links itself when they sign in with that email." : "Business added"));
        setName(""); setEmail(""); setShare(""); setSlug("");
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["quarter-businesses"] }), queryClient.invalidateQueries({ queryKey: ["quarter-console"] })]);
      } else setError(r.message);
    } catch { setError("The business could not be added. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { void submit(e); }} aria-labelledby="add-h" className={panel}>
      <h2 id="add-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Add a business</h2>
      <p className="mt-1 text-sm text-muted-foreground">Enter the owner's email and their dashboard is ready for them: it links itself the first time they sign in with that email, even if they have no account yet.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-foreground">Business name
          <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className="block text-sm text-foreground">Owner's email (optional)
          <input type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className="block text-sm text-foreground">Share of fees it keeps (%)
          <input inputMode="decimal" placeholder="Leave empty for test mode" value={share} onChange={(e) => setShare(e.target.value.replace(/[^\d.]/g, ""))} className={`${field} mt-1`} />
        </label>
        <label className="block text-sm text-foreground">Short name for its bank (optional)
          <input placeholder="yourbusiness" maxLength={40} value={slug} onChange={(e) => setSlug(e.target.value)} className={`${field} mt-1`} />
        </label>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">With a share, the business is live for real customers and money at once. Without one it starts in test mode and you approve it later.</p>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      <button type="submit" className={`${primaryBtn} mt-4`} disabled={busy || name.trim().length < 2 || (share !== "" && Number(share) > 100)}>{busy ? "Adding…" : "Add business"}</button>
    </form>
  );
}
