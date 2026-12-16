import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterApprove, quarterSaveSettings, quarterSetOwner } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { field, panel, primaryBtn, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/settings")({ component: SettingsPage });

function SettingsPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  return (
    <div className="space-y-6">
      <PageSettings key={partner.id} partner={partner} scope={c.scope} />
      {c.data?.access.admin ? <OwnerTools key={`o-${partner.id}`} partnerId={partner.id} status={partner.status} hasOwner={partner.has_owner} share={partner.revenue_share_pct} /> : null}
    </div>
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
        <h2 id="look-h" className="font-display text-base font-semibold text-foreground">How your hosted pages look</h2>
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
        <h2 id="support-h" className="font-display text-base font-semibold text-foreground">Customer support</h2>
        <p className="mt-1 text-sm text-muted-foreground">Paste your Custard AI agent ID to put your own support chat on your hosted pages. Leave it empty for banking only, with no chat.</p>
        <label className="mt-4 block text-sm text-foreground">Custard AI agent ID
          <input value={agent} maxLength={200} onChange={(e) => setAgent(e.target.value)} className={`${field} mt-1`} />
        </label>
      </section>

      <section aria-labelledby="sites-h" className={panel}>
        <h2 id="sites-h" className="font-display text-base font-semibold text-foreground">Websites that may show your pages</h2>
        <p className="mt-1 text-sm text-muted-foreground">One address per line, for example https://app.yourbusiness.com. With none listed, the pages open only in a phone app or their own tab, never inside another website.</p>
        <label className="mt-4 block text-sm text-foreground">Website addresses
          <textarea rows={3} value={sites} onChange={(e) => setSites(e.target.value)} className={`${field} mt-1 h-auto py-2 font-mono text-xs`} />
        </label>
      </section>

      <section aria-labelledby="alerts-h" className={panel}>
        <h2 id="alerts-h" className="font-display text-base font-semibold text-foreground">Alerts to your server</h2>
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
function OwnerTools({ partnerId, status, hasOwner, share }: { partnerId: string; status: string; hasOwner: boolean; share: number }) {
  const queryClient = useQueryClient();
  const setOwner = useServerFn(quarterSetOwner);
  const approve = useServerFn(quarterApprove);
  const [email, setEmail] = useState("");
  const [pct, setPct] = useState(status === "testing" ? "" : String(share));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<{ ok: boolean; message?: string }>, done: string) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      if (r.ok) { toast.success(done); setEmail(""); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message ?? "That did not work. Try again.");
    } catch { setError("That did not work. Try again."); }
    setBusy(false);
  }

  return (
    <section aria-labelledby="owner-h" className={`${panel} border-dashed`}>
      <h2 id="owner-h" className="font-display text-base font-semibold text-foreground">Quarter owner tools</h2>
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
        <p className="text-sm text-foreground">{hasOwner ? "Someone is linked to this dashboard. Enter another email to replace them." : "Nobody is linked to this dashboard yet."}</p>
        <label className="mt-3 block text-sm text-foreground">Owner's sign-in email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1`} />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={primaryBtn} disabled={busy || !email.includes("@")} onClick={() => { void run(() => setOwner({ data: { partner: partnerId, email: email.trim() } }), "Owner linked"); }}>Link owner</button>
          {hasOwner ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { void run(() => setOwner({ data: { partner: partnerId, email: null } }), "Owner removed"); }}>Remove owner</button> : null}
        </div>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
