import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { quarterCreateKey, quarterInstall, quarterKeys, quarterRevokeKey, quarterSaveSettings, quarterSiteHostCheck } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { Code, CopyButton, More } from "@/components/quarter/console-ui";
import { quarterPrompt, toolList } from "@/components/quarter/prompt";
import { field, heading, hint, label, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/install")({ component: ConnectPage });

type Scope = { partner?: string };
type Facts = { own_url: string | null; short_url: string | null; point_to: string | null; api_base: string };

const HOST_WATCH_MS = 300_000;
/**
 * Whether the business's own address is serving yet. While it waits, the page asks by itself for a few minutes
 * and on "Check now"; once it is live the dashboard is told and the address is marked live.
 */
function HostStatus({ scope, host, saved }: { scope: Scope; host: string; saved: string | null }) {
  const queryClient = useQueryClient();
  const check = useServerFn(quarterSiteHostCheck);
  const [since] = useState(() => Date.now());
  const waiting = saved !== "active";
  const status = useQuery({
    queryKey: ["quarter-site-host", scope.partner ?? null, host], queryFn: () => check({ data: scope }), enabled: waiting, staleTime: 0, retry: false,
    refetchInterval: (q) => (q.state.data?.ok && q.state.data.step !== "live" && Date.now() - since < HOST_WATCH_MS ? 15_000 : false),
  });
  const step = !waiting ? "live" : status.data?.ok ? status.data.step : null;
  useEffect(() => { if (waiting && step === "live") void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }, [waiting, step, queryClient]);
  return (
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm" data-testid="host-status">
      <p role="status" className={step === "live" ? "font-medium text-foreground" : "text-muted-foreground"}>
        {step === "live" ? "Live. Your bank opens on this address."
          : step === "certificate" ? "Record found. The secure certificate is being issued, usually within a few minutes."
          : step === "record" ? "Waiting for the record. It can take up to an hour to show after you add it."
          : status.data && !status.data.ok ? status.data.message
          : status.isError ? "We couldn't check your address just now."
          : "Checking…"}
      </p>
      {waiting && step !== "live" ? <button type="button" className={`${quietBtn} shrink-0`} disabled={status.isFetching} onClick={() => { void status.refetch(); }}>{status.isFetching ? "Checking…" : "Check now"}</button> : null}
    </div>
  );
}

/** Everything about putting the bank in front of customers: the prompt first, then other ways, then the technical parts. */
function ConnectPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterInstall);
  const partner = c.data?.partner;
  const facts = useQuery({ queryKey: ["quarter-install", c.scope.partner ?? null, partner?.site_slug ?? null, partner?.site_host ?? null], queryFn: () => load({ data: c.scope }), enabled: Boolean(partner) });
  // A link to one part of this screen (#developers) arrives before the screen has loaded, so go there once it has.
  const ready = Boolean(facts.data);
  const [part, setPart] = useState("");
  const hash = useRouterState({ select: (s) => s.location.hash });
  useEffect(() => {
    const id = hash.replace(/^#/, "");
    if (!ready || !id) return;
    setPart(id);
    // After the row has opened.
    const frame = window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    return () => window.cancelAnimationFrame(frame);
  }, [ready, hash]);
  if (!partner) return null;
  if (facts.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  if (facts.isError || !facts.data) return <p role="alert" className="text-sm text-destructive">This page could not be loaded. Refresh to try again.</p>;

  const f: Facts = facts.data;
  const bank = f.own_url ?? f.short_url;
  const live = partner.status === "active";

  return (
    <div className="space-y-5">
      {bank ? <PromptCard prompt={quarterPrompt({ name: partner.name, bank, color: partner.brand_color })} /> : (
        <section aria-labelledby="name-h" className={`${panel} qd-hero`}>
          <h2 id="name-h" className="font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">Name your bank first.</h2>
          <p className="mt-2 text-sm text-muted-foreground">Give it a short name and your prompt and link appear here, ready to copy.</p>
          <Link to="/dashboard/settings" search={c.scope} className={`${primaryBtn} mt-5`}>Open Settings</Link>
        </section>
      )}

      {bank ? (
        <section aria-labelledby="link-h" className={panel}>
          <h2 id="link-h" className={heading}>Or just share your link</h2>
          <p className={hint}>This is your whole bank. Send it to customers or link to it anywhere.</p>
          <div className="mt-4 space-y-2">
            {[f.own_url, f.short_url].filter((u): u is string => Boolean(u)).map((u) => (
              <div key={u} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                <p className="truncate rounded-lg bg-muted px-3 py-3 font-mono text-xs text-foreground" data-testid="bank-address">{u}</p>
                <CopyButton text={u} className={`${quietBtn} shrink-0`} />
                <a className={`${quietBtn} shrink-0`} href={u} target="_blank" rel="noreferrer">Open</a>
              </div>
            ))}
          </div>
          {partner.site_host ? (
            <div className="mt-4 border-t border-border">
              <More title={partner.site_host_status === "active" ? "Your own address is live" : "Finish your own address"} hint={partner.site_host_status === "active" ? "The record you added, in case you need it again." : "One record to add where you manage your domain."} open={partner.site_host_status === "waiting"}>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-xl bg-muted p-4 text-sm">
                  <dt className="text-muted-foreground">Type</dt><dd className="font-mono text-foreground">CNAME</dd>
                  <dt className="text-muted-foreground">Name</dt><dd className="break-all font-mono text-foreground">{partner.site_host}</dd>
                  <dt className="text-muted-foreground">Points to</dt><dd className="break-all font-mono text-foreground">{f.point_to ?? "Ask Quarter for this value"}</dd>
                </dl>
                <HostStatus scope={c.scope} host={partner.site_host} saved={partner.site_host_status} />
              </More>
            </div>
          ) : null}
          <p className={partner.site_host ? "border-t border-border pt-4 text-sm" : "mt-4 text-sm"}>
            <Link to="/dashboard/settings" search={c.scope} hash="bank-h" className="font-medium text-foreground underline underline-offset-4">{partner.site_host ? "Change your link" : "Change your link or use your own address"}</Link>
          </p>
        </section>
      ) : null}

      <section aria-labelledby="more-h" className={panel}>
        <h2 id="more-h" className={heading}>Optional extras</h2>
        <p className={hint}>The prompt or the link is all you need. Open one only if you want it.</p>
        <div className="mt-4 divide-y divide-border border-y border-border">
          {bank ? (
            <>
              <More title="A button for your website" hint="Opens your bank in your colour.">
                <Code label="Paste anywhere on your site" code={websiteButton(bank, partner.name, partner.brand_color ?? "#111111", partner.on_color ?? "#ffffff")} />
              </More>
              <More title="A screen in your phone app" hint="Customers sign in once and stay signed in.">
                <Code label="React Native" code={reactNative(bank)} />
                <Code label="Flutter" code={flutter(bank)} />
              </More>
            </>
          ) : null}
          <More title="Skip sign-in for customers you already know" hint="Your developer opens each customer's account from your server.">
            <p className="text-sm text-muted-foreground">Uses a key (in Keys, below) and the ID Quarter gave that customer.{live ? "" : " Opens once Quarter approves your business."}</p>
            <Code label="On your server" code={serverCode(f.api_base, Boolean(partner.support_agent_id))} />
            <Code label="Or from a terminal" code={curlCode(f.api_base)} />
            <Code label="Then show the address you got back" code={frameCode(partner.name)} />
            <FrameSites key={partner.id} partner={partner} scope={c.scope} />
          </More>
          <More id="developers" title="Keys" hint="For your developer, if your own server talks to Quarter." open={part === "developers"}>
            <Keys scope={c.scope} live={live} />
          </More>
          <More title="Alerts to your server" hint="Quarter tells your server about deposits, payments, cards and identity checks.">
            <AlertForm key={partner.id} partner={partner} scope={c.scope} />
          </More>
        </div>
      </section>
    </div>
  );
}

function PromptCard({ prompt }: { prompt: string }) {
  return (
    <section aria-labelledby="prompt-h" className={`${panel} qd-hero`}>
      <h2 id="prompt-h" className="font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">Paste one prompt. Your bank is in your product.</h2>
      <p className="mt-2 text-sm text-muted-foreground">Works in {toolList()}. Your bank address is already filled in.</p>
      <CopyButton text={prompt} label="Copy the prompt" done="Prompt copied" className={`${primaryBtn} mt-5`} />
      <details className="qd-more qd-more-dark group mt-5">
        <summary><span className="text-sm font-semibold text-foreground">Read the prompt</span></summary>
        <pre tabIndex={0} aria-label="Your Quarter prompt" className="max-h-80 overflow-y-auto whitespace-pre-wrap pb-2 font-mono text-xs leading-relaxed text-muted-foreground">{prompt}</pre>
      </details>
    </section>
  );
}

type KeyRow = { id: string; prefix: string; mode: "test" | "live"; created_at: string; last_used_at: string | null; revoked: boolean };

function Keys({ scope, live }: { scope: Scope; live: boolean }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterKeys);
  const create = useServerFn(quarterCreateKey);
  const revoke = useServerFn(quarterRevokeKey);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState<string | null>(null);
  const key = ["quarter-keys", scope.partner ?? null];
  const keys = useQuery({ queryKey: key, queryFn: () => load({ data: scope }) });
  const rows: KeyRow[] = keys.data?.keys ?? [];

  async function make(mode: "test" | "live") {
    setBusy(true); setError(null); setFresh(null);
    try {
      const r = await create({ data: { ...scope, mode } });
      if (r.ok) { setFresh(r.api_key); await queryClient.invalidateQueries({ queryKey: key }); } else setError(r.message);
    } catch { setError("The key could not be created. Try again."); }
    setBusy(false);
  }
  async function off(id: string) {
    setBusy(true); setError(null);
    try {
      const r = await revoke({ data: { ...scope, id } });
      if (r.ok) { toast.success("Key switched off"); await queryClient.invalidateQueries({ queryKey: key }); } else setError(r.message);
    } catch { setError("The key could not be switched off. Try again."); }
    setConfirmOff(null); setBusy(false);
  }

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Keep them on your server, never in an app or web page.{live ? "" : " Live keys open once Quarter approves you."}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
          {live ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { void make("live"); }}>New live key</button> : null}
          <button type="button" className={quietBtn} disabled={busy} onClick={() => { void make("test"); }}>New test key</button>
        </div>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      {fresh ? (
        <div role="status" className="mt-4 rounded-xl bg-muted p-4">
          <p className="text-sm text-foreground">Your new key. Copy it now; it is not shown again.</p>
          <p className="mt-2 break-all font-mono text-xs text-foreground" data-testid="new-key">{fresh}</p>
          <CopyButton text={fresh} label="Copy key" done="Key copied" className={`${quietBtn} mt-3`} />
        </div>
      ) : null}
      {keys.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading keys…</p> : rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No keys yet.</p> : (
        <ul className="mt-4 divide-y divide-border">
          {rows.map((k) => (
            <li key={k.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs text-foreground">{k.prefix}… <span className="font-sans text-muted-foreground">· {k.mode === "live" ? "Live" : "Test"}{k.revoked ? " · Switched off" : ""}</span></p>
                <p className="truncate text-xs text-muted-foreground">{k.last_used_at ? `Last used ${when(k.last_used_at)}` : `Made ${when(k.created_at)}, never used`}</p>
              </div>
              {k.revoked ? null : confirmOff === k.id ? (
                <div className="flex shrink-0 gap-2">
                  <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void off(k.id); }}>Switch off</button>
                  <button type="button" className={quietBtn} onClick={() => setConfirmOff(null)}>Keep</button>
                </div>
              ) : <button type="button" className="shrink-0 text-sm font-semibold text-foreground underline underline-offset-4" onClick={() => setConfirmOff(k.id)}>Switch off</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type P = { brand_color: string | null; support_agent_id: string | null; embed_origins: string[]; webhook_url: string | null };
type Change = { embed_origins?: string[]; webhook_url?: string | null };

/** Saves one of the two server settings; the other, and the look, are sent back unchanged. */
function useServerSetting(partner: P, scope: Scope) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveSettings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(change: Change): Promise<{ secret: string | null } | null> {
    setBusy(true); setError(null);
    let done: { secret: string | null } | null = null;
    try {
      const r = await save({ data: { ...scope, settings: { brand_color: partner.brand_color, support_agent_id: partner.support_agent_id, embed_origins: partner.embed_origins, webhook_url: partner.webhook_url, ...change } } });
      if (r.ok) { toast.success("Saved"); done = { secret: "webhook_secret" in r ? r.webhook_secret : null }; await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("That could not be saved. Try again."); }
    setBusy(false);
    return done;
  }
  return { busy, error, run };
}

/** Where on the business's own server Quarter sends its alerts. */
function AlertForm({ partner, scope }: { partner: P; scope: Scope }) {
  const s = useServerSetting(partner, scope);
  const [webhook, setWebhook] = useState(partner.webhook_url ?? "");
  const [secret, setSecret] = useState<string | null>(null);
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void s.run({ webhook_url: webhook.trim() || null }).then((r) => { if (r) setSecret(r.secret); }); }} className="space-y-4">
      <label className={label}>Your server's address
        <input type="url" placeholder="https://api.yourbusiness.com/quarter" value={webhook} onChange={(e) => setWebhook(e.target.value)} className={`${field} mt-1.5`} />
        <span className="mt-1.5 block text-sm font-normal text-muted-foreground">This is an address on your side, not Quarter's. Leave it empty if your server doesn't need alerts.</span>
      </label>
      {secret ? (
        <div role="status" className="rounded-xl bg-muted p-4">
          <p className="text-sm text-foreground">Your signing secret. Copy it now; it is not shown again.</p>
          <p className="mt-2 break-all font-mono text-xs text-foreground">{secret}</p>
        </div>
      ) : null}
      {s.error ? <p role="alert" className="text-sm text-destructive">{s.error}</p> : null}
      <button type="submit" className={quietBtn} disabled={s.busy}>{s.busy ? "Saving…" : "Save address"}</button>
    </form>
  );
}

/** The websites that may show a customer's account inside their own page. */
function FrameSites({ partner, scope }: { partner: P; scope: Scope }) {
  const s = useServerSetting(partner, scope);
  const [sites, setSites] = useState(partner.embed_origins.join("\n"));
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void s.run({ embed_origins: sites.split(/\s+/).map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean) }); }} className="mt-5 space-y-4">
      <label className={label}>Showing it inside a page of your website?
        <textarea rows={2} placeholder="https://app.yourbusiness.com" value={sites} onChange={(e) => setSites(e.target.value)} className={`${field} mt-1.5 h-auto py-2.5 font-mono text-xs`} />
        <span className="mt-1.5 block text-sm font-normal text-muted-foreground">List that website here, one per line, so browsers allow it. Not needed for a link or a phone app.</span>
      </label>
      {s.error ? <p role="alert" className="text-sm text-destructive">{s.error}</p> : null}
      <button type="submit" className={quietBtn} disabled={s.busy}>{s.busy ? "Saving…" : "Save websites"}</button>
    </form>
  );
}

