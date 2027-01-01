import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { quarterDomainPay, quarterInvoiceOpen, quarterSiteHostCheck } from "@/lib/quarter-console.functions";
import { stageWords, type DomainView } from "@/lib/quarter-domain";
import { DOMAIN_PRICE_USD, usd } from "@/lib/quarter-invoice";
import { heading, hint, panel, primaryBtn, quietBtn } from "./use-console";

type Scope = { partner?: string };
/** How long the card keeps asking by itself while a name is on its way. */
const WATCH_MS = 600_000;

/**
 * A live business's domain name on its first screen: what is still to pay, what is happening, and its links
 * once it is live. The records to add stay in one place, Set up, Domain; this card only says where things stand.
 */
export function DomainCard({ domain, scope }: { domain: DomainView; scope: Scope }) {
  const queryClient = useQueryClient(), navigate = useNavigate();
  const openFee = useServerFn(quarterInvoiceOpen), payName = useServerFn(quarterDomainPay), check = useServerFn(quarterSiteHostCheck);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = stageWords(domain.stage, domain.host, domain.price_usd, usd(DOMAIN_PRICE_USD));
  const moving = domain.stage === "registering" || domain.stage === "connecting" || domain.stage === "records";

  // While a name is on its way the card asks again by itself, so it turns live without a refresh.
  useEffect(() => {
    if (!moving) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > WATCH_MS) { window.clearInterval(timer); return; }
      void (domain.stage === "registering" ? Promise.resolve() : check({ data: scope }).catch(() => undefined)).then(() => queryClient.invalidateQueries({ queryKey: ["quarter-console"] }));
    }, 20_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving, domain.stage, scope.partner]);

  async function pay() {
    setBusy(true); setError(null);
    try {
      const r = domain.stage === "fee" ? await openFee({ data: { ...scope, kind: "domain" } }) : await payName({ data: scope });
      if (r.ok) { await navigate({ to: "/dashboard/pay", search: { ...scope, invoice: r.invoice } }); return; }
      if (r.code === "already_paid" || r.code === "name_taken") await queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
      setError(r.code === "already_paid" ? null : r.message);
    } catch { setError("Your invoice could not be opened just now. Nothing was charged. Try again."); }
    setBusy(false);
  }

  return (
    <section className={panel} aria-labelledby="domain-card-h" data-testid="domain-card" data-stage={domain.stage}>
      <p className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <span className={domain.stage === "live" ? "qd-dot" : "qd-dot qd-dot-wait"} aria-hidden="true" />Your domain name
      </p>
      <h2 id="domain-card-h" className={`${heading} mt-1.5 break-words`}>{words.title}</h2>
      <p className={hint} role="status">{words.line}</p>
      {domain.stage === "live" ? (
        <div className="mt-4 space-y-2">
          {([["Your website", domain.web], [domain.web ? "Your app" : "Your app", domain.app]] as const).map(([title, url]) => url ? (
            <a key={title} href={url} target="_blank" rel="noreferrer" className="qd-addr grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" data-testid="domain-link">
              <span className="min-w-0"><span className="block text-[13px] font-medium text-muted-foreground">{title}</span><span className="block break-all text-base font-semibold tracking-[-0.01em] text-foreground">{url.replace(/^https:\/\//, "")}</span></span>
              <span className="qd-addr-go" aria-hidden="true"><ArrowUpRight size={18} /></span>
            </a>
          ) : null)}
        </div>
      ) : null}
      {domain.stage === "fee" || domain.stage === "pay" ? (
        <button type="button" className={`${primaryBtn} mt-4`} disabled={busy} onClick={() => { void pay(); }}>
          {busy ? "Opening your invoice…" : domain.stage === "fee" ? `Pay ${usd(DOMAIN_PRICE_USD)}` : domain.price_usd ? `Pay ${domain.price_usd}` : "See the price and pay"}
        </button>
      ) : null}
      {domain.stage === "records" ? <Link to="/dashboard/install" hash="address" search={scope} className={`${primaryBtn} mt-4`}>See your records</Link> : null}
      {domain.stage === "problem" && domain.way === "own" ? <Link to="/dashboard/install" hash="address" search={scope} className={`${quietBtn} mt-4`}>Use another name</Link> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-muted-foreground">{error}</p> : null}
    </section>
  );
}
