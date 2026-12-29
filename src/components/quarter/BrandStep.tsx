import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { quarterSaveLogo, quarterSaveSettings } from "@/lib/quarter-console.functions";

type Look = { name: string; logo_url: string | null; brand_color: string | null; support_agent_id: string | null; embed_origins: string[]; webhook_url: string | null };
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * The logo and colour, set right on the first screen so a new business never leaves it to make the app its own.
 * It saves through the same two doors as Set up → Brand, which keeps every other look setting.
 */
export function BrandStep({ partner, scope, onSaved }: { partner: Look; scope: { partner?: string }; onSaved: () => void }) {
  const queryClient = useQueryClient();
  const sendLogo = useServerFn(quarterSaveLogo), saveLook = useServerFn(quarterSaveSettings);
  const [color, setColor] = useState(partner.brand_color && HEX.test(partner.brand_color) ? partner.brand_color : "#111111");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = color.toLowerCase() !== (partner.brand_color ?? "").toLowerCase();

  async function run(work: () => Promise<{ ok: boolean; message?: string }>, fault: string) {
    setBusy(true); setError(null);
    try {
      const r = await work();
      if (r.ok) { await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); onSaved(); }
      else setError(r.message ?? fault);
    } catch { setError(fault); }
    setBusy(false);
  }
  function logo(file: File) {
    if (file.size > 1024 * 1024) { setError("That picture is over 1 MB. Use a smaller one."); return; }
    const form = new FormData();
    if (scope.partner) form.set("partner", scope.partner);
    form.set("file", file);
    void run(() => sendLogo({ data: form }), "The logo could not be saved. Try again.");
  }
  // Alerts and allowed websites belong to Connect; they are sent back as they are.
  const saveColor = () => run(() => saveLook({ data: { ...scope, settings: { brand_color: color, support_agent_id: partner.support_agent_id, embed_origins: partner.embed_origins, webhook_url: partner.webhook_url } } }), "The colour could not be saved. Try again.");

  return (
    <div className="qs-brand" data-testid="brand-step" aria-busy={busy}>
      <div className="qs-brand-row">
        <span>Logo</span>
        {partner.logo_url ? <img src={partner.logo_url} alt={`${partner.name} logo`} /> : <small>PNG, up to 1 MB</small>}
        <label className="qs-ask-chat" data-busy={busy}>
          {partner.logo_url ? "Replace" : "Upload"}
          <input type="file" accept="image/png,image/webp,image/jpeg" className="sr-only" disabled={busy} aria-label={partner.logo_url ? "Replace logo" : "Upload logo"} onChange={(e) => { const file = e.target.files?.[0] ?? null; e.target.value = ""; if (file) logo(file); }} />
        </label>
      </div>
      <div className="qs-brand-row">
        <span>Colour</span>
        <input type="color" aria-label="Pick your colour" value={color} onChange={(e) => setColor(e.target.value)} disabled={busy} />
        <button type="button" className="qs-ask-chat" disabled={busy || !changed} onClick={() => { void saveColor(); }}>{changed ? "Save colour" : "Saved"}</button>
      </div>
      {error ? <p role="alert" className="qs-brand-error">{error}</p> : null}
      <Link to="/dashboard/settings" search={scope} className="qs-quiet">More brand options</Link>
    </div>
  );
}
