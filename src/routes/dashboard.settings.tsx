import { YourAgreement } from "@/components/quarter/Agreements";
import { AppLook } from "@/components/quarter/AppLook";
import type { AppDesign } from "@/lib/quarter-app-design";
import { useProposal } from "@/components/quarter/desk-guide";
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterSaveBank, quarterRemoveSender, quarterSaveLogo, quarterSaveSender, quarterSaveSettings, quarterSetMarketing, quarterSetOwner } from "@/lib/quarter-console.functions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/lib/notify";
import { More, Toggle } from "@/components/quarter/console-ui";
import { PageHead, SetupTabs, isSetupTab, type SetupTab } from "@/components/quarter/Shell";
import { Features } from "@/components/quarter/Features";
import { Team } from "@/components/quarter/Team";
import { shows, type Part } from "@/lib/quarter-plan";
import { field, heading, hint, label, panel, primaryBtn, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Set up | Quarter";
const DESCRIPTION = "Your brand, your services, your prices, your team and your own account on Quarter.";
const HASH_TAB: Record<string, SetupTab> = { "fee-h": "prices", "features-h": "services", "bank-h": "brand", "mail-h": "brand", "own-mail-h": "account", "team-h": "team", "pass-h": "account" };

export const Route = createFileRoute("/dashboard/settings")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { partner?: string; tab?: SetupTab } => {
    const p = s["partner"], tab = s["tab"];
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(isSetupTab(tab) && tab !== "brand" ? { tab } : {}) };
  },
  component: SettingsPage,
});

