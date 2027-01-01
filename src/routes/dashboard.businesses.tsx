import { PagedList, StepPager } from "@/components/Pager";
import { pageCountOf } from "@/lib/paging";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { quarterAddBusiness, quarterBusinesses, quarterOwnerApplications, quarterCampaigns, quarterOversee, quarterOverseeService, quarterOwnerBusiness, quarterOwnerProductReview, quarterOwnerHold, quarterSendCampaign } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { kindName } from "@/lib/quarter-earnings";
import { Applications, type ApplicationRow } from "@/components/quarter/Applications";
import { Agreements } from "@/components/quarter/Agreements";
import { Invoices } from "@/components/quarter/Invoices";
import { OwnerConnect, OwnerRequests } from "@/components/quarter/OwnerWork";
import { Treasury } from "@/components/quarter/Treasury";
import { CustomerIdentity, FindNumber } from "@/components/quarter/IdentityRecords";
import { Choices, Empty, OwnerTabs, PageHead } from "@/components/quarter/Shell";
import { field, heading, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

const TITLE = "Businesses · Quarter", DESCRIPTION = "Every Quarter business, customer, payment and product update in one place.";
const VIEWS = ["all", "applications", "float", "invoices", "agreements", "people", "activity", "requests", "connect", "updates", "add"] as const;
type BusinessView = (typeof VIEWS)[number];
const isView = (v: unknown): v is BusinessView => typeof v === "string" && (VIEWS as readonly string[]).includes(v);
export const Route = createFileRoute("/dashboard/businesses")({
  head: () => ({ meta: [
    { title: TITLE }, { name: "description", content: DESCRIPTION },
    { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  validateSearch: (s: Record<string, unknown>): { view?: BusinessView } => {
    const view = s["view"];
    return isView(view) && view !== "all" ? { view } : {};
  },
  component: BusinessesPage,
});

const STATUS: Record<string, string> = { active: "Live", testing: "Test mode", suspended: "Switched off" };
type CampaignRow = { id: string; subject: string; status: string; recipient_count: number; accepted_count: number; failed_count: number; suppressed_count: number; created_at: string };

/** The platform owner's list of every business, and the way to add one. */
function BusinessesPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterBusinesses);
  const navigate = Route.useNavigate();
  const view = Route.useSearch().view ?? "all";
  const admin = c.data?.access.admin === true;
  const list = useQuery({ queryKey: ["quarter-businesses"], queryFn: () => load(), enabled: admin });
  const loadApps = useServerFn(quarterOwnerApplications);
  const apps = useQuery({ queryKey: ["quarter-applications"], queryFn: () => loadApps(), enabled: admin });
  const appRows = (apps.data && apps.data.ok ? apps.data.rows : []) as ApplicationRow[];
  const waiting = appRows.filter((r) => r.status === "submitted").length;
  if (!c.data) return null;
  if (!admin) return <p className="text-sm text-muted-foreground">This page is for Quarter's owner.</p>;
  const rows = list.data?.rows ?? [];

  return (
    <div className="space-y-5">
      <PageHead title="Businesses" sub="Every partner, customer and payment.">
        {view === "add" ? <Link to="/dashboard/businesses" search={c.scope} className={quietBtn}>Back</Link> : <Link to="/dashboard/businesses" search={{ ...c.scope, view: "add" }} className={`${primaryBtn} gap-2`}><Plus size={17} aria-hidden="true" />Add business</Link>}
      </PageHead>
      <OwnerTabs scope={c.scope} on="businesses" />
      {view !== "add" ? <Choices<BusinessView> label="Business views" value={view} options={[{ id: "all", label: "Businesses" }, { id: "applications", label: waiting ? `Applications (${waiting})` : "Applications" }, { id: "float", label: "Float" }, { id: "invoices", label: "Invoices" }, { id: "agreements", label: "Agreements" }, { id: "people", label: "Customers" }, { id: "activity", label: "Activity" }, { id: "requests", label: "Requests" }, { id: "connect", label: "Payment review" }, { id: "updates", label: "Updates" }]} onPick={(id) => { void navigate({ to: "/dashboard/businesses", search: { ...c.scope, ...(id === "all" ? {} : { view: id }) } }); }} /> : null}

      {view === "all" ? <section aria-labelledby="all-h" className={panel}>
        <h2 id="all-h" className={heading}>All businesses</h2>
        {list.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
          : list.isError || list.data?.ok === false ? <p role="alert" className="mt-4 text-sm text-destructive">The businesses could not be loaded. Refresh to try again.</p>
          : rows.length === 0 ? <Empty title="No businesses yet">Add the first one above.</Empty>
          : (
            <PagedList className="qd-rows -my-2">
              {rows.map((r) => (
                <li key={r.id} className="py-5">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <p className="font-semibold text-foreground">{r.name}</p>
                        <span className="qd-status" data-status={r.status}>{STATUS[r.status] ?? r.status}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{r.customers === null ? "Customers not counted yet" : `${r.customers} customer${r.customers === 1 ? "" : "s"}`} · keeps {r.revenue_share_pct}%</p>
                    </div>
                    <Link to="/dashboard" search={{ partner: r.id }} className={`${quietBtn} shrink-0`}>Open</Link>
                  </div>
                  <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                    <p>{r.owner ? (r.owner.waiting ? `Waiting for ${r.owner.email}` : r.owner.email ?? "Owner linked") : "No owner yet"} · added {when(r.created_at)}</p>
                    <p className="break-words">{r.site_slug ? <Link to="/bank/$slug" params={{ slug: r.site_slug }} target="_blank" className="font-medium text-foreground underline underline-offset-4">/bank/{r.site_slug}</Link> : "No service link yet"}{r.site_host ? ` · ${r.site_host}` : ""}</p>
                    {r.asked_live_at ? <p className="font-semibold text-foreground">Applied to go live · {when(r.asked_live_at)} · <Link to="/dashboard/businesses" search={{ ...c.scope, view: "applications" }} className="underline underline-offset-4">Review</Link></p> : null}
                  </div>
                  <BusinessControls id={r.id} name={r.name} status={r.status} share={r.revenue_share_pct} />
                </li>
              ))}
            </PagedList>
          )}
      </section> : null}
      {view === "applications" ? <Applications rows={appRows} loading={apps.isPending} failed={apps.isError || apps.data?.ok === false} /> : null}
      {view === "float" ? <Treasury /> : null}
      {view === "invoices" ? <Invoices scope={c.scope} all /> : null}
      {view === "agreements" ? <Agreements /> : null}
      {view === "people" ? <><Everyone /><FindNumber /></> : null}
      {view === "activity" ? <Service /> : null}
      {view === "requests" ? <OwnerRequests /> : null}
      {view === "connect" ? <OwnerConnect /> : null}
      {view === "updates" ? <PartnerUpdates /> : null}
      {view === "add" ? <AddBusiness /> : null}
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
      <p className="mt-1 text-sm text-muted-foreground">{optedIn} opted-in {optedIn === 1 ? "partner" : "partners"}. Everyone can unsubscribe.</p>
      <form onSubmit={(event) => { void submit(event); }} className="mt-5 grid gap-4">
        <label className="block text-sm text-foreground">Subject<input required minLength={3} maxLength={140} value={subject} onChange={(event) => { setSubject(event.target.value); setReview(false); }} className={`${field} mt-1.5`} /></label>
        <label className="block text-sm text-foreground">Update<textarea required minLength={10} maxLength={5000} rows={5} value={body} onChange={(event) => { setBody(event.target.value); setReview(false); }} className={`${field} mt-1.5 min-h-32 resize-y py-3`} /></label>
        <div className="qd-form-grid">
          <label className="block text-sm text-foreground">Button link (optional)<input type="url" placeholder="https://usequarter.com/…" value={url} onChange={(event) => { setUrl(event.target.value); setReview(false); }} className={`${field} mt-1.5`} /></label>
          <label className="block text-sm text-foreground">Button text<input maxLength={40} placeholder="Read the update" value={label} onChange={(event) => { setLabel(event.target.value); setReview(false); }} className={`${field} mt-1.5`} /></label>
        </div>
        {review ? <p role="status" className="qd-review">Only to {optedIn} opted-in {optedIn === 1 ? "partner" : "partners"}. Essential account emails are untouched.</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryBtn} disabled={busy || optedIn === 0}>{busy ? "Sending…" : review ? `Send to ${optedIn}` : "Review"}</button>
          {review ? <button type="button" className={quietBtn} disabled={busy} onClick={() => setReview(false)}>Keep editing</button> : null}
        </div>
      </form>
      {rows.length ? <PagedList className="qd-rows mt-5 border-t border-border pt-2">{rows.map((row) => <li key={row.id} className="py-3 text-sm"><p className="font-medium text-foreground">{row.subject}</p><p className="mt-0.5 text-muted-foreground">{row.accepted_count} accepted · {row.failed_count} failed · {when(row.created_at)}</p></li>)}</PagedList> : null}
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
        toast.success(r.warning ?? (r.invited ? "Added. Their dashboard opens when they sign in." : "Business added"));
        setName(""); setEmail(""); setShare(""); setSlug("");
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["quarter-businesses"] }), queryClient.invalidateQueries({ queryKey: ["quarter-console"] })]);
      } else setError(r.message);
    } catch { setError("The business could not be added. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { void submit(e); }} aria-labelledby="add-h" className={panel}>
      <h2 id="add-h" className={heading}>A new business</h2>
      <p className="mt-1 text-sm text-muted-foreground">The owner's dashboard opens when they sign in.</p>
      <div className="qd-form-grid mt-5">
        <label className="block text-sm text-foreground">Business name
          <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1.5`} />
        </label>
        <label className="block text-sm text-foreground">Owner email (optional)
          <input type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1.5`} />
        </label>
        <label className="block text-sm text-foreground">Business keeps (%)
          <input inputMode="decimal" placeholder="Empty for test mode" value={share} onChange={(e) => setShare(e.target.value.replace(/[^\d.]/g, ""))} className={`${field} mt-1.5`} />
        </label>
        <label className="block text-sm text-foreground">Service short name (optional)
          <input placeholder="yourbusiness" maxLength={40} value={slug} onChange={(e) => setSlug(e.target.value)} className={`${field} mt-1.5`} />
        </label>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">Add a fee share to start live. Leave it empty for test mode.</p>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      <button type="submit" className={`${primaryBtn} mt-5`} disabled={busy || name.trim().length < 2 || (share !== "" && Number(share) > 100)}>{busy ? "Adding…" : "Add business"}</button>
    </form>
  );
}

