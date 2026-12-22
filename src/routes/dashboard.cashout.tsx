import { createFileRoute, Link } from "@tanstack/react-router";
import { CashOut, Cashouts, PayoutAccount, type Payout, type Settlement } from "@/components/quarter/CashOut";
import { MoneyTabs, PageHead } from "@/components/quarter/Shell";
import { heading, naira, panel, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Cash out | Quarter";
const DESCRIPTION = "Send what your business earned on Quarter to your own bank account.";

export const Route = createFileRoute("/dashboard/cashout")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CashOutPage,
});

type Cash = { currency: string; available: string };

/** Cashing out in one place: the account it goes to, the amount, and what was sent before. */
function CashOutPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  const wallet = c.data?.wallet as { cash?: Cash[]; settlement_account?: Settlement; payout_fee?: { flat?: string } } | null;
  const ngn = wallet?.cash?.find((x) => x.currency === "ngn");
  const payouts = (c.data?.payouts ?? []) as Payout[];
  const settlement = wallet?.settlement_account ?? null;
  const live = partner.status === "active";

  return (
    <div>
      <PageHead title="Money" />
      <MoneyTabs scope={c.scope} on="cashout" />
      <div className="space-y-5">
        {!wallet ? (
          <p className={`${panel} text-sm text-muted-foreground`}>{live ? "We couldn't load this just now. Refresh to try again." : "Your earnings will show here."}</p>
        ) : !live ? (
          <section aria-labelledby="out-h" className={panel}>
            <h2 id="out-h" className={heading}>Cash out</h2>
            <p className="mt-2 text-sm text-muted-foreground">Opens once Quarter approves your business.</p>
          </section>
        ) : (
          <section aria-labelledby="out-h" className={panel}>
            <p className="text-sm font-medium text-muted-foreground">Ready to cash out</p>
            <h2 id="out-h" className="mt-1 font-display text-4xl font-bold tracking-[-0.045em] text-foreground" data-testid="available">{naira(ngn?.available ?? 0)}</h2>
            <div className="mt-6 grid gap-6 border-t border-border pt-6 lg:grid-cols-2">
              <PayoutAccount settlement={settlement} scope={c.scope} admin={c.data?.access.admin ?? false} ownerName={partner.owner_name} />
              {settlement ? <CashOut available={ngn?.available ?? "0"} fee={wallet.payout_fee?.flat ?? "0"} settlement={settlement} scope={c.scope} /> : null}
            </div>
          </section>
        )}
        <section aria-label="Recent cash-outs" id="payouts-h" className={`${panel} scroll-mt-32`}>
          {payouts.length === 0
            ? <p className="text-sm text-muted-foreground">No cash-outs yet. <Link to="/dashboard/earnings" search={c.scope} className="font-medium text-foreground underline underline-offset-4">See what you earned</Link></p>
            : <Cashouts first={payouts} total={c.data?.payouts_total ?? null} scope={c.scope} />}
        </section>
      </div>
    </div>
  );
}
