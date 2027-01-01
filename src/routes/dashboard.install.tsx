import { PagedList } from "@/components/Pager";
import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { quarterAlertHistory, quarterCreateKey, quarterDeveloperAccess, quarterInstall, quarterKeys, quarterRevokeKey, quarterRotateAlertSecret, quarterSaveSettings, quarterTestAlert, quarterUpdateKey } from "@/lib/quarter-console.functions";
import { DEFAULT_RATE_PER_MINUTE, MAX_RATE_PER_MINUTE, defaultScope, splitIps, type KeyScope } from "@/lib/quarter-keys";
import { toast } from "@/lib/notify";
import { PROGRAM_WORDS, connectionOf, ownProduct, programGuide, serviceAddress, serviceCapabilities, standaloneOf } from "@/lib/quarter-plan";
import { StoreGuide } from "@/components/quarter/StoreGuide";
import { BankAddress } from "@/components/quarter/BankAddress";
import { Code, CopyButton, More } from "@/components/quarter/console-ui";
import { PageHead, SetupTabs } from "@/components/quarter/Shell";
import { quarterPrompt, toolList } from "@/components/quarter/prompt";
import { field, heading, label, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/install")({ component: ConnectPage, head: () => ({ meta: [
  { title: "Connect your product · Quarter" }, { name: "description", content: "Connect Quarter's services to your product, one step at a time." },
  { property: "og:title", content: "Connect your product · Quarter" }, { property: "og:description", content: "Prepare your app store submission with Quarter." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }) });