const LEVEL = ["Guest", "Starter", "Verified", "Full"];
const money = (currency: string, v: string) => (currency === "ngn" ? naira(v) : `${v} ${currency.toUpperCase()}`);

/** Puts one customer on hold, or releases them. The first tap asks; the second does it. */
function HoldControl({ id, name, held }: { id: string; name: string; held: boolean }) {
  const queryClient = useQueryClient();
  const hold = useServerFn(quarterOwnerHold);
  const [asking, setAsking] = useState(false), [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true); setError(null);
    try {
      const r = await hold({ data: { customer: id, hold: !held, ...(reason.trim() ? { reason: reason.trim() } : {}) } });
      if (r.ok) { toast.success(r.held ? `${name} is on hold` : `${name} is released`); setAsking(false); setReason(""); await queryClient.invalidateQueries({ queryKey: ["quarter-oversee"] }); }
      else setError(r.message);
    } catch { setError("That could not be saved. Nothing changed."); }
    setBusy(false);
  }
  if (!asking) return <button type="button" className="mt-2 text-sm font-semibold text-foreground underline underline-offset-4" onClick={() => setAsking(true)}>{held ? "Release" : "Put on hold"}</button>;
  return (
    <div className="qd-inline-form">
      <p className="text-sm text-foreground">{held ? "They can sign in and use their money again." : "They cannot sign in, send or spend. Money sent to them still arrives."}</p>
      {held ? null : <label className="mt-3 block text-sm text-foreground">Reason (only you see it)<input maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={`${field} mt-1.5`} /></label>}
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void run(); }}>{busy ? "Saving…" : held ? "Release now" : "Put on hold now"}</button>
        <button type="button" className={quietBtn} disabled={busy} onClick={() => { setAsking(false); setError(null); }}>Cancel</button>
      </div>
    </div>
  );
}

