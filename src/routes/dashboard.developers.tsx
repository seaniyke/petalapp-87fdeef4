import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { quarterCreateKey, quarterKeys, quarterRevokeKey } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/developers")({ component: KeysPage });

type KeyRow = { id: string; prefix: string; mode: "test" | "live"; created_at: string; last_used_at: string | null; revoked: boolean };

function KeysPage() {
  const c = useQuarterConsole();
  const queryClient = useQueryClient();
  const load = useServerFn(quarterKeys);
  const create = useServerFn(quarterCreateKey);
  const revoke = useServerFn(quarterRevokeKey);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState<string | null>(null);
  const partner = c.data?.partner;
  const key = ["quarter-keys", c.scope.partner ?? null];
  const keys = useQuery({ queryKey: key, queryFn: () => load({ data: c.scope }), enabled: Boolean(partner) });
  if (!partner) return null;
  const live = partner.status === "active";
  const rows: KeyRow[] = keys.data?.keys ?? [];

  async function make(mode: "test" | "live") {
    setBusy(true); setError(null); setFresh(null);
    try {
      const r = await create({ data: { ...c.scope, mode } });
      if (r.ok) { setFresh(r.api_key); await queryClient.invalidateQueries({ queryKey: key }); } else setError(r.message);
    } catch { setError("The key could not be created. Try again."); }
    setBusy(false);
  }
  async function off(id: string) {
    setBusy(true); setError(null);
    try {
      const r = await revoke({ data: { ...c.scope, id } });
      if (r.ok) { toast.success("Key switched off"); await queryClient.invalidateQueries({ queryKey: key }); } else setError(r.message);
    } catch { setError("The key could not be switched off. Try again."); }
    setConfirmOff(null); setBusy(false);
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="keys-h" className={panel}>
        <h2 id="keys-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Keys</h2>
        <p className="mt-1 text-sm text-muted-foreground">Your app's server uses a key to talk to Quarter. Keep keys on your server; never put one in a phone app or a web page.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void make(live ? "live" : "test"); }}>{live ? "New live key" : "New test key"}</button>
          {live ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { void make("test"); }}>New test key</button> : null}
        </div>
        {!live ? <p className="mt-3 text-sm text-muted-foreground">Live keys open once Quarter approves this business.</p> : null}
        {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
        {fresh ? (
          <div role="status" className="mt-4 rounded-lg bg-muted p-3">
            <p className="text-sm text-foreground">Your new key. Copy it now; it is not shown again.</p>
            <p className="mt-2 break-all font-mono text-xs text-foreground" data-testid="new-key">{fresh}</p>
            <button type="button" className={`${quietBtn} mt-3`} onClick={() => { void navigator.clipboard.writeText(fresh).then(() => toast.success("Key copied")); }}>Copy key</button>
          </div>
        ) : null}
        {keys.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading keys…</p> : rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No keys yet.</p> : (
          <ul className="mt-4 divide-y divide-border border-t border-border">
            {rows.map((k) => (
              <li key={k.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-foreground">{k.prefix}… <span className="font-sans text-muted-foreground">· {k.mode === "live" ? "Live" : "Test"}{k.revoked ? " · Switched off" : ""}</span></p>
                  <p className="text-muted-foreground">Made {when(k.created_at)} · {k.last_used_at ? `last used ${when(k.last_used_at)}` : "never used"}</p>
                </div>
                {k.revoked ? null : confirmOff === k.id ? (
                  <div className="flex shrink-0 gap-2">
                    <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void off(k.id); }}>Switch off</button>
                    <button type="button" className={quietBtn} onClick={() => setConfirmOff(null)}>Keep</button>
                  </div>
                ) : <button type="button" className={`${quietBtn} shrink-0`} onClick={() => setConfirmOff(k.id)}>Switch off</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="start-h" className={panel}>
        <h2 id="start-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">Opening a customer's page from your app</h2>
        <p className="mt-1 text-sm text-muted-foreground">Your server asks Quarter for a private link, then your app opens it for the customer.</p>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed text-foreground">{`POST /api/public/rails/v1/sessions
Authorization: Bearer <your key>
Content-Type: application/json

{ "customer_id": "<customer id>",
  "capabilities": ["account", "cards", "identity"${partner.support_agent_id ? ', "support"' : ""}] }`}</pre>
        <p className="mt-3 text-sm text-muted-foreground">The answer carries <code className="font-mono text-xs">session.url</code>. Open it in a web view or a new tab.</p>
      </section>
    </div>
  );
}
