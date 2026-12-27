import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { quarterInvoiceOpen, quarterSaveAddress, quarterSiteHostCheck } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { recordName } from "@/lib/quarter-address";
import { serviceAddress, type Part } from "@/lib/quarter-plan";
import { field, heading, hint, panel, primaryBtn, quietBtn } from "./use-console";

type Scope = { partner?: string };
type Business = {
  id: string; status: string; site_slug: string | null; site_host: string | null; site_host_status: string | null; launch_paid_at: string | null;
  parts?: Part[] | null;
};
/** What the one-time charge for an own domain name is, as the server worked it out. */
type Launch = { fee_usd: string | null; available: boolean; built?: boolean };
type Facts = { own_url: string | null; short_url: string | null; point_to: string | null };
type Step = "record" | "certificate" | "live" | null;

const HOST_WATCH_MS = 300_000;
const quiet = "text-sm font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground";

/** A value that copies itself when tapped, shown in full. */
function Tap({ value, name, big, shown }: { value: string; name: string; big?: boolean; shown?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try { await navigator.clipboard.writeText(value); setState("copied"); window.setTimeout(() => setState("idle"), 2000); }
    catch { setState("failed"); }
  }
  return (
    <button type="button" className="qd-tap" aria-label={`Copy ${name}`} onClick={() => { void copy(); }}>
      <span className={big ? "min-w-0 break-all text-base font-semibold tracking-[-0.01em] text-foreground" : "min-w-0 break-all font-mono text-[13px] text-foreground"}>{shown ?? value}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground" aria-live="polite">
        {state === "copied" ? <><Check size={15} aria-hidden="true" />Copied</> : state === "failed" ? "Select it to copy" : <Copy size={15} aria-hidden="true" />}
      </span>
    </button>
  );
}