const STATE_SAYS: Record<string, string> = {
  active: "Real customers and money.",
  testing: "Look around only. No real account, card or money is reached.",
  suspended: "Its financial services, keys and dashboard stop working.",
};
/** Live, test mode or off, and the share of fees a business keeps. Nothing is saved until the second tap. */
function BusinessControls({ id, name, status, share }: { id: string; name: string; status: string; share: number }) {
  const queryClient = useQueryClient();
  const change = useServerFn(quarterOwnerBusiness);
  const [open, setOpen] = useState(false), [to, setTo] = useState(status), [pct, setPct] = useState(status === "testing" ? "" : String(share));
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const shareChanged = pct !== "" && Number(pct) !== share, changed = to !== status || shareChanged;
  const needsShare = to === "active" && status === "testing" && pct === "";
  async function save() {
    if (!review) { setReview(true); return; }
    setBusy(true); setError(null);
    try {
      const r = await change({ data: { partner: id, ...(to !== status ? { status: to as "active" | "testing" | "suspended" } : {}), ...(pct !== "" && (shareChanged || to === "active") ? { revenue_share_pct: Number(pct) } : {}) } });
      if (r.ok) {
        toast.success(`${name} updated`); setOpen(false); setReview(false);
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["quarter-businesses"] }), queryClient.invalidateQueries({ queryKey: ["quarter-console"] })]);
      } else setError(r.message);
    } catch { setError("That could not be saved. Try again."); }
    setBusy(false);
  }
  if (!open) return <button type="button" className="mt-3 text-sm font-semibold text-foreground underline underline-offset-4" aria-expanded={false} onClick={() => { setTo(status); setPct(status === "testing" ? "" : String(share)); setOpen(true); }}>Manage</button>;
  return (
    <div className="qd-inline-form" data-testid="business-controls">
      <Choices<"active" | "testing" | "suspended"> label={`${name} is`} value={to as "active" | "testing" | "suspended"} options={[{ id: "active", label: "Live" }, { id: "testing", label: "Test mode" }, { id: "suspended", label: "Off" }]} onPick={(s) => { setTo(s); setReview(false); }} />
      <p className="text-sm text-muted-foreground">{STATE_SAYS[to] ?? ""}</p>
      <label className="block text-sm text-foreground">Business keeps (%)
        <input inputMode="decimal" value={pct} onChange={(e) => { setPct(e.target.value.replace(/[^\d.]/g, "")); setReview(false); }} className={`${field} mt-1.5 max-w-40`} />
      </label>
      {review ? <p role="status" className="qd-review">{to !== status ? `${name} becomes ${STATUS[to] ?? to}. ` : ""}{shareChanged ? `It keeps ${pct}% of fees. ` : ""}{to === "active" && status === "testing" ? "Its owner is emailed." : ""}</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !changed || needsShare || (pct !== "" && !(Number(pct) <= 100))} onClick={() => { void save(); }}>{busy ? "Saving…" : review ? "Yes, save" : "Review"}</button>
        <button type="button" className={quietBtn} disabled={busy} onClick={() => { setOpen(false); setReview(false); setError(null); }}>Cancel</button>
      </div>
    </div>
  );
}

