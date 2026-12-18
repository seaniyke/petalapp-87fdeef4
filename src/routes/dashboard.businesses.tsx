import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterAddBusiness, quarterBusinesses, quarterCampaigns, quarterSendCampaign } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { field, heading, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/businesses")({ component: BusinessesPage });

const STATUS: Record<string, string> = { active: "Live", testing: "Test mode", suspended: "Switched off" };
type CampaignRow = { id: string; subject: string; status: string; recipient_count: number; accepted_count: number; failed_count: number; suppressed_count: number; created_at: string };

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
      <PartnerUpdates />
      <section aria-labelledby="all-h" className={panel}>
        <h2 id="all-h" className={heading}>All businesses</h2>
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
                    {r.asked_live_at ? <p className="text-sm font-semibold text-foreground">Asked to go live on {when(r.asked_live_at)}</p> : null}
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

/** Owner-only product updates for partners who explicitly opted in. */
function PartnerUpdates() {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterCampaigns), send = useServerFn(quarterSendCampaign);
  const campaigns = useQuery({ queryKey: ["quarter-campaigns"], queryFn: () => load() });
  const [subject, setSubject] = useState(""), [body, setBody] = useState("");
  const [url, setUrl] = useState(""), [label, setLabel] = useState("");
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const optedIn = campaigns.data?.opted_in ?? 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!review) { setReview(true); setError(null); return; }
    setBusy(true); setError(null);
    try {
      const result = await send({ data: { subject: subject.trim(), body_text: body.trim(), link_url: url.trim(), link_label: label.trim() } });
      if (result.ok) {
        toast.success(`Update finished: ${result.accepted} accepted${result.failed ? `, ${result.failed} failed` : ""}${result.suppressed ? `, ${result.suppressed} opted out` : ""}.`);
        setSubject(""); setBody(""); setUrl(""); setLabel(""); setReview(false);
        await queryClient.invalidateQueries({ queryKey: ["quarter-campaigns"] });
      } else setError(result.message);
    } catch { setError("The update could not be sent. Try again."); }
    setBusy(false);
  }

  const rows: CampaignRow[] = campaigns.data?.rows ?? [];
  return (
    <section aria-labelledby="updates-admin-h" className={panel}>
      <h2 id="updates-admin-h" className={heading}>Email partners</h2>
      <p className="mt-1 text-sm text-muted-foreground">Send a Quarter product update to the {optedIn} partner{optedIn === 1 ? "" : "s"} who opted in. Every email has one-click unsubscribe.</p>
      <form onSubmit={(event) => { void submit(event); }} className="mt-4 grid gap-3">
        <label className="block text-sm text-foreground">Subject<input required minLength={3} maxLength={140} value={subject} onChange={(event) => { setSubject(event.target.value); setReview(false); }} className={`${field} mt-1`} /></label>
        <label className="block text-sm text-foreground">Update<textarea required minLength={10} maxLength={5000} rows={5} value={body} onChange={(event) => { setBody(event.target.value); setReview(false); }} className={`${field} mt-1 min-h-32 resize-y py-3`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-foreground">Button address (optional)<input type="url" placeholder="https://usequarter.com/…" value={url} onChange={(event) => { setUrl(event.target.value); setReview(false); }} className={`${field} mt-1`} /></label>
          <label className="block text-sm text-foreground">Button label<input maxLength={40} placeholder="Read the update" value={label} onChange={(event) => { setLabel(event.target.value); setReview(false); }} className={`${field} mt-1`} /></label>
        </div>
        {review ? <p role="status" className="rounded-lg bg-muted p-3 text-sm text-foreground">This goes only to the {optedIn} opted-in partner{optedIn === 1 ? "" : "s"}. Sign-in and essential account emails are not part of this send.</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryBtn} disabled={busy || optedIn === 0}>{busy ? "Sending…" : review ? `Send to ${optedIn} partner${optedIn === 1 ? "" : "s"}` : "Review send"}</button>
          {review ? <button type="button" className={quietBtn} disabled={busy} onClick={() => setReview(false)}>Keep editing</button> : null}
        </div>
      </form>
      {rows.length ? <ul className="mt-5 divide-y divide-border border-t border-border">{rows.map((row) => <li key={row.id} className="py-3 text-sm"><p className="font-medium text-foreground">{row.subject}</p><p className="mt-0.5 text-muted-foreground">{row.accepted_count} accepted · {row.failed_count} failed · {when(row.created_at)}</p></li>)}</ul> : null}
    </section>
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
      <h2 id="add-h" className={heading}>Add a business</h2>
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