function SettingsPage() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  // A link to one part of this screen (#fee-h) opens the tab that part lives on.
  const hash = useRouterState({ select: (st) => st.location.hash }).replace(/^#/, "");
  const partner = c.data?.partner;
  if (!partner) return null;
  const tab: SetupTab = search.tab ?? HASH_TAB[hash] ?? "brand";
  const form = tab === "brand" || tab === "prices";
  return (
    <div>
      <PageHead title="Set up" />
      <SetupTabs scope={c.scope} on={tab} />
      {/* The look and the prices are one form with one save, so it stays in place while the other tabs show. */}
      {tab === "services" ? <Features partner={partner} scope={c.scope} /> : null}
      <div hidden={!form}><BankSettings key={partner.id} partner={partner} scope={c.scope} prices={(c.data?.prices ?? []).filter((p) => p.op !== "savings_break" || partner.savings)} show={tab === "prices" ? "prices" : "brand"} /></div>
      {tab === "team" ? <Team key={`t-${partner.id}`} scope={c.scope} /> : null}
      {tab === "account" ? (
        <div className="space-y-5">
          {c.data?.golive && (c.data.golive.agreement || partner.status === "active" || c.data.golive.status === "approved") ? <YourAgreement scope={c.scope} signed={c.data.golive.agreement} /> : null}
          <OwnSender key={`m-${partner.id}`} from={partner.email_from} hasKey={partner.has_email_key} scope={c.scope} />
          <QuarterUpdates key={`u-${partner.id}`} checked={partner.marketing_opt_in} scope={c.scope} />
          <PasswordSettings />
          {c.data?.access.admin ? <OwnerTools key={`o-${partner.id}`} partnerId={partner.id} hasOwner={partner.has_owner} invited={partner.invited_email} /> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A business's own email account (Resend), so its customers' emails come from its own address. Saving sends a
 * test to the owner first; without one, emails keep going out through Quarter under the business's name.
 */
function OwnSender({ from, hasKey, scope }: { from: string | null; hasKey: boolean; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveSender), remove = useServerFn(quarterRemoveSender);
  const [address, setAddress] = useState(from ?? "");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = Boolean(from && hasKey);

  async function run(fn: () => Promise<{ ok: boolean; message?: string; sent_to?: string }>, done: (r: { sent_to?: string }) => string) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      if (r.ok) { setKey(""); toast.success(done(r)); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message ?? "That did not work. Try again.");
    } catch { setError("That did not work. Try again."); }
    setBusy(false);
  }

  return (
    <form aria-labelledby="own-mail-h" className={panel} onSubmit={(e) => { e.preventDefault(); void run(() => save({ data: { ...scope, from: address.trim(), ...(key.trim() ? { key: key.trim() } : {}) } }), (r) => `Connected. A test email went to ${r.sent_to ?? "you"}.`); }}>
      <h2 id="own-mail-h" className={heading}>Send from your own email</h2>
      <p className={hint}>{on ? `Your customers' emails come from ${from}.` : "Optional. Connect Resend and customer emails come from you."}</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className={label}>Send from
          <input type="email" required placeholder="hello@yourbusiness.com" maxLength={200} value={address} onChange={(e) => setAddress(e.target.value)} className={`${field} mt-1.5`} />
        </label>
        <label className={label}>Resend key
          <input type="password" autoComplete="off" required={!hasKey} placeholder={hasKey ? "Saved. Paste a new one to replace it" : "re_…"} maxLength={140} value={key} onChange={(e) => setKey(e.target.value)} className={`${field} mt-1.5`} />
        </label>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" className={quietBtn} disabled={busy}>{busy ? "Checking…" : on ? "Save and test" : "Connect and test"}</button>
        {on ? <button type="button" className={`${quietBtn} border-transparent text-muted-foreground`} disabled={busy} onClick={() => { void run(() => remove({ data: scope }), () => "Removed. Emails go out through Quarter again."); }}>Remove</button> : null}
      </div>
    </form>
  );
}

/** The owner's own choice about Quarter news; this never changes customer emails. */
function QuarterUpdates({ checked, scope }: { checked: boolean; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSetMarketing);
  const [on, setOn] = useState(checked), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function change(enabled: boolean) {
    setOn(enabled); setBusy(true); setError(null);
    try {
      const result = await save({ data: { ...scope, enabled } });
      if (result.ok) { toast.success(enabled ? "Quarter product updates are on" : "Quarter product updates are off"); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else { setOn(!enabled); setError(result.message); }
    } catch { setOn(!enabled); setError("The preference could not be saved. Try again."); }
    setBusy(false);
  }
  return (
    <section aria-labelledby="updates-h" className={panel} aria-busy={busy}>
      <h2 id="updates-h" className={heading}>News from Quarter</h2>
      <div className="mt-2 border-t border-border"><Toggle label="Product updates" hint="Account emails always arrive." checked={on} onChange={(value) => { if (!busy) void change(value); }} /></div>
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}

/** Lets the signed-in person replace their own password, such as a temporary one they were handed. */
function PasswordSettings() {
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 8) { setError("Use at least 8 characters."); return; }
    if (next !== again) { setError("The two passwords do not match."); return; }
    setBusy(true); setError(null);
    try {
      const { error: err } = await supabase.auth.updateUser({ password: next });
      if (err) setError(err.message.toLowerCase().includes("different") ? "Choose a password you have not used here before." : "The password could not be changed. Try a longer, less common one.");
      else { toast.success("Password changed"); setNext(""); setAgain(""); }
    } catch { setError("The password could not be changed. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { void submit(e); }}>
      <section aria-labelledby="pass-h" className={panel}>
        <h2 id="pass-h" className={heading}>Password</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={label}>New password
            <input type="password" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>Type it again
            <input type="password" autoComplete="new-password" minLength={8} required value={again} onChange={(e) => setAgain(e.target.value)} className={`${field} mt-1.5`} />
          </label>
        </div>
        {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
        <button type="submit" className={`${quietBtn} mt-4`} disabled={busy}>{busy ? "Changing…" : "Change password"}</button>
      </section>
    </form>
  );
}

type B = {
  id: string; name: string; status: string; site_slug: string | null; site_host: string | null; exchange_fee_pct: number; exchange_fee_usdt: number; assistant_enabled: boolean; signup_enabled: boolean;
  sender_name: string | null; reply_to_email: string | null; brand_color: string | null; logo_url: string | null; support_agent_id: string | null; embed_origins: string[]; webhook_url: string | null;
  markups: Record<string, { flat?: string; percent?: number }>;
  marketing_opt_in: boolean; customer_alerts_enabled: boolean; auto_convert: boolean; parts?: Part[] | null;
  on_color: string | null; brief: string | null; product_type: string | null; app_design: AppDesign | null; path?: string;
};
type Price = { op: string; label: string; currency: string; quarter: string; max_flat: string; max_percent: number };
type Own = Record<string, { unit: "flat" | "percent"; value: string }>;
const ownFrom = (prices: Price[], saved: B["markups"]): Own => Object.fromEntries(prices.map((p) => {
  const m = saved[p.op];
  return [p.op, m?.percent ? { unit: "percent" as const, value: String(m.percent) } : { unit: "flat" as const, value: m?.flat ?? "" }];
}));
/** What is sent and saved: only the services with a price above zero, held to what Quarter allows. */
const markupsOf = (prices: Price[], own: Own): B["markups"] => Object.fromEntries(prices.flatMap((p) => {
  const o = own[p.op], n = Number(o?.value);
  if (!o || !Number.isFinite(n) || n <= 0) return [];
  return [[p.op, o.unit === "percent" && p.max_percent > 0 ? { percent: Math.min(Math.round(n * 100) / 100, p.max_percent) } : { flat: Math.min(Math.round(n * 100) / 100, Number(p.max_flat)).toFixed(2) }]];
}));
const sameMarkups = (a: B["markups"], b: B["markups"]) => {
  const flat = (m: B["markups"]) => Object.keys(m).sort().map((k) => `${k}:${m[k]?.percent ? `${m[k]?.percent}%` : Number(m[k]?.flat ?? 0)}`).join("|");
  return flat(a) === flat(b);
};

/** Everything a business decides about its bank, in one form with one save. Only the parts that changed are sent. */
function BankSettings({ partner, scope, prices, show }: { partner: B; scope: { partner?: string }; prices: Price[]; show: "brand" | "prices" }) {
  const queryClient = useQueryClient();
  const saveBank = useServerFn(quarterSaveBank);
  const saveLook = useServerFn(quarterSaveSettings);
  const [feeUnit, setFeeUnit] = useState<"percent" | "usdt">(partner.exchange_fee_usdt > 0 ? "usdt" : "percent");
  const [fee, setFee] = useState(String(partner.exchange_fee_usdt > 0 ? partner.exchange_fee_usdt : partner.exchange_fee_pct));
  // The customer helper is switched under "What customers get", with the other parts; it is sent back as it is.
  const assistant = partner.assistant_enabled;
  const [signup, setSignup] = useState(partner.signup_enabled);
  const [alerts, setAlerts] = useState(partner.customer_alerts_enabled);
  const [autoConvert, setAutoConvert] = useState(partner.auto_convert);
  const [sender, setSender] = useState(partner.sender_name ?? "");
  const [reply, setReply] = useState(partner.reply_to_email ?? "");
  const [color, setColor] = useState(partner.brand_color ?? "");
  const [agent, setAgent] = useState(partner.support_agent_id ?? "");
  const [own, setOwn] = useState<Own>(() => ownFrom(prices, partner.markups));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = partner.status === "active";
  // A business adding Quarter to its own product has no Quarter-made app and no Quarter sign-up page: its brand
  // only dresses what Quarter shows or sends in its name.
  const embed = partner.path === "embed";
  // The assistant may fill in a new exchange fee or colour; the owner still presses Save changes.
  const tell = useProposal(["update_fee", "update_brand_color"], (p) => {
    if (p.change === "update_fee" && p.fee_percent !== undefined) { setFeeUnit("percent"); setFee(String(p.fee_percent)); }
    if (p.change === "update_brand_color" && p.value && /^#[0-9a-fA-F]{6}$/.test(p.value.trim())) setColor(p.value.trim());
  });

  const markups = markupsOf(prices, own);
  // The bank's name and address are set on Connect; they are sent back as they are.
  const bank = { site_slug: partner.site_slug, site_host: partner.site_host, exchange_fee_pct: feeUnit === "percent" ? Number(fee) || 0 : 0, exchange_fee_usdt: feeUnit === "usdt" ? (Number(fee) || 0).toFixed(2) : "0", assistant_enabled: assistant, signup_enabled: signup, customer_alerts_enabled: alerts, auto_convert: autoConvert, sender_name: sender.trim() || null, reply_to_email: reply.trim().toLowerCase() || null, markups };
  const look = { brand_color: color.trim() || null, support_agent_id: agent.trim() || null };
  const bankChanged = bank.exchange_fee_pct !== partner.exchange_fee_pct || Number(bank.exchange_fee_usdt) !== partner.exchange_fee_usdt || assistant !== partner.assistant_enabled
    || signup !== partner.signup_enabled || alerts !== partner.customer_alerts_enabled || autoConvert !== partner.auto_convert || bank.sender_name !== partner.sender_name || bank.reply_to_email !== partner.reply_to_email || !sameMarkups(markups, partner.markups);
  const lookChanged = (look.brand_color ?? "").toLowerCase() !== (partner.brand_color ?? "").toLowerCase() || look.support_agent_id !== partner.support_agent_id;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      let failed: string | null = null;
      if (bankChanged) { const r = await saveBank({ data: { ...scope, bank } }); if (!r.ok) failed = r.message; }
      // Alerts and allowed websites are edited on Connect; they are sent back as they are.
      if (!failed && lookChanged) { const r = await saveLook({ data: { ...scope, settings: { ...look, embed_origins: partner.embed_origins, webhook_url: partner.webhook_url } } }); if (!r.ok) failed = r.message; }
      await queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
      if (failed) { setError(failed); tell("failed", { reason: "refused", nothingMoved: true }); }
      else { tell("completed", { outcome: "successful" }, { fee_percent: bank.exchange_fee_pct, ...(look.brand_color ? { value: look.brand_color } : {}) }); toast.success("Saved"); }
    } catch { setError("The settings could not be saved. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { void submit(e); }} className="space-y-5">
      <section aria-labelledby="bank-h" className={panel} hidden={show !== "brand"}>
        <h2 id="bank-h" className={heading}>Your look</h2>
        {embed ? <p className={hint}>On your customers' emails, payment links, cards and identity checks.</p> : null}
        <LogoSetting name={partner.name} logo={partner.logo_url} scope={scope} />
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
            <label className={label}>Colour
              <input type="color" aria-label="Pick your colour" value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#000000"} onChange={(e) => setColor(e.target.value)} className="mt-1.5 block h-11 w-14 cursor-pointer rounded-lg border border-input bg-card p-1" />
            </label>
            <label className={`${label} min-w-0`}>Colour code
              <input placeholder="#006B68" maxLength={7} value={color} onChange={(e) => setColor(e.target.value)} className={`${field} mt-1.5`} />
            </label>
          </div>
        </div>
        <div className="mt-3 divide-y divide-border border-t border-border">
          {embed ? null : <Toggle label="Let new customers join" {...(live ? {} : { hint: "Starts once you're approved." })} checked={signup} onChange={setSignup} />}
          <Toggle label="Email customers when money moves" hint="Security emails always go out." checked={alerts} onChange={setAlerts} />
          {shows(partner.parts ?? null, "crypto") ? <Toggle label="Turn arriving crypto into naira" hint="Paid to each customer's own bank account. A customer can choose to keep theirs as crypto." checked={autoConvert} onChange={setAutoConvert} /> : null}
        </div>
      </section>

      {show === "brand" && !embed ? <AppLook key={`look-${partner.id}`} partner={partner} scope={scope} panel={panel} heading={heading} hint={hint} field={field} /> : null}

      <section aria-labelledby="mail-h" className={panel} hidden={show !== "brand"}>
        <h2 id="mail-h" className={heading}>Emails to your customers</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className={label}>From name
            <input placeholder={partner.name} maxLength={40} value={sender} onChange={(e) => setSender(e.target.value)} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>Replies go to
            <input type="email" placeholder="help@yourbusiness.com" maxLength={200} value={reply} onChange={(e) => setReply(e.target.value)} className={`${field} mt-1.5`} />
          </label>
        </div>
        <div className="mt-5 border-t border-border">
          <More title="Use your own support chat" hint="For a business that already has its own helper.">
            <label className={label}>Helper ID
              <input value={agent} maxLength={200} onChange={(e) => setAgent(e.target.value)} className={`${field} mt-1.5`} />
            </label>
          </More>
        </div>
      </section>

      <section aria-labelledby="fee-h" className={panel} hidden={show !== "prices"}>
        <h2 id="fee-h" className={heading}>Your prices</h2>
        <p className={hint}>Add your price on top. You keep all of it.</p>
        <ul className="mt-4 divide-y divide-border border-t border-border">
          <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3.5">
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-foreground">Crypto swap</p>
              <p className="text-sm text-muted-foreground">Your fee on each swap</p>
            </div>
            <div className="grid shrink-0 grid-cols-[5.25rem_4.25rem] items-center gap-2">
              <select aria-label="Crypto swap: how you add your fee" value={feeUnit} onChange={(e) => { setFeeUnit(e.target.value === "usdt" ? "usdt" : "percent"); setFee(""); }} className={`${field} px-2`}>
                <option value="percent">%</option>
                <option value="usdt">USDT</option>
              </select>
              <input aria-label={feeUnit === "usdt" ? "Your exchange fee per swap in USDT" : "Your exchange fee in percent"} inputMode="decimal" placeholder="0" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} className={field} />
            </div>
          </li>
          {prices.map((p) => {
            const o = own[p.op] ?? { unit: "flat" as const, value: "" }, sign = p.currency === "ngn" ? "₦" : "$";
            const set = (next: Partial<Own[string]>) => setOwn((all) => ({ ...all, [p.op]: { ...o, ...next } }));
            return (
              <li key={p.op} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3.5" data-testid={`price-${p.op}`}>
                <div className="min-w-0">
                  <p className="text-[15px] font-medium text-foreground">{p.label}</p>
                  <p className="text-sm text-muted-foreground">Quarter: {p.quarter}</p>
                </div>
                <div className="grid shrink-0 grid-cols-[4rem_5.5rem] items-center gap-2">
                  {p.max_percent > 0 ? (
                    <select aria-label={`${p.label}: how you add your price`} value={o.unit} onChange={(e) => set({ unit: e.target.value === "percent" ? "percent" : "flat", value: "" })} className={`${field} px-2`}>
                      <option value="flat">{sign}</option>
                      <option value="percent">%</option>
                    </select>
                  ) : <span aria-hidden="true" className="pr-1 text-right text-sm text-muted-foreground">{sign}</span>}
                  <input aria-label={`${p.label}: your price on top`} inputMode="decimal" placeholder="0" value={o.value} onChange={(e) => set({ value: e.target.value.replace(/[^\d.]/g, "").slice(0, 8) })} className={field} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">Airtime and data are free for customers. You share the network's commission.</p>
      </section>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <button type="submit" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy || (!bankChanged && !lookChanged)}>{busy ? "Saving…" : "Save changes"}</button>
    </form>
  );
}

/** The business's own logo, shown as it is on its bank: no box behind it, at its own shape. Choosing a file saves it. */
function LogoSetting({ name, logo, scope }: { name: string; logo: string | null; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const send = useServerFn(quarterSaveLogo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(file: File | null) {
    if (file && file.size > 1024 * 1024) { setError("That picture is over 1 MB. Use a smaller one."); return; }
    setBusy(true); setError(null);
    try {
      const form = new FormData();
      if (scope.partner) form.set("partner", scope.partner);
      if (file) form.set("file", file); else form.set("remove", "1");
      const r = await send({ data: form });
      if (r.ok) { toast.success(file ? "Logo saved" : "Logo removed"); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("The logo could not be saved. Try again."); }
    setBusy(false);
  }

  return (
    <div className="mt-5 border-b border-border pb-5">
      <p className={label}>Logo</p>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <div className="flex h-12 min-w-0 items-center">
          {logo ? <img src={logo} alt={`${name} logo`} className="h-10 w-auto max-w-full object-contain object-left" /> : <span className="truncate text-sm text-muted-foreground">No logo yet</span>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {logo ? <button type="button" className="text-sm font-semibold text-foreground underline underline-offset-4 disabled:opacity-50" disabled={busy} onClick={() => { void save(null); }}>Remove</button> : null}
          <label className={`${quietBtn} cursor-pointer focus-within:border-foreground ${busy ? "pointer-events-none opacity-50" : ""}`}>
            {busy ? "Saving…" : logo ? "Replace" : "Upload logo"}
            <input type="file" accept="image/png,image/webp,image/jpeg" className="sr-only" disabled={busy} aria-label={logo ? "Replace logo" : "Upload logo"} onChange={(e) => { const file = e.target.files?.[0] ?? null; e.target.value = ""; if (file) void save(file); }} />
          </label>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">PNG with a clear background, up to 1 MB.</p>
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

/** Shown only to the platform owner. */
function OwnerTools({ partnerId, hasOwner, invited }: { partnerId: string; hasOwner: boolean; invited: string | null }) {
  const queryClient = useQueryClient();
  const setOwner = useServerFn(quarterSetOwner);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<{ ok: boolean; message?: string; invited?: boolean }>, done: string) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      if (r.ok) { toast.success(r.invited ? "Saved. The dashboard links itself when they sign in with that email." : done); setEmail(""); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message ?? "That did not work. Try again.");
    } catch { setError("That did not work. Try again."); }
    setBusy(false);
  }

  return (
    <section aria-labelledby="owner-h" className={`${panel} border-dashed`}>
      <h2 id="owner-h" className={heading}>Quarter owner tools</h2>
      <p className="mt-1 text-sm text-muted-foreground">Only you see this section.</p>
      <div className="mt-4 border-t border-border pt-4">
        <p className="text-sm text-foreground">{hasOwner ? "Someone is linked to this dashboard. Enter another email to replace them." : invited ? `Waiting for ${invited} to sign in. The dashboard becomes theirs the first time they do. Enter another email to change it.` : "Nobody is linked to this dashboard yet. Enter the owner's email: if they have no account yet, it links itself when they sign in."}</p>
        <label className="mt-3 block text-sm text-foreground">Owner's sign-in email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1`} />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={primaryBtn} disabled={busy || !email.includes("@")} onClick={() => { void run(() => setOwner({ data: { partner: partnerId, email: email.trim() } }), "Owner linked"); }}>Link owner</button>
          {hasOwner || invited ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { void run(() => setOwner({ data: { partner: partnerId, email: null } }), "Owner removed"); }}>Remove owner</button> : null}
        </div>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