/** Any customer or payment, across every business, with a hold for any customer. */
function Everyone() {
  const find = useServerFn(quarterOversee);
  const [kind, setKind] = useState<"customers" | "payments">("customers");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const found = useQuery({ queryKey: ["quarter-oversee", kind, q, page], queryFn: () => find({ data: { kind, page, ...(q ? { q } : {}) } }), placeholderData: (before) => before });
  const total = found.data?.total ?? 0, pages = pageCountOf(total);
  return (
    <section aria-labelledby="every-h" className={panel}>
      <h2 id="every-h" className={heading}>Find anyone</h2>
      <p className="mt-1 text-sm text-muted-foreground">Across every business.</p>
      <div className="mt-4"><Choices label="Find customers or payments" value={kind} options={[{ id: "customers", label: "Customers" }, { id: "payments", label: "Payments" }]} onPick={(k) => { setKind(k); setPage(1); }} /></div>
      <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); setPage(1); }}>
        <label className="sr-only" htmlFor="every-q">{kind === "customers" ? "Name, email, phone or account number" : "Payment reference or customer ID"}</label>
        <input id="every-q" className={field} value={typed} maxLength={80} autoComplete="off" enterKeyHint="search" onChange={(e) => setTyped(e.target.value)} placeholder={kind === "customers" ? "Name, email, phone or account" : "Payment reference or customer ID"} />
        <button type="submit" className={primaryBtn}>Find</button>
      </form>
      {found.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
        : found.isError || found.data?.ok === false ? <p role="alert" className="mt-4 text-sm text-destructive">That could not be loaded. Try again.</p>
        : total === 0 ? <Empty title={q ? "Nothing matches" : `No ${kind} yet`} />
        : (
          <>
            <p className="mt-5 text-sm text-muted-foreground" data-testid="every-total">{total.toLocaleString("en-NG")} {kind === "customers" ? (total === 1 ? "customer" : "customers") : (total === 1 ? "payment" : "payments")}</p>
            <ul className="qd-rows -my-2">
              {found.data?.kind === "customers" ? (found.data.rows as unknown[]).map((r) => {
                const c = r as { id: string; partner_id: string; business: string; name: string; email: string | null; phone: string | null; level: number; status: string; held: boolean; holdable: boolean; created_at: string };
                return (
                  <li key={c.id} className="py-4" data-testid="every-customer">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{c.name}{c.held ? <span className="text-destructive"> · On hold</span> : null}</p>
                        <p className="mt-0.5 text-sm text-muted-foreground">{c.business} · {LEVEL[c.level] ?? `Level ${c.level}`}</p>
                      </div>
                      <Link to="/dashboard/customers" search={{ partner: c.partner_id, q: c.email ?? c.name }} className={`${quietBtn} shrink-0`}>Open</Link>
                    </div>
                    <p className="mt-1 break-words text-sm text-muted-foreground">{[c.email, c.phone, `Joined ${when(c.created_at)}`].filter(Boolean).join(" · ")}</p>
                    {c.holdable ? <HoldControl id={c.id} name={c.name} held={c.held} /> : null}
                    <CustomerIdentity id={c.id} />
                  </li>
                );
              }) : ((found.data?.rows ?? []) as unknown[]).map((r) => {
                const t = r as { id: string; partner_id: string; business: string; kind: string; currency: string; amount: string; fee: string; quarter_share: string; business_share: string; status: string; created_at: string };
                return (
                  <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{kindName(t.kind)} <span className="tabular-nums text-muted-foreground">· {money(t.currency, t.amount)}</span></p>
                      <p className="mt-0.5 text-sm text-muted-foreground">{t.business} · {t.status} · {when(t.created_at)}</p>
                      <p className="mt-1 break-words text-sm tabular-nums text-muted-foreground">Fee {money(t.currency, t.fee)} · Quarter {money(t.currency, t.quarter_share)} · Business {money(t.currency, t.business_share)}</p>
                    </div>
                    <Link to="/dashboard/payments" search={{ partner: t.partner_id }} className={`${quietBtn} shrink-0`}>Open</Link>
                  </li>
                );
              })}
            </ul>
            <StepPager label="Result pages" page={page} pageCount={pages} hasPrev={page > 1} hasNext={page < pages} busy={found.isFetching} onPrev={() => setPage((n) => Math.max(1, n - 1))} onNext={() => setPage((n) => Math.min(pages, n + 1))} />
          </>
        )}
    </section>
  );
}

