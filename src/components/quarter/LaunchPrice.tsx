import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { quarterAddServices, quarterCustomApp, quarterPricing } from "@/lib/quarter-console.functions";
import { usd } from "@/lib/quarter-invoice";
import { toast } from "@/lib/notify";
import { heading, hint, panel, primaryBtn, quietBtn } from "./use-console";

type Scope = { partner?: string };

/** What going live costs this business now, read again whenever a service is switched. */
export function usePricing(scope: Scope) {
  const load = useServerFn(quarterPricing);
  const q = useQuery({ queryKey: ["quarter-pricing", scope.partner ?? null], queryFn: () => load({ data: scope }) });
  return q.data && q.data.ok ? q.data : null;
}

/**
 * The launch price as it stands, on the screen where services are switched: the standard app, then each added
 * service that is on. It moves as a switch is flipped, so nobody meets a price they did not choose.
 */
export function LaunchPrice({ scope }: { scope: Scope }) {
  const p = usePricing(scope);
  if (!p || !p.standard || p.paid) return null;
  const { launch } = p;
  return (
    <section aria-labelledby="launch-price-h" className={panel} data-testid="launch-price">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4">
        <h2 id="launch-price-h" className={heading}>To go live</h2>
        <p className="font-display text-[26px] font-semibold tracking-[-0.03em] text-foreground tabular-nums" data-testid="launch-price-total">{usd(launch.price)}</p>
      </div>
      <p className={hint}>One payment when you go live. Testing is free, so try everything first.</p>
      <dl className="mt-3 divide-y divide-border border-y border-border text-sm">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2.5"><dt className="min-w-0 text-foreground">Your app, your own domain name and phone app</dt><dd className="tabular-nums text-muted-foreground">{usd(launch.floor)}</dd></div>
        {launch.charged.map((c) => (
          <div key={c.module} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2.5" data-testid={`launch-price-${c.module}`}><dt className="min-w-0 text-foreground">{c.name}</dt><dd className="tabular-nums text-muted-foreground">+ {usd(c.usd)}</dd></div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-muted-foreground">
        {launch.charged.length ? `Start with what your first customers need. Switch off the rest below to go live from ${usd(launch.floor)}, and add it back whenever you like for only what it costs.` : "Cards, dollars, crypto and rewards can be added below, now or after you are live."}
      </p>
    </section>
  );
}

/** One quiet line beside "Go live": the price for what is switched on, and the way to change it. */
export function LaunchPriceLine({ scope }: { scope: Scope }) {
  const p = usePricing(scope);
  if (!p || !p.standard || p.paid) return null;
  return (
    <p className="mt-2 text-sm text-muted-foreground" data-testid="launch-price-line">
      Going live is {usd(p.launch.price)} for what you have switched on{p.launch.charged.length ? `, or from ${usd(p.launch.floor)} with fewer services` : ""}. <Link to="/dashboard/settings" search={{ ...scope, tab: "services" as const }} className="font-semibold text-foreground underline-offset-4 hover:underline">Choose services</Link>
    </p>
  );
}

/** A service a live business did not launch with: its price, and the invoice that adds it. */
export function AddService({ scope, module, name, price, note }: { scope: Scope; module: "cards" | "dollars" | "crypto" | "rewards"; name: string; price: string; note: string }) {
  const add = useServerFn(quarterAddServices), navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  async function go() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await add({ data: { ...scope, modules: [module] } });
      if (r.ok) { await navigate({ to: "/dashboard/pay", search: { ...scope, invoice: r.invoice } }); return; }
      toast.error(r.message);
    } catch { toast.error("That could not be opened. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3" data-testid={`add-service-${module}`}>
      <span className="min-w-0"><span className="block text-sm font-medium text-foreground">{name}</span><span className="mt-0.5 block text-sm text-muted-foreground">{note}</span></span>
      <button type="button" onClick={go} disabled={busy} className={`${quietBtn} h-10 shrink-0`}>{busy ? "Opening…" : `Add for ${usd(price)}`}</button>
    </div>
  );
}

/**
 * A custom app: designed and built for this business alone, quoted from what it has to show and do, and paid
 * before any work starts. Offered only to a business building its own product.
 */
export function CustomAppOffer({ scope }: { scope: Scope }) {
  const p = usePricing(scope);
  const ask = useServerFn(quarterCustomApp), navigate = useNavigate(), queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const custom = p?.custom ?? null;
  if (!custom || custom.built) return null;
  async function go() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await ask({ data: scope });
      if (r.ok) { await queryClient.invalidateQueries({ queryKey: ["quarter-pricing"] }); await navigate({ to: "/dashboard/pay", search: { ...scope, invoice: r.invoice } }); return; }
      toast.error(r.message);
    } catch { toast.error("That could not be opened. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <section aria-labelledby="custom-app-h" className={panel} data-testid="custom-app">
      <h2 id="custom-app-h" className={heading}>A custom app</h2>
      {custom.paid ? (
        <p className={hint} data-testid="custom-app-paid">Paid. Quarter is building your custom app, and your current product stays online until it is ready.</p>
      ) : (
        <>
          <p className={hint}>Your product comes with the standard app for its kind. Want one designed and built for your business alone, on the same secure services?</p>
          {custom.quote ? <p className="mt-3 text-sm text-foreground" data-testid="custom-app-quote">Your quote is <span className="font-semibold tabular-nums">{usd(custom.quote)}</span>, paid once before work starts. It is worked out from the services you have switched on.</p> : null}
          <button type="button" onClick={go} disabled={busy || !custom.quote} className={`${primaryBtn} mt-4 w-full sm:w-auto`}>{busy ? "Opening your invoice…" : custom.invoice ? "Pay for my custom app" : "Get my custom app"}</button>
        </>
      )}
    </section>
  );
}
