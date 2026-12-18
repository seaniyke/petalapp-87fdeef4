import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { quarterSaveBank, quarterSiteHostCheck } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { recordName } from "@/lib/quarter-address";
import { field, heading, hint, panel, primaryBtn, quietBtn } from "./use-console";

type Scope = { partner?: string };
type Business = {
  id: string; status: string; site_slug: string | null; site_host: string | null; site_host_status: string | null;
  exchange_fee_pct: number; exchange_fee_usdt: number; assistant_enabled: boolean; signup_enabled: boolean; sender_name: string | null; reply_to_email: string | null;
};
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
        <Tap value={url} shown={url.replace(/^https:\/\//, "")} name="this address" big />
        <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${url}`} className="qd-addr-go"><ArrowUpRight size={18} aria-hidden="true" /></a>
      </div>
    </div>
  );
}

/**
 * The one place a business sets where its bank lives: its short name, its own address, the single record to add
 * for it and whether it is live yet. While the address waits, the card asks by itself for a few minutes.
 */
export function BankAddress({ partner, scope, facts }: { partner: Business; scope: Scope; facts: Facts }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveBank), check = useServerFn(quarterSiteHostCheck);
  const [editing, setEditing] = useState<"name" | "host" | "remove" | null>(partner.site_slug ? null : "name");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [since, setSince] = useState(() => Date.now());
  const approved = partner.status === "active";
  const host = partner.site_host;
  const waiting = Boolean(host) && partner.site_host_status !== "active";
  const status = useQuery({
    queryKey: ["quarter-site-host", scope.partner ?? null, host], queryFn: () => check({ data: scope }), enabled: waiting, staleTime: 0, retry: false,
    refetchInterval: (q) => (q.state.data?.ok && q.state.data.step !== "live" && Date.now() - since < HOST_WATCH_MS ? 15_000 : false),
  });
  const step: Step = !host ? null : !waiting ? "live" : status.data?.ok ? status.data.step : null;
  useEffect(() => { if (waiting && step === "live") void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }, [waiting, step, queryClient]);

  function start(what: "name" | "host") { setValue(what === "name" ? partner.site_slug ?? "" : host ?? ""); setError(null); setEditing(what); }

  // Only the name or the address changes here; everything else about the bank is sent back as it is.
  async function send(change: { site_slug?: string | null; site_host?: string | null }, done: string) {
    setBusy(true); setError(null);
    try {
      const r = await save({ data: { ...scope, bank: {
        site_slug: partner.site_slug, site_host: host, exchange_fee_pct: partner.exchange_fee_usdt > 0 ? 0 : partner.exchange_fee_pct, exchange_fee_usdt: partner.exchange_fee_usdt > 0 ? partner.exchange_fee_usdt.toFixed(2) : "0",
        assistant_enabled: partner.assistant_enabled, signup_enabled: partner.signup_enabled, sender_name: partner.sender_name, reply_to_email: partner.reply_to_email, ...change,
      } } });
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
      <h2 id="address-h" className={heading}>{partner.site_slug ? "Your bank's address" : "Name your bank"}</h2>
      <p className={hint}>{partner.site_slug ? "Share it anywhere. Tap an address to copy it." : "A short name gives your bank its link straight away."}</p>

      <div className="mt-4 space-y-2">
        {host ? <Address url={`https://${host}`} title="Your own address" live={step === "live"} state={step === "live" ? "Live" : step === "certificate" ? "Securing it" : "Waiting for your record"} /> : null}
        {facts.short_url ? <Address url={facts.short_url} title={host ? "Always works" : "Your link"} state="Live" live /> : null}
      </div>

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
              {step === "certificate" ? "Record found. Securing your address, usually a few minutes."
                : step === "record" ? "Not seen yet. It can take up to an hour after you add it."
                : status.data && !status.data.ok ? status.data.message
                : status.isError ? "We couldn't check your address just now."
                : "Checking…"}
            </p>
            <button type="button" className={quiet} disabled={status.isFetching} onClick={() => { setSince(Date.now()); void status.refetch(); }}>{status.isFetching ? "Checking…" : "Check now"}</button>
          </div>
        </div>
      ) : null}

      {editing === "name" || editing === "host" ? (
        <form onSubmit={submit} className="mt-5">
          <label className="block text-sm font-medium text-foreground" htmlFor="address-field">{editing === "name" ? "Short name" : "Your own address"}</label>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <input id="address-field" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode={editing === "host" ? "url" : "text"} placeholder={editing === "name" ? "yourbusiness" : "banking.yourbusiness.com"} maxLength={editing === "name" ? 40 : 253} required={editing === "name"} value={value} onChange={(e) => setValue(e.target.value)} className={field} />
            <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            {partner.site_slug ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { setEditing(null); setError(null); }}>Cancel</button> : null}
          </div>
          {editing === "host" ? <p className={hint}>The record to add appears here as soon as you save.</p> : null}
        </form>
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
              <button type="button" className={quiet} onClick={() => start("host")}>Change your address</button>
              <button type="button" className={quiet} onClick={() => { setError(null); setEditing("remove"); }}>Remove it</button>
            </>
          ) : approved ? <button type="button" className={`${quietBtn} border-transparent bg-muted`} onClick={() => start("host")}>Use your own address</button>
            : <p className="text-sm text-muted-foreground">Your own address opens once Quarter approves your business.</p>}
          <button type="button" className={quiet} onClick={() => start("name")}>Change short name</button>
        </div>
      ) : null}
    </section>
  );
}