const BUILD: Record<string, string> = { building: "Building", shipping: "Going online", ready: "Ready", failed: "Needs attention" };

/** What each business's customer helper has been doing, Quarter's reserve with Custard AI, and every built product. */
function Service() {
  const load = useServerFn(quarterOverseeService);
  const decide = useServerFn(quarterOwnerProductReview);
  const cache = useQueryClient();
  const [confirm, setConfirm] = useState<{ partner: string; action: "deliver" | "repair" | "rebuild" } | null>(null);
  const review = useMutation({ mutationFn: decide, onSuccess: (result) => {
    if (result.ok) { setConfirm(null); void cache.invalidateQueries({ queryKey: ["quarter-oversee-service"] }); }
    else toast.error(result.message);
  } });
  const board = useQuery({ queryKey: ["quarter-oversee-service"], queryFn: () => load() });
  if (board.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading activity…</p>;
  if (board.isError || !board.data.ok) return <section className={panel}><p role="alert" className="text-sm text-destructive">Activity could not be loaded. Refresh to try again.</p></section>;
  const { reserve_usd } = board.data;
  const helpers = board.data.helpers as { partner_id: string; business: string; activity: { conversations_week: number; conversations_month: number; open_cases: number; follow_ups: number } | null }[];
  const products = board.data.products as { partner_id: string; business: string; state: string; url: string | null; price_usd: string | null; note: string | null; created_at: string }[];
  return <div className="space-y-5">
    {confirm ? <section className={panel} aria-label="Confirm website review">
      <p>{confirm.action === "deliver" ? "Deliver this website despite the review findings?" : confirm.action === "rebuild" ? "Build this product again from the start? The website online stays up until the new one is ready. This uses Quarter’s building account." : "Send this website back with the findings? This uses Quarter’s building account."}</p>
      <div className="mt-3 flex gap-2"><button className={primaryBtn} disabled={review.isPending} onClick={() => review.mutate({ data: confirm })}>Confirm</button><button className={quietBtn} disabled={review.isPending} onClick={() => setConfirm(null)}>Cancel</button></div>
      {review.isError ? <p role="alert">The decision could not be saved. Try again.</p> : null}
    </section> : null}
    <section aria-labelledby="service-h" className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="service-h" className={heading}>Customer helpers</h2><p className="mt-1 text-sm text-muted-foreground">Conversations and open follow-ups.</p></div>{reserve_usd ? <span className="qd-stat-chip">Reserve ${reserve_usd}</span> : null}</div>
      {helpers.length === 0 ? <Empty title="No customer helpers yet" /> : (
        <PagedList className="qd-rows -my-2">
          {helpers.map((h) => (
            <li key={h.partner_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{h.business}</p>
                <p className="mt-1 break-words text-sm tabular-nums text-muted-foreground">{h.activity ? `${h.activity.conversations_week} this week · ${h.activity.conversations_month} in 30 days · ${h.activity.open_cases} open · ${h.activity.follow_ups} follow-ups` : "No activity reported yet."}</p>
              </div>
              <Link to="/dashboard" search={{ partner: h.partner_id }} className={`${quietBtn} shrink-0`}>Open</Link>
            </li>
          ))}
        </PagedList>
      )}
    </section>
    <section aria-labelledby="builds-h" className={panel}>
      <h2 id="builds-h" className={heading}>Built products</h2>
      {products.length === 0 ? <Empty title="No products built yet" /> : <PagedList className="qd-rows -my-2">{products.map((p) => (
        <li key={p.partner_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
          <div className="min-w-0">
            <p className="font-semibold text-foreground">{p.business} <span className="font-normal text-muted-foreground">· {BUILD[p.state] ?? p.state}</span></p>
            <p className="mt-1 break-words text-sm text-muted-foreground">{[p.price_usd ? `$${p.price_usd} to launch` : null, p.note, `Started ${when(p.created_at)}`].filter(Boolean).join(" · ")}</p>
          </div>
          {p.state === "failed" && p.note?.startsWith("Held for your review") && p.url ? <div className="flex flex-wrap gap-2"><button className={quietBtn} onClick={() => setConfirm({ partner: p.partner_id, action: "repair" })}>Send back</button><button className={quietBtn} onClick={() => setConfirm({ partner: p.partner_id, action: "deliver" })}>Deliver</button></div> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {p.state === "ready" ? <button className={quietBtn} onClick={() => setConfirm({ partner: p.partner_id, action: "rebuild" })}>Build again</button> : null}
            {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className={`${quietBtn} shrink-0`}>Open</a> : <Link to="/dashboard" search={{ partner: p.partner_id }} className={`${quietBtn} shrink-0`}>Open</Link>}
          </div>
        </li>
      ))}</PagedList>}
    </section>
  </div>;
}