type Scope = { partner?: string };
type Facts = { own_url: string | null; short_url: string | null; point_to: string | null; api_base: string; product_url: string | null; connection: { built: boolean; connected: boolean; showPrompt: boolean; live: boolean } };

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
  const loadKeys = useServerFn(quarterKeys);
  const keys = useQuery({ queryKey: ["quarter-keys", c.scope.partner ?? null], queryFn: () => loadKeys({ data: c.scope }), enabled: Boolean(partner?.developer_access) });
  const open = (id: string) => { setPart(id); window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" })); };
  if (!partner) return null;
  if (facts.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  if (facts.isError || !facts.data) return <p role="alert" className="text-sm text-destructive">This page could not be loaded. Refresh to try again.</p>;

  const f: Facts = facts.data;
  const rawBank = f.own_url ?? f.short_url;
  const own = ownProduct(partner);
  const bank = rawBank ? serviceAddress(rawBank, partner.parts, own) : null;
  const program = standaloneOf(partner.parts, own);
  const standalone = program !== null;
  const live = partner.status === "active";
  // Only a business adding Quarter to its own product leads with the prompt and its developer parts.
  const embed = partner.path === "embed";
  const prompt = bank ? quarterPrompt({ name: partner.name, bank, color: partner.brand_color, parts: partner.parts, live, float: partner.card_float, api: f.api_base }) : null;
  const productUrl = f.product_url ?? bank;
  const asked = (c.data?.golive?.status ?? "none") !== "none";

  // Keys, alerts, websites and the reference: on top for a business with its own product, under More for the rest.
  const developerRows = <>
    <More id="websites" title="Websites" hint="Where your customers' pages may show inside your own site." open={part === "websites"}>
      <FrameSites key={partner.id} partner={partner} scope={c.scope} />
    </More>
    <More id="developers" title="Keys" hint="For your developer." open={embed || part === "developers"}>
      <Keys scope={c.scope} live={live} path={partner.path} access={partner.developer_access} />
    </More>
    <More id="alerts" title="Alerts to your server" hint="For your developer." open={part === "alerts"}>
      <AlertForm key={partner.id} partner={partner} scope={c.scope} />
    </More>
    <More id="reference" title="API reference" hint="Every call and alert, in one place." open={part === "reference"}>
      <Reference api={f.api_base} live={live} />
    </More>
  </>;

  return (
    <div>
      <PageHead title="Set up" />
      <SetupTabs scope={c.scope} on="connect" />
      <div className="space-y-5">
      {f.connection.showPrompt ? (embed && prompt ? <PromptCard prompt={prompt} /> : null) : embed && !f.connection.built ? <section className={`${panel} qd-hero`} aria-label="Your connected product" data-testid="embed-connected">
        <p className="text-sm text-muted-foreground">{live ? "Live with Quarter" : "Test mode"}</p>
        <h2 className="mt-2 font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">{live ? "Your product is connected." : "Your product reached Quarter."}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{live ? "Real customers and money are open. Manage your keys, alerts and services here." : "Test customers and your customer pages work now, with practice money. Real customers and money open once Quarter approves you."}</p>
        {!live && asked ? <p className="mt-5 text-sm font-semibold text-foreground">Your application is with Quarter.</p> : null}
        {!live && !asked ? <Link to="/dashboard/go-live" search={c.scope} className={`${primaryBtn} mt-5`}>Apply to go live</Link> : null}
      </section> : <section className={`${panel} qd-hero`} aria-label="Your connected product">
        <p className="text-sm text-muted-foreground">{live ? "Live with Quarter" : "Built with Petal"}</p>
        <h2 className="mt-2 font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">{live ? "Your product is connected." : "Your product is ready to try."}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{live ? "Manage your services and domain here." : "Try your product, then finish going live from Home."}</p>
        {productUrl ? <a href={productUrl} target="_blank" rel="noreferrer" className={`${primaryBtn} mt-5`}>Open your product</a> : null}
      </section>}
      {program ? <section className={panel} aria-label="Your service connection">
        <h2 className={heading}>{PROGRAM_WORDS[program].name}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{programGuide(partner.parts, partner.card_float, own)}</p>
        <p className="mt-3 text-sm text-muted-foreground">{live ? "Your services connect to the app you already have." : "Prepare your connection in test mode, then apply from Home. Sign your agreement after approval. Only a built product or an own domain name needs a launch invoice."}</p>
      </section> : null}
      {embed ? <Checklist onOpen={open} scope={c.scope} live={live} asked={asked} rows={(() => {
        const made: KeyRow[] = keys.data?.keys ?? [];
        const state = connectionOf({ keys: made });
        return [
          { id: "developers", name: "Make a test key", note: state === "none" ? "For your developer" : "Done", done: state !== "none" },
          { id: null, name: "Make your first call", note: state === "connected" ? "Your product reached Quarter" : live ? "Ticks itself when your product calls Quarter" : "Create a test customer from your server. It ticks itself.", done: state === "connected" },
          { id: "alerts", name: "Alerts to your server", note: partner.webhook_url ? "Set" : "Optional", done: Boolean(partner.webhook_url) },
        ];
      })()} /> : <BankAddress key={partner.id} partner={partner} scope={c.scope} facts={f} launch={c.data?.launch ?? null} free={c.data?.role === "admin"} />}

      {embed ? <section aria-labelledby="dev-h" className={panel} data-testid="developer-settings">
        <h2 id="dev-h" className={heading}>For your developer</h2>
        <p className="mt-2 text-sm text-muted-foreground">Keys, alerts, websites and the list of calls your server can make.</p>
        <div className="mt-4 divide-y divide-border border-y border-border">{developerRows}</div>
      </section> : null}

      <section aria-labelledby="more-h" className={panel}>
        <h2 id="more-h" className={heading}>More, if you need it</h2>
        <div className="mt-4 divide-y divide-border border-y border-border">
          {(!f.connection.showPrompt || !embed) && prompt ? <More title="Instructions for your app builder" hint={embed ? "Optional — your product is already connected." : "Optional — add Quarter to an app you already have."}>
            <p className="text-sm text-muted-foreground">Copy these instructions into the AI tool building your app, or share them with your developer.</p>
            <CopyButton text={prompt} label="Copy setup instructions" done="Instructions copied" className={`${quietBtn} mt-4`} />
            <details className="qd-more group mt-4">
              <summary><span className="text-sm font-semibold text-foreground">Read the instructions</span></summary>
              <pre tabIndex={0} aria-label="Quarter setup instructions" className="max-h-80 overflow-y-auto whitespace-pre-wrap pb-2 font-mono text-xs leading-relaxed text-muted-foreground">{prompt}</pre>
            </details>
          </More> : null}
          {/* A business with its own product already has its own app; these belong to Quarter's ready-made one. */}
          {embed && part !== "phone-app" ? null : <More id="phone-app" title="Put it in the app stores" hint="Your web product works without it." open={part === "phone-app"}>
            <StoreGuide name={partner.name} scope={c.scope} />
          </More>}
          {embed ? <More id="web-address" title="A web address for your customer pages" hint="Only if customers open them outside your product." open={part === "address" || part === "web-address"}>
            <div className="qd-nested"><BankAddress key={partner.id} partner={partner} scope={c.scope} facts={f} launch={c.data?.launch ?? null} free={c.data?.role === "admin"} /></div>
          </More> : null}
          {bank ? (
            <>
              <More title="A button for your website">
                <Code label="Paste anywhere on your site" code={websiteButton(bank, partner.name, partner.brand_color ?? "#111111", partner.on_color ?? "#ffffff")} />
              </More>
              <More title="A screen in your phone app">
                <Code label="React Native" code={reactNative(bank)} />
                <Code label="Flutter" code={flutter(bank)} />
              </More>
            </>
          ) : null}
          {partner.developer_access ? <More title="Skip sign-in for customers you know" hint="For your developer.">
            <p className="text-sm text-muted-foreground">Uses a key (in Keys, below) and the ID Quarter gave that customer.{live ? "" : " In test mode the link opens your customer pages with practice money."}</p>
            <Code label="On your server" code={serverCode(f.api_base, serviceCapabilities(partner.parts, Boolean(partner.support_agent_id)))} />
            <Code label="Or from a terminal" code={curlCode(f.api_base, serviceCapabilities(partner.parts, Boolean(partner.support_agent_id)))} />
            <Code label="Then show the address you got back" code={frameCode(partner.name)} />
          </More> : null}
          {embed ? null : developerRows}
        </div>
      </section>
      </div>
    </div>
  );
}

/** Where the connection stands, one row each, ticked only by what really happened; then the way to go live. */
function Checklist({ rows, onOpen, scope, live, asked }: { rows: { id: string | null; name: string; note: string; done: boolean }[]; onOpen: (id: string) => void; scope: Scope; live: boolean; asked: boolean }) {
  return (
    <section aria-labelledby="link-h" className={panel} data-testid="connect-checklist">
      <h2 id="link-h" className={heading}>Your connection</h2>
      <ol className="mt-3 divide-y divide-border">
        {rows.map((r, i) => {
          const inner = <>
            <span className="qd-step" data-done={r.done} aria-hidden="true">{r.done ? <Check size={16} strokeWidth={2.6} /> : i + 1}</span>
            <span className="min-w-0"><span className="block font-semibold text-foreground">{r.name}</span><span className="block text-sm text-muted-foreground">{r.note}</span></span>
          </>;
          const id = r.id;
          return <li key={r.name} data-done={r.done}>{id ? <button type="button" className="qd-step-row" onClick={() => onOpen(id)}>{inner}</button> : <div className="qd-step-row">{inner}</div>}</li>;
        })}
      </ol>
      {live ? null : <p className="mt-4 text-sm text-muted-foreground">In test mode a key creates test customers, cards, crypto payment requests and payments, and opens your customer pages with practice money. Nothing reaches a bank, and no real money moves.</p>}
      {/* The owner can send company details while the developer is still connecting. */}
      {!live && !asked ? <Link to="/dashboard/go-live" search={scope} className={`${primaryBtn} mt-4`} data-testid="connect-golive">Apply to go live</Link> : null}
    </section>
  );
}

function PromptCard({ prompt }: { prompt: string }) {
  return (
    <section aria-labelledby="prompt-h" className={`${panel} qd-hero`}>
      <h2 id="prompt-h" className="font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">Paste one prompt. Your services fit your product.</h2>
      <p className="mt-2 text-sm text-muted-foreground">Works in {toolList()}.</p>
      <CopyButton text={prompt} label="Copy the prompt" done="Prompt copied" className={`${primaryBtn} mt-5`} />
      <details className="qd-more qd-more-dark group mt-5">
        <summary><span className="text-sm font-semibold text-foreground">Read the prompt</span></summary>
        <pre tabIndex={0} aria-label="Your Quarter prompt" className="max-h-80 overflow-y-auto whitespace-pre-wrap pb-2 font-mono text-xs leading-relaxed text-muted-foreground">{prompt}</pre>
      </details>
    </section>
  );
}

type KeyRow = { id: string; prefix: string; mode: "test" | "live"; created_at: string; last_used_at: string | null; revoked: boolean; scope: KeyScope; allowed_ips: string[]; rate_per_minute: number | null; daily_limit_ngn: string | null };
type Limits = { scope: KeyScope; ips: string; rate: string; daily: string };

/** What the form holds, as the server takes it; null with the reason when a number is not one. */
function limitsOf(l: Limits): { limits: { scope: KeyScope; allowed_ips: string[]; rate_per_minute: number | null; daily_limit_ngn: string | null } } | { problem: string } {
  const rate = l.rate.trim(), daily = l.daily.trim().replace(/,/g, "");
  if (rate && !(/^\d{1,4}$/.test(rate) && Number(rate) >= 1 && Number(rate) <= MAX_RATE_PER_MINUTE)) return { problem: `Requests a minute is a whole number up to ${MAX_RATE_PER_MINUTE}.` };
  if (daily && !(/^\d{1,13}(\.\d{1,2})?$/.test(daily) && Number(daily) > 0)) return { problem: "The daily limit is an amount in naira, like 50000." };
  return { limits: { scope: l.scope, allowed_ips: splitIps(l.ips), rate_per_minute: rate ? Number(rate) : null, daily_limit_ngn: l.scope === "full" && daily ? daily : null } };
}

/** What a key may do, from where, and how much: the same four choices when making a key and when changing one. */
function KeyLimitsForm({ value, onChange, name }: { value: Limits; onChange: (v: Limits) => void; name: string }) {
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className={label}>What this key may do</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {([["read", "Read only", "Looks things up. Cannot change anything, move money or show card details."], ["full", "Full access", "Can also create customers, move money and show card details."]] as const).map(([id, title, note]) => (
            <label key={id} className={`cursor-pointer rounded-xl border p-3 text-sm transition-colors ${value.scope === id ? "border-foreground bg-muted" : "border-border"}`}>
              <input type="radio" name={`${name}-scope`} className="sr-only" checked={value.scope === id} onChange={() => onChange({ ...value, scope: id })} />
              <span className="block font-semibold text-foreground">{title}</span>
              <span className="mt-0.5 block text-muted-foreground">{note}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className={label}>Only from these internet addresses
        <textarea rows={2} placeholder="203.0.113.7" value={value.ips} onChange={(e) => onChange({ ...value, ips: e.target.value })} className={`${field} mt-1.5 h-auto py-2.5 font-mono text-xs`} />
        <span className="mt-1.5 block text-sm font-normal text-muted-foreground">Your server's fixed address, one per line. Leave empty to allow any address.</span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Requests a minute
          <input inputMode="numeric" placeholder="No limit" value={value.rate} onChange={(e) => onChange({ ...value, rate: e.target.value })} className={`${field} mt-1.5`} />
        </label>
        {value.scope === "full" ? <label className={label}>Daily sending limit (₦)
          <input inputMode="decimal" placeholder="No limit" value={value.daily} onChange={(e) => onChange({ ...value, daily: e.target.value })} className={`${field} mt-1.5`} />
        </label> : null}
      </div>
      {value.scope === "full" && value.daily.trim() ? <p className="text-sm text-muted-foreground">The daily limit counts bank transfers, in-app transfers and bills. A key with a limit cannot send crypto, dollars, card loads, payouts or refunds.</p> : null}
    </div>
  );
}

const keyWords = (k: KeyRow) => [k.mode === "live" ? "Live" : "Test", k.scope === "full" ? "Full access" : "Read only", k.allowed_ips.length ? `${k.allowed_ips.length} ${k.allowed_ips.length === 1 ? "address" : "addresses"}` : null, k.rate_per_minute ? `${k.rate_per_minute} a minute` : null, k.daily_limit_ngn ? `₦${Number(k.daily_limit_ngn).toLocaleString("en-NG")} a day` : null, k.revoked ? "Switched off" : null].filter(Boolean).join(" · ");

function Keys({ scope, live, path, access }: { scope: Scope; live: boolean; path: string; access: boolean }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterKeys);
  const create = useServerFn(quarterCreateKey);
  const revoke = useServerFn(quarterRevokeKey);
  const update = useServerFn(quarterUpdateKey);
  const setAccess = useServerFn(quarterDeveloperAccess);
  const blank = (): Limits => ({ scope: defaultScope(path), ips: "", rate: String(DEFAULT_RATE_PER_MINUTE), daily: "" });
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState<string | null>(null);
  const [making, setMaking] = useState<"test" | "live" | null>(null);
  const [draft, setDraft] = useState<Limits>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<Limits>(blank);
  const [confirmAccessOff, setConfirmAccessOff] = useState(false);
  const key = ["quarter-keys", scope.partner ?? null];
  const keys = useQuery({ queryKey: key, queryFn: () => load({ data: scope }), enabled: access });
  const rows: KeyRow[] = keys.data?.keys ?? [];

  async function turn(on: boolean) {
    setBusy(true); setError(null);
    try {
      const r = await setAccess({ data: { ...scope, on } });
      if (r.ok) { setFresh(null); setMaking(null); setEditing(null); await Promise.all([queryClient.invalidateQueries({ queryKey: ["quarter-console"] }), queryClient.invalidateQueries({ queryKey: key })]); } else setError(r.message);
    } catch { setError("That could not be saved. Try again."); }
    setConfirmAccessOff(false); setBusy(false);
  }
  async function make(e: FormEvent) {
    e.preventDefault();
    if (!making) return;
    const made = limitsOf(draft);
    if ("problem" in made) { setError(made.problem); return; }
    setBusy(true); setError(null); setFresh(null);
    try {
      const r = await create({ data: { ...scope, mode: making, limits: made.limits } });
      if (r.ok) { setFresh(r.api_key); setMaking(null); setDraft(blank()); await queryClient.invalidateQueries({ queryKey: key }); } else setError(r.message);
    } catch { setError("The key could not be created. Try again."); }
    setBusy(false);
  }
  async function saveEdit(e: FormEvent, id: string) {
    e.preventDefault();
    const made = limitsOf(edit);
    if ("problem" in made) { setError(made.problem); return; }
    setBusy(true); setError(null);
    try {
      const r = await update({ data: { ...scope, id, limits: made.limits } });
      if (r.ok) { toast.success("Key updated"); setEditing(null); await queryClient.invalidateQueries({ queryKey: key }); } else setError(r.message);
    } catch { setError("That could not be saved. Try again."); }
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

  if (!access) {
    return (
      <div data-testid="developer-access-off">
        <p className="text-sm text-muted-foreground">Developer access is off. Your product runs on Quarter, so it works without a key. Turn this on only if a developer is connecting another system to your account.</p>
        {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
        <button type="button" className={`${quietBtn} mt-4`} disabled={busy} onClick={() => { void turn(true); }}>{busy ? "Turning on…" : "Turn on developer access"}</button>
      </div>
    );
  }

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Keep them on your server, never in an app or web page.{live ? "" : " Live keys open once Quarter approves you."}</p>
        </div>
        {making ? null : <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
          {live ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { setError(null); setFresh(null); setDraft({ ...blank(), scope: "read" }); setMaking("live"); }}>New live key</button> : null}
          <button type="button" className={quietBtn} disabled={busy} onClick={() => { setError(null); setFresh(null); setDraft(blank()); setMaking("test"); }}>New test key</button>
        </div>}
      </div>
      {making ? (
        <form onSubmit={(e) => { void make(e); }} className="mt-4 space-y-4 rounded-xl border border-border p-4" aria-label={`New ${making} key`}>
          <p className="font-semibold text-foreground">New {making} key</p>
          {making === "live" ? <p className="text-sm text-muted-foreground">A live key starts as read only. Choose full access only for the server that moves money.</p> : <p className="text-sm text-muted-foreground">A test key makes test customers, cards and payments and opens your customer pages. It cannot reach real money.</p>}
          <KeyLimitsForm value={draft} onChange={setDraft} name="new" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Creating…" : "Create key"}</button>
            <button type="button" className={quietBtn} onClick={() => { setMaking(null); setError(null); }}>Cancel</button>
          </div>
        </form>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      {fresh ? (
        <div role="status" className="mt-4 rounded-xl bg-muted p-4">
          <p className="text-sm text-foreground">Your new key. Copy it now; it is not shown again.</p>
          <p className="mt-2 break-all font-mono text-xs text-foreground" data-testid="new-key">{fresh}</p>
          <CopyButton text={fresh} label="Copy key" done="Key copied" className={`${quietBtn} mt-3`} />
        </div>
      ) : null}
      {keys.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading keys…</p> : rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No keys yet.</p> : (
        <PagedList className="mt-4 divide-y divide-border">
          {rows.map((k) => (
            <li key={k.id} className="py-3 text-sm">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-foreground">{k.prefix}…</p>
                  <p className="text-xs text-muted-foreground">{keyWords(k)}</p>
                  <p className="truncate text-xs text-muted-foreground">{k.last_used_at ? `Last used ${when(k.last_used_at)}` : `Made ${when(k.created_at)}, never used`}</p>
                </div>
                {k.revoked ? null : confirmOff === k.id ? (
                  <div className="flex shrink-0 gap-2">
                    <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void off(k.id); }}>Switch off</button>
                    <button type="button" className={quietBtn} onClick={() => setConfirmOff(null)}>Keep</button>
                  </div>
                ) : (
                  <div className="flex shrink-0 gap-4">
                    {editing === k.id ? null : <button type="button" className="text-sm font-semibold text-foreground underline underline-offset-4" onClick={() => { setError(null); setEdit({ scope: k.scope, ips: k.allowed_ips.join("\n"), rate: k.rate_per_minute ? String(k.rate_per_minute) : "", daily: k.daily_limit_ngn ?? "" }); setEditing(k.id); }}>Change</button>}
                    <button type="button" className="text-sm font-semibold text-foreground underline underline-offset-4" onClick={() => setConfirmOff(k.id)}>Switch off</button>
                  </div>
                )}
              </div>
              {editing === k.id && !k.revoked ? (
                <form onSubmit={(e) => { void saveEdit(e, k.id); }} className="mt-3 space-y-4 rounded-xl border border-border p-4" aria-label={`Change key ${k.prefix}`}>
                  <KeyLimitsForm value={edit} onChange={setEdit} name={k.id} />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
                    <button type="button" className={quietBtn} onClick={() => { setEditing(null); setError(null); }}>Cancel</button>
                  </div>
                </form>
              ) : null}
            </li>
          ))}
        </PagedList>
      )}
      <div className="mt-5 border-t border-border pt-4">
        {confirmAccessOff ? (
          <div>
            <p className="text-sm text-foreground">This switches off every key at once. Anything using them stops working.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void turn(false); }}>Turn off</button>
              <button type="button" className={quietBtn} onClick={() => setConfirmAccessOff(false)}>Keep it on</button>
            </div>
          </div>
        ) : <button type="button" className="text-sm font-semibold text-muted-foreground underline underline-offset-4" onClick={() => setConfirmAccessOff(true)}>Turn off developer access</button>}
      </div>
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

/** Where on the business's own server Quarter sends its alerts, with a test alert and a way to replace the signing secret. */
function AlertForm({ partner, scope }: { partner: P; scope: Scope }) {
  const s = useServerSetting(partner, scope);
  const rotate = useServerFn(quarterRotateAlertSecret);
  const ping = useServerFn(quarterTestAlert);
  const [webhook, setWebhook] = useState(partner.webhook_url ?? "");
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState<"test" | "rotate" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const loadHistory = useServerFn(quarterAlertHistory);
  const history = useQuery({ queryKey: ["quarter-alerts", scope.partner ?? null], queryFn: () => loadHistory({ data: scope }), enabled: Boolean(partner.webhook_url) });
  const sent = history.data?.ok ? history.data.alerts : [];
  async function test() {
    setBusy("test"); setNote(null);
    try {
      const r = await ping({ data: scope });
      setNote(!r.ok ? { ok: false, text: r.message } : r.delivered ? { ok: true, text: `Your server accepted the test alert (${r.status}).` }
        : { ok: false, text: r.status ? `Your server answered ${r.status}. It should answer 200 once it has checked the signature.` : "Your server did not answer within five seconds. Check the address and that it is reachable from the internet." });
    } catch { setNote({ ok: false, text: "The test alert could not be sent. Try again." }); }
    setBusy(null);
  }
  async function replace() {
    setBusy("rotate"); setNote(null);
    try {
      const r = await rotate({ data: scope });
      if (r.ok) setSecret(r.webhook_secret); else setNote({ ok: false, text: r.message });
    } catch { setNote({ ok: false, text: "The secret could not be replaced. Try again." }); }
    setConfirming(false); setBusy(null);
  }
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void s.run({ webhook_url: webhook.trim() || null }).then((r) => { if (r?.secret) setSecret(r.secret); }); }} className="space-y-4">
      <label className={label}>Your server's address
        <input type="url" placeholder="https://api.yourbusiness.com/quarter" value={webhook} onChange={(e) => setWebhook(e.target.value)} className={`${field} mt-1.5`} />
        <span className="mt-1.5 block text-sm font-normal text-muted-foreground">This is an address on your side, not Quarter's. Leave it empty if your server doesn't need alerts.</span>
      </label>
      {secret ? (
        <div role="status" className="rounded-xl bg-muted p-4" data-testid="alert-secret">
          <p className="text-sm text-foreground">Your signing secret. Copy it now; it is not shown again.</p>
          <p className="mt-2 break-all font-mono text-xs text-foreground">{secret}</p>
          <CopyButton text={secret} label="Copy secret" done="Secret copied" className={`${quietBtn} mt-3`} />
        </div>
      ) : null}
      {s.error ? <p role="alert" className="text-sm text-destructive">{s.error}</p> : null}
      {note ? <p role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-foreground" : "text-destructive"}`}>{note.text}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={quietBtn} disabled={s.busy}>{s.busy ? "Saving…" : "Save address"}</button>
        {partner.webhook_url ? <button type="button" className={quietBtn} disabled={busy !== null} onClick={() => { void test(); }}>{busy === "test" ? "Sending…" : "Send a test alert"}</button> : null}
        {partner.webhook_url && !confirming ? <button type="button" className={quietBtn} disabled={busy !== null} onClick={() => setConfirming(true)}>Replace signing secret</button> : null}
      </div>
      {partner.webhook_url ? (
        <div data-testid="alert-history">
          <p className="font-semibold text-foreground">Recent alerts about payments</p>
          {history.isPending ? <p role="status" className="mt-2 text-sm text-muted-foreground">Loading…</p>
            : history.isError || (history.data && !history.data.ok) ? <p role="alert" className="mt-2 text-sm text-destructive">Your alerts could not be loaded. Refresh to try again.</p>
            : sent.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">None yet. They appear here once a real payment settles. Test alerts are not kept.</p> : (
              <PagedList className="mt-2 divide-y divide-border">
                {sent.map((a) => (
                  <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm">
                    <span className="min-w-0"><span className="block truncate font-mono text-xs text-foreground">{a.event}</span><span className="block truncate text-xs text-muted-foreground">{a.delivered_at ? `Your server accepted it ${when(a.delivered_at)}` : a.attempts > 0 ? `Not accepted yet after ${a.attempts} ${a.attempts === 1 ? "try" : "tries"}. Quarter keeps trying.` : "Waiting to be sent"}</span></span>
                    <span className="shrink-0 text-xs font-semibold text-foreground">{a.delivered_at ? "Delivered" : "Waiting"}</span>
                  </li>
                ))}
              </PagedList>
            )}
        </div>
      ) : null}
      {confirming ? (
        <div className="rounded-xl border border-border p-4">
          <p className="text-sm text-foreground">The current secret stops working at once. Your server must use the new one to check alerts.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={busy !== null} onClick={() => { void replace(); }}>{busy === "rotate" ? "Replacing…" : "Replace secret"}</button>
            <button type="button" className={quietBtn} onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        </div>
      ) : null}
    </form>
  );
}

