import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterApprove, quarterSaveBank, quarterSaveSettings, quarterSetOwner } from "@/lib/quarter-console.functions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/lib/notify";
import { field, panel, primaryBtn, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/settings")({ component: SettingsPage });

function SettingsPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  return (
    <div className="space-y-6">
      <BankSettings key={`b-${partner.id}`} partner={partner} scope={c.scope} />
      <PageSettings key={partner.id} partner={partner} scope={c.scope} />
      <PasswordSettings />
      {c.data?.access.admin ? <OwnerTools key={`o-${partner.id}`} partnerId={partner.id} status={partner.status} hasOwner={partner.has_owner} invited={partner.invited_email} share={partner.revenue_share_pct} /> : null}
    </div>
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
        <h2 id="pass-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Your password</h2>
        <p className="mt-1 text-sm text-muted-foreground">Changes the password for the email you signed in with. If you were given a temporary one, replace it here.</p>
        <label className="mt-4 block text-sm text-foreground">New password
          <input type="password" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className="mt-4 block text-sm text-foreground">New password again
          <input type="password" autoComplete="new-password" minLength={8} required value={again} onChange={(e) => setAgain(e.target.value)} className={`${field} mt-1`} />
        </label>
        {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
        <button type="submit" className={`${primaryBtn} mt-4`} disabled={busy}>{busy ? "Changing…" : "Change password"}</button>
      </section>
    </form>
  );
}

type B = { id: string; name: string; status: string; site_slug: string | null; site_host: string | null; exchange_fee_pct: number; assistant_enabled: boolean; signup_enabled: boolean; sender_name: string | null; reply_to_email: string | null };

/** The business's own bank: where customers reach it, the fee it adds to swaps, and the assistant. */
function BankSettings({ partner, scope }: { partner: B; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveBank);
  const [slug, setSlug] = useState(partner.site_slug ?? "");
  const [host, setHost] = useState(partner.site_host ?? "");
  const [fee, setFee] = useState(String(partner.exchange_fee_pct));
  const [assistant, setAssistant] = useState(partner.assistant_enabled);
  const [signup, setSignup] = useState(partner.signup_enabled);
  const [sender, setSender] = useState(partner.sender_name ?? "");
  const [reply, setReply] = useState(partner.reply_to_email ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pointTo, setPointTo] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await save({ data: { ...scope, bank: { site_slug: slug.trim().toLowerCase() || null, site_host: host.trim().toLowerCase() || null, exchange_fee_pct: Number(fee) || 0, assistant_enabled: assistant, signup_enabled: signup, sender_name: sender.trim() || null, reply_to_email: reply.trim().toLowerCase() || null } } });
      if (r.ok) { toast.success("Saved"); setPointTo(r.point_to); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("The settings could not be saved. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { void submit(e); }} className="space-y-6">
      <section aria-labelledby="bank-h" className={panel}>
        <h2 id="bank-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Your own bank</h2>
        <p className="mt-1 text-sm text-muted-foreground">Your customers open an account, sign in with their email, send money, pay bills and use cards, crypto and dollars in an app-like bank with your name and colour. You don't need a website or an app.</p>
        <label className="mt-4 block text-sm text-foreground">Short name
          <input placeholder="yourbusiness" maxLength={40} value={slug} onChange={(e) => setSlug(e.target.value)} className={`${field} mt-1`} />
        </label>
        {partner.site_slug ? <p className="mt-2 break-all text-sm text-muted-foreground">Your bank is at <a className="font-medium text-foreground underline underline-offset-4" href={`/bank/${partner.site_slug}`} target="_blank" rel="noreferrer">/bank/{partner.site_slug}</a></p> : null}
        <label className="mt-4 block text-sm text-foreground">Your own web address (optional)
          <input placeholder="banking.yourbusiness.com" maxLength={253} value={host} onChange={(e) => setHost(e.target.value)} className={`${field} mt-1`} />
        </label>
        <p className="mt-2 text-sm text-muted-foreground">
          {partner.status !== "active" ? "Your own address opens once Quarter approves your business."
            : pointTo && host ? `Saved. Where you manage your domain, add a CNAME record for ${host.trim().toLowerCase()} pointing to ${pointTo}. The secure certificate is issued by itself once that is in place.`
            : "After saving, you'll be shown the one record to add where you manage your domain."}
        </p>
      </section>

      <section aria-labelledby="join-h" className={panel}>
        <h2 id="join-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">New customers</h2>
        <p className="mt-1 text-sm text-muted-foreground">People can open an account on your bank themselves: they confirm their email, give their BVN or NIN, enter the code their bank texts them and choose a PIN. {partner.status !== "active" ? "This opens once Quarter approves your business." : "Each BVN or NIN check is a paid check with the bank."}</p>
        <label className="mt-4 flex items-center gap-3 text-sm text-foreground">
          <input type="checkbox" checked={signup} onChange={(e) => setSignup(e.target.checked)} className="h-4 w-4 rounded border-input" />
          Let new customers open an account on my bank
        </label>
      </section>

      <section aria-labelledby="mail-h" className={panel}>
        <h2 id="mail-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Emails to your customers</h2>
        <p className="mt-1 text-sm text-muted-foreground">Sign-in and PIN codes arrive under your name, and a customer who replies reaches you.</p>
        <label className="mt-4 block text-sm text-foreground">Sender name
          <input placeholder={partner.name} maxLength={40} value={sender} onChange={(e) => setSender(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className="mt-4 block text-sm text-foreground">Replies go to
          <input type="email" placeholder="help@yourbusiness.com" maxLength={200} value={reply} onChange={(e) => setReply(e.target.value)} className={`${field} mt-1`} />
        </label>
      </section>

      <section aria-labelledby="fee-h" className={panel}>
        <h2 id="fee-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Your exchange fee</h2>
        <p className="mt-1 text-sm text-muted-foreground">Quarter charges no fee on crypto swaps. Whatever you add here is taken from each swap your customers make and is all yours.</p>
        <label className="mt-4 block max-w-40 text-sm text-foreground">Fee (%)
          <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} className={`${field} mt-1`} />
        </label>
      </section>

      <section aria-labelledby="assist-h" className={panel}>
        <h2 id="assist-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Assistant</h2>
        <p className="mt-1 text-sm text-muted-foreground">Lets your customers ask about their account in plain words and have a transfer or airtime purchase filled in for them. They still check it and enter their PIN. To answer, it reads what the customer's own page shows: first name, balance, level, recent activity and cards.</p>
        <label className="mt-4 flex items-center gap-3 text-sm text-foreground">
          <input type="checkbox" checked={assistant} onChange={(e) => setAssistant(e.target.checked)} className="h-4 w-4 rounded border-input" />
          Turn the assistant on for my customers
        </label>
      </section>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Saving…" : "Save my bank"}</button>
    </form>
  );
}

type P = { id: string; name: string; brand_color: string | null; on_color: string | null; support_agent_id: string | null; embed_origins: string[]; webhook_url: string | null };

function PageSettings({ partner, scope }: { partner: P; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveSettings);
  const [color, setColor] = useState(partner.brand_color ?? "");
  const [agent, setAgent] = useState(partner.support_agent_id ?? "");
  const [sites, setSites] = useState(partner.embed_origins.join("\n"));
  const [webhook, setWebhook] = useState(partner.webhook_url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await save({ data: { ...scope, settings: {
        brand_color: color.trim() || null, support_agent_id: agent.trim() || null,
        embed_origins: sites.split(/\s+/).map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean), webhook_url: webhook.trim() || null,
      } } });
      if (r.ok) { toast.success("Settings saved"); setSecret(r.webhook_secret); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("The settings could not be saved. Try again."); }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { void submit(e); }} className="space-y-6">
      <section aria-labelledby="look-h" className={panel}>
        <h2 id="look-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">How your hosted pages look</h2>
        <p className="mt-1 text-sm text-muted-foreground">Your customers see your name and colour on their account page, not Quarter's.</p>
        <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
          <label className="block text-sm text-foreground">Colour
            <input type="color" aria-label="Pick your colour" value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#000000"} onChange={(e) => setColor(e.target.value)} className="mt-1 block h-10 w-14 cursor-pointer rounded-lg border border-input bg-background p-1" />
          </label>
          <label className="block min-w-0 text-sm text-foreground">Colour code
            <input placeholder="#006B68" maxLength={7} value={color} onChange={(e) => setColor(e.target.value)} className={`${field} mt-1`} />
          </label>
        </div>
      </section>

      <section aria-labelledby="support-h" className={panel}>
        <h2 id="support-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Customer support</h2>
        <p className="mt-1 text-sm text-muted-foreground">Paste your Custard AI agent ID to put your own support chat on your hosted pages. Leave it empty for banking only, with no chat.</p>
        <label className="mt-4 block text-sm text-foreground">Custard AI agent ID
          <input value={agent} maxLength={200} onChange={(e) => setAgent(e.target.value)} className={`${field} mt-1`} />
        </label>
      </section>

      <section aria-labelledby="sites-h" className={panel}>
        <h2 id="sites-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Websites that may show your pages</h2>
        <p className="mt-1 text-sm text-muted-foreground">One address per line, for example https://app.yourbusiness.com. With none listed, the pages open only in a phone app or their own tab, never inside another website.</p>
        <label className="mt-4 block text-sm text-foreground">Website addresses
          <textarea rows={3} value={sites} onChange={(e) => setSites(e.target.value)} className={`${field} mt-1 h-auto py-2 font-mono text-xs`} />
        </label>
      </section>

      <section aria-labelledby="alerts-h" className={panel}>
        <h2 id="alerts-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Alerts to your server</h2>
        <p className="mt-1 text-sm text-muted-foreground">Where Quarter sends signed alerts about deposits, payments, cards and identity checks.</p>
        <label className="mt-4 block text-sm text-foreground">Alert address
          <input type="url" placeholder="https://api.yourbusiness.com/quarter" value={webhook} onChange={(e) => setWebhook(e.target.value)} className={`${field} mt-1`} />
        </label>
        {secret ? (
          <div role="status" className="mt-4 rounded-lg bg-muted p-3">
            <p className="text-sm text-foreground">Your signing secret. Copy it now; it is not shown again.</p>
            <p className="mt-2 break-all font-mono text-xs text-foreground">{secret}</p>
          </div>
        ) : null}
      </section>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
    </form>
  );
}

/** Shown only to the platform owner. */
function OwnerTools({ partnerId, status, hasOwner, invited, share }: { partnerId: string; status: string; hasOwner: boolean; invited: string | null; share: number }) {
  const queryClient = useQueryClient();
  const setOwner = useServerFn(quarterSetOwner);
  const approve = useServerFn(quarterApprove);
  const [email, setEmail] = useState("");
  const [pct, setPct] = useState(status === "testing" ? "" : String(share));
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
      <h2 id="owner-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Quarter owner tools</h2>
      <p className="mt-1 text-sm text-muted-foreground">Only you see this section.</p>
      {status === "testing" ? (
        <div className="mt-4 border-t border-border pt-4">
          <p className="text-sm text-foreground">This business is in test mode. Approving it opens real customers and money.</p>
          <label className="mt-3 block text-sm text-foreground">Share of fees it keeps (%)
            <input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.]/g, ""))} className={`${field} mt-1 max-w-40`} />
          </label>
          <button type="button" className={`${primaryBtn} mt-3`} disabled={busy || pct === "" || Number(pct) > 100} onClick={() => { void run(() => approve({ data: { partner: partnerId, revenue_share_pct: Number(pct) } }), "Business approved"); }}>Approve for real money</button>
        </div>
      ) : null}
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
