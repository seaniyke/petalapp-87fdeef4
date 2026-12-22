import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterAddBusiness, quarterBusinesses, quarterCampaigns, quarterOversee, quarterOverseeService, quarterOwnerBusiness, quarterOwnerHold, quarterSendCampaign } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { kindName } from "@/lib/quarter-earnings";
import { field, heading, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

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
      <Everyone />
      <Service />
      <AddBusiness />
      <PartnerUpdates />
      <section aria-labelledby="all-h" className={panel}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 id="all-h" className={heading}>All businesses</h2>
          <Link to="/dashboard/prices" search={c.scope} className={`${quietBtn} shrink-0`}>Quarter's prices</Link>
        </div>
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
                  <BusinessControls id={r.id} name={r.name} status={r.status} share={r.revenue_share_pct} />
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
    <div className="mt-3 rounded-lg bg-muted p-3">
      <p className="text-sm text-foreground">{held ? "They can sign in and use their money again." : "They are signed out and cannot sign in, send or spend. Money sent to them still arrives."}</p>
      {held ? null : <label className="mt-3 block text-sm text-foreground">Reason (only you see it)<input maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={`${field} mt-1`} /></label>}
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void run(); }}>{busy ? "Saving…" : held ? "Release now" : "Put on hold now"}</button>
        <button type="button" className={quietBtn} disabled={busy} onClick={() => { setAsking(false); setError(null); }}>Cancel</button>
      </div>
    </div>
  );
}