/** Every call a business's server can make and how alerts are signed: for a developer reading, not pasting a prompt. */
function Reference({ api, live }: { api: string; live: boolean }) {
  const now = live ? "" : " Works in test mode.";
  const later = live ? "" : " Opens once Quarter approves you.";
  const test = live ? "" : " In test mode it answers with test data: no card number, address or bank account.";
  const groups: [string, string, string[]][] = [
    ["Customers", `Create each of your users once and keep the id.${now}`, ["POST /customers", "GET /customers?q=", "GET /customers/{id}"]],
    ["Customer pages", `A short-lived link to show one customer their pages.${now}`, ["POST /sessions"]],
    ["Payment links", `Links you share to get paid.${live ? "" : " Can be made in test mode; they take money once you are live."}`, ["POST /links", "GET /links", "GET /links/{id}", "PATCH /links/{id}"]],
    ["Prices and levels", `What you charge and what each customer level allows.${now}`, ["GET /fees", "GET /levels"]],
    ["Cards", `Naira cards for a customer.${test}`, ["POST /customers/{id}/cardholder", "POST /customers/{id}/cards", "GET /customers/{id}/cards", "GET /cards/{id}", "PATCH /cards/{id}"]],
    ["Crypto", `A customer's wallet and payment requests.${test}`, ["POST /customers/{id}/crypto/activate", "POST /crypto/checkouts", "GET /crypto/checkouts/{id}"]],
    ["Payments from your checkout", `Take a payment and read how it stands.${test}`, ["POST /connect/payments", "GET /connect/payments/{id}"]],
    ...(live ? [] : [["Marking a test as paid", "Test mode only. Send payment_id or checkout_id. A test payment also sends your server one signed alert marked test.", ["POST /test/pay"]] as [string, string, string[]]]),
    ["Sellers, payouts and refunds", `Pay sellers out and send a payment back.${later}`, ["POST /connect/accounts", "GET /connect/balance", "POST /connect/payouts", "POST /connect/payments/{id}/refunds"]],
  ];
  return (
    <div className="space-y-5 text-sm" data-testid="api-reference">
      <div>
        <p className="font-semibold text-foreground">Every request</p>
        <p className="mt-1 text-muted-foreground">Send JSON from your server with your key. A request Quarter cannot accept is answered with an <code>error</code> code and a <code>message</code>; <code>invalid_request</code> lists the fields to correct.</p>
        <Code label="Base address and key" code={`${api}\nAuthorization: Bearer $QUARTER_KEY\nContent-Type: application/json`} />
      </div>
      {groups.map(([name, what, calls]) => (
        <div key={name}>
          <p className="font-semibold text-foreground">{name}</p>
          <p className="mt-1 text-muted-foreground">{what}</p>
          <ul className="mt-2 space-y-1 font-mono text-xs text-foreground">{calls.map((x) => <li key={x} className="break-all">{x}</li>)}</ul>
        </div>
      ))}
      <div>
        <p className="font-semibold text-foreground">Alerts to your server</p>
        <p className="mt-1 text-muted-foreground">Quarter sends a JSON body with an <code>event</code> name to the address you saved. Check the signature before you trust it, then answer 200. Send a test alert from Alerts above to try yours.</p>
        <Code label="Checking the signature" code={`// Header: X-Rails-Signature: t=TIMESTAMP,s=SIGNATURE\n// SIGNATURE = HMAC-SHA256(your signing secret, TIMESTAMP + "." + raw request body), as hex\nconst [t, s] = header.split(",").map((part) => part.split("=")[1]);\nconst expected = crypto.createHmac("sha256", process.env.QUARTER_SIGNING_SECRET).update(t + "." + rawBody).digest("hex");\nconst genuine = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(s));`} />
      </div>
    </div>
  );
}