/** One address of the bank: what it is, whether it works yet, the address in full, and a way to open it. */
function Address({ url, title, state, live }: { url: string; title: string; state: string; live: boolean }) {
  return (
    <div className="qd-addr" data-testid="bank-address">
      <p className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <span className={live ? "qd-dot" : "qd-dot qd-dot-wait"} aria-hidden="true" />{title} · {state}
      </p>
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
        <Tap value={url} shown={url.replace(/^https:\/\//, "")} name="this link" big />
        <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${url}`} className="qd-addr-go"><ArrowUpRight size={18} aria-hidden="true" /></a>
      </div>
    </div>
  );
}

/**
 * The one place a business sets where its bank lives: its short name, its own domain name, the single record to
 * add for it and whether it is live yet. The price of an own domain name is shown only when the owner asks for
 * one, and paid by invoice. While the domain name waits, the card asks by itself for a few minutes.
 */
export function BankAddress({ partner, scope, facts, launch, free }: { partner: Business; scope: Scope; facts: Facts; launch: Launch | null; free?: boolean }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveAddress), check = useServerFn(quarterSiteHostCheck), openFn = useServerFn(quarterInvoiceOpen);
  const navigate = useNavigate();
  const [editing, setEditing] = useState<"name" | "host" | "remove" | "pay" | null>(partner.site_slug ? null : "name");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [since, setSince] = useState(() => Date.now());
  const approved = partner.status === "active";
  const parts = partner.parts ?? null;
  const host = partner.site_host;
  const waiting = Boolean(host) && partner.site_host_status !== "active";
  const status = useQuery({
    queryKey: ["quarter-site-host", scope.partner ?? null, host], queryFn: () => check({ data: scope }), enabled: waiting, staleTime: 0, retry: false,
    refetchInterval: (q) => (q.state.data?.ok && q.state.data.step !== "live" && Date.now() - since < HOST_WATCH_MS ? 15_000 : false),
  });
  const step: Step = !host ? null : !waiting ? "live" : status.data?.ok ? status.data.step : null;
  useEffect(() => { if (waiting && step === "live") void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }, [waiting, step, queryClient]);

  // An own domain name is paid for once, before it is typed. Quarter's owner adds one without the charge.
  const paid = Boolean(partner.launch_paid_at) || free === true;
  function wantHost() { if (paid || host) start("host"); else { setError(null); setEditing("pay"); } }
  /** Opens the invoice for an own domain name and goes straight to its bank transfer. Nothing is charged here. */
  async function payNow() {
    setBusy(true); setError(null);
    try {
      const r = await openFn({ data: { ...scope, kind: "domain" } });
      if (r.ok) { await navigate({ to: "/dashboard/pay", search: { ...scope, invoice: r.invoice } }); return; }
      if (r.code === "already_paid") { await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); start("host"); }
      else setError(r.message);
    } catch { setError("Your invoice could not be opened just now. Nothing was charged. Try again."); }
    setBusy(false);
  }
  function start(what: "name" | "host") { setValue(what === "name" ? partner.site_slug ?? "" : host ?? ""); setError(null); setEditing(what); }

  // Only the name or the address is sent; nothing else about the bank is touched.
  async function send(change: { site_slug?: string | null; site_host?: string | null }, done: string) {
    setBusy(true); setError(null);
    try {
      const r = await save({ data: { ...scope, ...change } });
      if (r.ok) { setEditing(null); setSince(Date.now()); toast.success(done); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("That could not be saved. Try again."); }
    setBusy(false);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const v = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (editing === "name") void send({ site_slug: v || null }, "Saved");
    else if (editing === "host") void send({ site_host: v || null }, v ? "Saved. Add the record below to finish." : "Removed");
  }

  const pointTo = facts.point_to;
  const short = recordName(host);
  return (
    <section id="address" aria-labelledby="address-h" className={`${panel} scroll-mt-28`}>
      <h2 id="address-h" className={heading}>{partner.site_slug ? "Your service link" : "Name your service"}</h2>
      <p className={hint}>{partner.site_slug ? "Share it anywhere. Tap to copy." : "A short name gives you your link and your setup prompt straight away."}</p>

      <div className="mt-4 space-y-2">
        {host ? <Address url={serviceAddress(`https://${host}`, parts)} title="Your domain name" live={step === "live"} state={step === "live" ? "Live" : step === "certificate" ? "Securing it" : "Waiting for your record"} /> : null}
        {facts.short_url ? <Address url={serviceAddress(facts.short_url, parts)} title={host ? "Your Quarter link" : "Your link"} state={approved ? "Live" : "Test mode"} live={approved} /> : null}
      </div>

      {!approved && facts.short_url && editing === null ? (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-muted p-4" data-testid="practice-entry">
          <p className="min-w-0 text-sm text-muted-foreground"><span className="block font-semibold text-foreground">Try it as a customer</span>Open an account and use every screen with practice money. No real money moves until you're live.</p>
          <a className={primaryBtn} href={serviceAddress(facts.short_url, parts)} target="_blank" rel="noreferrer">Open</a>
        </div>
      ) : null}

      {host && editing === null && step !== "live" ? (
        <div className="mt-5" data-testid="host-record">
          <h3 className="text-[15px] font-semibold text-foreground">One record to add</h3>
          <p className={hint}>Add it where you manage your domain. This card turns live by itself.</p>
          <dl className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border">
            <div className="qd-rec"><dt>Type</dt><dd><Tap value="CNAME" name="the type" /></dd></div>
            <div className="qd-rec"><dt>Name</dt><dd><Tap value={host} name="the name" />{short ? <p className="px-3 pb-2.5 text-xs text-muted-foreground">Some providers want only <span className="font-mono text-foreground">{short}</span></p> : null}</dd></div>
            <div className="qd-rec"><dt>Points to</dt><dd>{pointTo ? <Tap value={pointTo} name="where it points" /> : <p className="px-3 py-3 text-sm text-muted-foreground">Ask Quarter for this value</p>}</dd></div>
          </dl>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm" data-testid="host-status">
            <p role="status" className="text-muted-foreground">
              {step === "certificate" ? "Record found. Securing your domain name, usually a few minutes."
                : step === "record" ? "Not seen yet. It can take up to an hour after you add it."
                : status.data && !status.data.ok ? status.data.message
                : status.isError ? "We couldn't check your domain name just now."
                : "Checking…"}
            </p>
            <button type="button" className={quiet} disabled={status.isFetching} onClick={() => { setSince(Date.now()); void status.refetch(); }}>{status.isFetching ? "Checking…" : "Check now"}</button>
          </div>
        </div>
      ) : null}

      {editing === "name" || editing === "host" ? (
        <form onSubmit={submit} className="mt-5">
          <label className="block text-sm font-medium text-foreground" htmlFor="address-field">{editing === "name" ? "Short name" : "Your domain name"}</label>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <input id="address-field" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode={editing === "host" ? "url" : "text"} placeholder={editing === "name" ? "yourbusiness" : "app.yourbusiness.com"} maxLength={editing === "name" ? 40 : 253} required={editing === "name"} value={value} onChange={(e) => setValue(e.target.value)} className={field} />
            <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            {partner.site_slug ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { setEditing(null); setError(null); }}>Cancel</button> : null}
          </div>
          {editing === "host" ? <p className={hint}>The record to add appears here as soon as you save.</p> : null}
        </form>
      ) : null}
      {editing === "pay" ? (
        <div className="mt-5 rounded-2xl border border-border p-4" data-testid="domain-price">
          {launch?.built ? (
            <>
              <p className="text-[15px] font-semibold text-foreground">Launch your product first</p>
              <p className={hint}>Your domain name comes with it.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to="/dashboard" search={scope} className={primaryBtn}>Go to Home</Link>
                <button type="button" className={quietBtn} onClick={() => setEditing(null)}>Not now</button>
              </div>
            </>
          ) : launch?.available && launch.fee_usd ? (
            <>
              <p className="text-[15px] font-semibold text-foreground">Your own domain name</p>
              <p className={hint}>${launch.fee_usd}, once, by bank transfer. The domain itself is paid where you buy it.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void payNow(); }}>{busy ? "Opening your invoice…" : `Pay $${launch.fee_usd}`}</button>
                <button type="button" className={quietBtn} disabled={busy} onClick={() => { setEditing(null); setError(null); }}>Not now</button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-foreground">We couldn't get the price just now. Nothing was charged.</p>
              <button type="button" className={`${quietBtn} mt-3`} onClick={() => setEditing(null)}>Close</button>
            </>
          )}
        </div>
      ) : null}
      {editing === "remove" ? (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-foreground">Stop using {host}?</p>
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void send({ site_host: null }, "Removed"); }}>{busy ? "Removing…" : "Remove"}</button>
          <button type="button" className={quietBtn} disabled={busy} onClick={() => setEditing(null)}>Keep</button>
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}

      {editing === null && partner.site_slug ? (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4">
          {host ? (
            <>
              <button type="button" className={quiet} onClick={() => start("host")}>Change your domain name</button>
              <button type="button" className={quiet} onClick={() => { setError(null); setEditing("remove"); }}>Remove it</button>
            </>
          ) : approved ? <button type="button" className={`${quietBtn} border-transparent bg-muted`} onClick={wantHost}>Use your own domain name</button>
            : <p className="text-sm text-muted-foreground">Your own domain name opens once you're live.</p>}
          <button type="button" className={quiet} onClick={() => start("name")}>Change short name</button>
        </div>
      ) : null}
    </section>
  );
}