const STATE_SAYS: Record<string, string> = {
  active: "Real customers and real money.",
  testing: "It can look around; no bank, card or money is reached.",
  suspended: "Its bank, its keys and its dashboard stop working.",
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
  if (!open) return <button type="button" className="col-span-2 justify-self-start text-sm font-semibold text-foreground underline underline-offset-4" aria-expanded={false} onClick={() => { setTo(status); setPct(status === "testing" ? "" : String(share)); setOpen(true); }}>Manage</button>;
  return (
    <div className="col-span-2 rounded-lg bg-muted p-3" data-testid="business-controls">
      <div role="group" aria-label={`${name} is`} className="flex flex-wrap gap-2">
        {(["active", "testing", "suspended"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={to === s} onClick={() => { setTo(s); setReview(false); }} className={`h-10 rounded-lg px-4 text-sm font-semibold transition-colors ${to === s ? "bg-foreground text-background" : "border border-foreground/20 text-foreground hover:border-foreground"}`}>{STATUS[s]}</button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{STATE_SAYS[to] ?? ""}</p>
      <label className="mt-3 block text-sm text-foreground">Share of fees it keeps (%)
        <input inputMode="decimal" value={pct} onChange={(e) => { setPct(e.target.value.replace(/[^\d.]/g, "")); setReview(false); }} className={`${field} mt-1 max-w-40`} />
      </label>
      {review ? <p role="status" className="mt-3 text-sm font-semibold text-foreground">{to !== status ? `${name} becomes ${STATUS[to] ?? to}.` : ""}{shareChanged ? ` It keeps ${pct}% of fees.` : ""}{to === "active" && status === "testing" ? " Its owner is emailed." : ""}</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryBtn} disabled={busy || !changed || needsShare || (pct !== "" && !(Number(pct) <= 100))} onClick={() => { void save(); }}>{busy ? "Saving…" : review ? "Yes, save" : "Save"}</button>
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
  const total = found.data?.total ?? 0, pages = Math.max(1, Math.ceil(total / 20));
  const tab = (k: "customers" | "payments", label: string) => (
    <button type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setPage(1); }} className={`h-10 rounded-lg px-4 text-sm font-semibold transition-colors ${kind === k ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>
  );
  return (
    <section aria-labelledby="every-h" className={panel}>
      <h2 id="every-h" className={heading}>Everyone on Quarter</h2>
      <div className="mt-4 flex flex-wrap items-center gap-2">{tab("customers", "Customers")}{tab("payments", "Payments")}</div>
      <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); setPage(1); }}>
        <label className="sr-only" htmlFor="every-q">{kind === "customers" ? "Name, email, phone or account number" : "Payment reference or customer ID"}</label>
        <input id="every-q" className={field} value={typed} maxLength={80} autoComplete="off" enterKeyHint="search" onChange={(e) => setTyped(e.target.value)} placeholder={kind === "customers" ? "Name, email, phone or account number" : "Payment reference or customer ID"} />
        <button type="submit" className={primaryBtn}>Find</button>
      </form>
      {found.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
        : found.isError || found.data?.ok === false ? <p role="alert" className="mt-4 text-sm text-destructive">That could not be loaded. Try again.</p>
        : total === 0 ? <p className="mt-4 text-sm text-muted-foreground">{q ? "Nothing matches that." : `No ${kind} yet.`}</p>
        : (
          <>
            <p className="mt-4 text-sm text-muted-foreground" data-testid="every-total">{total.toLocaleString("en-NG")} {kind === "customers" ? (total === 1 ? "customer" : "customers") : (total === 1 ? "payment" : "payments")}</p>
            <ul className="mt-1 divide-y divide-border">
              {found.data?.kind === "customers" ? (found.data.rows as unknown[]).map((r) => {
                const c = r as { id: string; partner_id: string; business: string; name: string; email: string | null; phone: string | null; level: number; status: string; held: boolean; holdable: boolean; created_at: string };
                return (
                  <li key={c.id} className="py-3" data-testid="every-customer">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{c.name} <span className="font-normal text-muted-foreground">· {c.business}</span>{c.held ? <span className="font-semibold text-destructive"> · On hold</span> : null}</p>
                        <p className="truncate text-sm text-muted-foreground">{[c.email, c.phone, LEVEL[c.level] ?? `Level ${c.level}`, `joined ${when(c.created_at)}`].filter(Boolean).join(" · ")}</p>
                      </div>
                      <Link to="/dashboard/customers" search={{ partner: c.partner_id, q: c.email ?? c.name }} className={`${quietBtn} shrink-0`}>Open</Link>
                    </div>
                    {c.holdable ? <HoldControl id={c.id} name={c.name} held={c.held} /> : null}
                  </li>
                );
              }) : ((found.data?.rows ?? []) as unknown[]).map((r) => {
                const t = r as { id: string; partner_id: string; business: string; kind: string; currency: string; amount: string; fee: string; quarter_share: string; business_share: string; status: string; created_at: string };
                return (
                  <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{kindName(t.kind)} <span className="font-normal tabular-nums text-muted-foreground">· {money(t.currency, t.amount)} · {t.business}</span></p>
                      <p className="truncate text-sm tabular-nums text-muted-foreground">{t.status} · fee {money(t.currency, t.fee)} · Quarter {money(t.currency, t.quarter_share)} · business {money(t.currency, t.business_share)} · {when(t.created_at)}</p>
                    </div>
                    <Link to="/dashboard/payments" search={{ partner: t.partner_id }} className={`${quietBtn} shrink-0`}>Open</Link>
                  </li>
                );
              })}
            </ul>
            {pages > 1 ? (
              <div className="mt-4 flex items-center justify-between gap-3">
                <button type="button" className={quietBtn} disabled={page <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))}>Previous</button>
                <p className="text-sm tabular-nums text-muted-foreground">Page {page} of {pages}</p>
                <button type="button" className={quietBtn} disabled={page >= pages} onClick={() => setPage((n) => Math.min(pages, n + 1))}>Next</button>
              </div>
            ) : null}
          </>
        )}
    </section>
  );
}

const BUILD: Record<string, string> = { building: "Being written", shipping: "Being put online", ready: "Ready", failed: "Stopped, needs you" };

/** What each business's customer helper has been doing, Quarter's reserve with Custard AI, and every built product. */
function Service() {
  const load = useServerFn(quarterOverseeService);
  const board = useQuery({ queryKey: ["quarter-oversee-service"], queryFn: () => load() });
  if (board.isPending) return null;
  if (board.isError || !board.data.ok) return <section className={panel}><p role="alert" className="text-sm text-destructive">Customer service could not be loaded. Refresh to try again.</p></section>;
  const { reserve_usd } = board.data;
  const helpers = board.data.helpers as { partner_id: string; business: string; activity: { conversations_week: number; conversations_month: number; open_cases: number; follow_ups: number } | null }[];
  const products = board.data.products as { partner_id: string; business: string; state: string; url: string | null; price_usd: string | null; note: string | null; created_at: string }[];
  return (
    <section aria-labelledby="service-h" className={panel}>
      <h2 id="service-h" className={heading}>Customer service and builds</h2>
      {reserve_usd ? <p className="mt-2 text-sm text-muted-foreground">Quarter's reserve with Custard AI: <span className="font-semibold tabular-nums text-foreground">${reserve_usd}</span></p> : null}
      {helpers.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No business has a customer helper yet.</p> : (
        <ul className="mt-2 divide-y divide-border">
          {helpers.map((h) => (
            <li key={h.partner_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{h.business}</p>
                <p className="truncate text-sm tabular-nums text-muted-foreground">{h.activity ? `${h.activity.conversations_week} conversations this week · ${h.activity.conversations_month} in 30 days · ${h.activity.open_cases} open cases · ${h.activity.follow_ups} follow-ups waiting` : "Custard AI did not answer for this business."}</p>
              </div>
              <Link to="/dashboard" search={{ partner: h.partner_id }} className={`${quietBtn} shrink-0`}>Open</Link>
            </li>
          ))}
        </ul>
      )}
      {products.length > 0 ? (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {products.map((p) => (
            <li key={p.partner_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{p.business} <span className="font-normal text-muted-foreground">· {BUILD[p.state] ?? p.state}</span></p>
                <p className="truncate text-sm text-muted-foreground">{[p.price_usd ? `goes live at $${p.price_usd}` : null, p.note, `started ${when(p.created_at)}`].filter(Boolean).join(" · ")}</p>
              </div>
              {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className={`${quietBtn} shrink-0`}>Open</a> : <Link to="/dashboard" search={{ partner: p.partner_id }} className={`${quietBtn} shrink-0`}>Open</Link>}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