/** The websites that may show a customer's account inside their own page. */
function FrameSites({ partner, scope }: { partner: P; scope: Scope }) {
  const s = useServerSetting(partner, scope);
  const [sites, setSites] = useState(partner.embed_origins.join("\n"));
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void s.run({ embed_origins: sites.split(/\s+/).map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean) }); }} className="space-y-4">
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
const serverCode = (api: string, capabilities: string[]) => `// On YOUR server. Never put your key in a web page or a phone app.
const res = await fetch("${api}/sessions", {
  method: "POST",
  headers: { "Authorization": "Bearer " + process.env.QUARTER_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({
    customer_id: "THE-CUSTOMER'S-QUARTER-ID",
    capabilities: ${JSON.stringify(capabilities)},
    return_url: "https://yourbusiness.com/done"
  })
});
const { session } = await res.json();
// Give session.url to that customer's screen. It works for up to two hours.`;
const curlCode = (api: string, capabilities: string[]) => `curl -X POST "${api}/sessions" \\
  -H "Authorization: Bearer $QUARTER_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"customer_id":"THE-CUSTOMER-QUARTER-ID","capabilities":${JSON.stringify(capabilities)}}'`;
const frameCode = (name: string) => `<!-- In a web view in your app, or on a website you allowed in your dashboard -->
<iframe src="SESSION_URL_FROM_YOUR_SERVER" title="${name} account"
        style="width:100%;height:760px;border:0;border-radius:16px" allow="clipboard-write"></iframe>`;