const websiteButton = (bank: string, name: string, color: string, onColor: string) => `<a href="${bank}" target="_blank" rel="noopener"
   style="display:inline-block;padding:14px 22px;border-radius:12px;background:${color};color:${onColor};font:600 15px system-ui,sans-serif;text-decoration:none">
  Open your ${name} account
</a>`;
const reactNative = (bank: string) => `// npm install react-native-webview
import { WebView } from "react-native-webview";

export function BankScreen() {
  return <WebView source={{ uri: "${bank}" }} sharedCookiesEnabled domStorageEnabled style={{ flex: 1 }} />;
}`;
const flutter = (bank: string) => `// flutter pub add webview_flutter
import 'package:webview_flutter/webview_flutter.dart';

final bank = WebViewController()
  ..setJavaScriptMode(JavaScriptMode.unrestricted)
  ..loadRequest(Uri.parse('${bank}'));

// In your screen:  WebViewWidget(controller: bank)`;
const serverCode = (api: string, support: boolean) => `// On YOUR server. Never put your key in a web page or a phone app.
const res = await fetch("${api}/sessions", {
  method: "POST",
  headers: { "Authorization": "Bearer " + process.env.QUARTER_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({
    customer_id: "THE-CUSTOMER'S-QUARTER-ID",
    capabilities: ["account", "payments", "cards", "identity"${support ? ', "support"' : ""}],
    return_url: "https://yourbusiness.com/done"
  })
});
const { session } = await res.json();
// Give session.url to that customer's screen. It works for up to two hours.`;
const curlCode = (api: string) => `curl -X POST "${api}/sessions" \\
  -H "Authorization: Bearer $QUARTER_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"customer_id":"THE-CUSTOMER-QUARTER-ID","capabilities":["account","payments","cards","identity"]}'`;
const frameCode = (name: string) => `<!-- In a web view in your app, or on a website you allowed in your dashboard -->
<iframe src="SESSION_URL_FROM_YOUR_SERVER" title="${name} account"
        style="width:100%;height:760px;border:0;border-radius:16px" allow="clipboard-write"></iframe>`;
