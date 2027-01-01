import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { showCredits } from "@/lib/credit-units";
import { naira, useQuarterConsole } from "@/components/quarter/use-console";
import { TellQuarter } from "@/components/quarter/TellQuarter";
import { Studio, type GoLiveFacts } from "@/components/quarter/Studio";
import { Notes, type Note } from "@/components/quarter/Notes";
import { DomainCard } from "@/components/quarter/DomainCard";
import type { DomainView } from "@/lib/quarter-domain";
import { PageHead } from "@/components/quarter/Shell";

export const Route = createFileRoute("/dashboard/")({ component: HomePage });

type Cash = { currency: string; earned: string; paid_out: string; pending: string; available: string; withdrawable: boolean };
type Earning = { group: string; currency: string; count: number; earned: string };
type Launch = { fee_usd: string | null; available: boolean; paid: boolean; paid_at: string | null; customers: number; slots_left: number | null };

/** A greeting for the time of day where the person is. */
function hello() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/**
 * The first screen. A business still setting up sees only the steps of the path it chose; its money and
 * numbers appear once it is live, with anything worth knowing and its assistant.
 */
function HomePage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  const wallet = c.data?.wallet as { cash?: Cash[]; settlement_account?: unknown; credit?: { balance: string; owed: string; credits: string; credits_owed: string } | null } | null;
  const credit = wallet?.credit ?? null;
  const ngn = wallet?.cash?.find((x) => x.currency === "ngn");
  const launch = (c.data?.launch ?? null) as Launch | null;
  const earnings = (c.data?.earnings ?? []) as Earning[];
  const paid = earnings.reduce((a, e) => a + e.count, 0);
  const live = partner.status === "active";
  const waiting = c.data?.inbox_waiting ?? 0;
  const owes = credit ? Number(credit.owed) > 0 : false;
  const studio = <Studio partner={partner} scope={c.scope} launch={launch} golive={(c.data?.golive ?? null) as GoLiveFacts | null} />;

  return (
    <div className="space-y-5">
      <PageHead title={hello()} sub={live ? `Here's ${partner.name} today.` : `Let's get ${partner.name} ready.`} />
      {live ? null : studio}
      {live && c.data?.golive && !c.data.golive.agreement && c.data.role === "owner" ? (
        <section className="qd-sign" aria-label="Your agreement" data-testid="sign-prompt">
          <p>Review your agreement<small>Read it and sign right here on your screen.</small></p>
          <Link to="/dashboard/agreement" search={c.scope}>Review and sign</Link>
        </section>
      ) : null}
      {live && c.data?.role !== "support" && c.data?.role !== "operations" && c.data?.domain ? <DomainCard domain={c.data.domain as DomainView} scope={c.scope} /> : null}
      {live ? <div className="qd-bento">
        <section aria-labelledby="cash-h" className="qd-wallet">
          <div className="qd-wallet-top">
            <h2 id="cash-h">Ready to cash out</h2>
            <span className="qd-wallet-chip">NGN</span>
          </div>
          <p className="qd-wallet-sum" data-testid="available">{wallet ? <Sum value={ngn?.available ?? 0} /> : <span className="qd-wallet-kobo">—</span>}</p>
          <dl className="qd-wallet-pods">
            <div><dt>Earned</dt><dd>{naira(ngn?.earned ?? 0)}</dd></div>
            <div><dt>Cashed out</dt><dd>{naira(ngn?.paid_out ?? 0)}</dd></div>
            <div><dt>On its way</dt><dd>{naira(ngn?.pending ?? 0)}</dd></div>
          </dl>
          {live ? <Link to="/dashboard/cashout" search={c.scope} className="qd-wallet-go qd-wallet-act">{wallet?.settlement_account ? "Cash out" : "Add your bank account"}</Link>
            : <p className="qd-wallet-note">Cash-outs open once you're live.</p>}
        </section>
        <Link to="/dashboard/customers" search={c.scope} className="qd-tile" data-testid="tile-customers">
          <span className="qd-tile-top">Customers<ArrowUpRight size={18} aria-hidden="true" /></span>
          <span className="qd-tile-num">{launch ? launch.customers.toLocaleString("en-NG") : "—"}</span>
        </Link>
        <Link to="/dashboard/inbox" search={c.scope} className="qd-tile" data-alert={waiting > 0} data-testid="tile-inbox">
          <span className="qd-tile-top">Waiting<ArrowUpRight size={18} aria-hidden="true" /></span>
          <span className="qd-tile-num">{waiting.toLocaleString("en-NG")}</span>
        </Link>
        <Link to="/dashboard/payments" search={{ ...c.scope, period: "all" as const }} className="qd-tile" data-testid="tile-payments">
          <span className="qd-tile-top">Payments<ArrowUpRight size={18} aria-hidden="true" /></span>
          <span className="qd-tile-num">{paid.toLocaleString("en-NG")}</span>
        </Link>
        <Link to="/dashboard/credit" search={c.scope} className="qd-tile" data-alert={owes} data-testid="credit">
          <span className="qd-tile-top">{owes ? "Credits owed" : "Credits"}<ArrowUpRight size={18} aria-hidden="true" /></span>
          <span className="qd-tile-num">{credit ? showCredits(owes ? credit.credits_owed : credit.credits) : "—"}</span>
        </Link>
      </div> : null}
      <Notes notes={(c.data?.insights ?? []) as Note[]} partnerId={partner.id} scope={c.scope} />
      {live ? studio : null}
      {c.data?.role === "owner" ? <TellQuarter scope={c.scope} /> : null}
    </div>
  );
}

/** A balance set like a wallet: small currency sign, large whole naira, quiet kobo. */
function Sum({ value }: { value: unknown }) {
  const [whole, kobo] = naira(value).slice(1).split(".");
  return <><span className="qd-wallet-sign">₦</span>{whole}<span className="qd-wallet-kobo">.{kobo ?? "00"}</span></>;
}
