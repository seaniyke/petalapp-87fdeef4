import { createFileRoute, Link } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft } from "lucide-react";
import { quarterCredit } from "@/lib/quarter-console.functions";
import { AddCredit } from "@/components/quarter/AddCredit";
import { CREDITS_PER_USD, showCredits } from "@/lib/credit-units";
import { heading, hint, naira, panel, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

const TITLE = "Credit | Quarter";
const DESCRIPTION = "Your Quarter credits: what you have, what you added and what they were used for.";

export const Route = createFileRoute("/dashboard/credit")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CreditPage,
});

function CreditPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterCredit);
  const partner = c.data?.partner;
  const activity = useInfiniteQuery({
    queryKey: ["quarter-credit", partner?.id ?? null],
    enabled: Boolean(partner),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const r = await load({ data: { ...c.scope, ...(pageParam ? { before: pageParam } : {}) } });
      if (!r.ok) throw new Error(r.message);
      return r;
    },
    getNextPageParam: (last) => last.next,
  });
  if (!partner) return null;
  const first = activity.data?.pages[0];
  // The balance the Overview already read is shown straight away; the totals wait for their own figures.
  const seen = (c.data?.wallet as { credit?: { balance: string; owed: string; credits: string; credits_owed: string } | null } | null)?.credit ?? null;
  const credit = first?.credit ?? seen, summary = first?.summary ?? null;
  const wait = <span className="qd-wait" role="status" aria-label="Loading" />;
  const rows = (activity.data?.pages ?? []).flatMap((p) => p.rows);
  const owes = credit ? Number(credit.owed) > 0 : false;
  const [whole, part] = Math.abs(Number(owes ? credit?.credits_owed ?? 0 : credit?.credits ?? 0)).toFixed(2).split(".");

  return (
    <div className="space-y-6">
      <Link to="/dashboard" search={c.scope} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
        <ChevronLeft size={18} aria-hidden="true" />Overview
      </Link>

      <section aria-labelledby="credit-sum-h" className="qd-wallet">
        <div className="qd-wallet-top">
          <h2 id="credit-sum-h">{owes ? "You owe Quarter" : "Your credit"}</h2>
          <span className="qd-wallet-chip">Credits</span>
        </div>
        <p className="qd-wallet-sum" data-testid="credit-balance">
          {!credit ? (activity.isError ? <span className="qd-wallet-kobo">—</span> : wait) : <>{showCredits(whole)}<span className="qd-wallet-kobo">.{part ?? "00"}</span></>}
        </p>
        <dl className="qd-wallet-pods">
          <div><dt>Added</dt><dd>{summary ? showCredits(summary.added) : activity.isError ? "—" : wait}</dd></div>
          <div><dt>Used this month</dt><dd>{summary ? showCredits(summary.used_month) : activity.isError ? "—" : wait}</dd></div>
          <div><dt>Used so far</dt><dd>{summary ? showCredits(summary.used) : activity.isError ? "—" : wait}</dd></div>
        </dl>
        <p className="qd-wallet-note">Used for identity checks and your assistant. $1 buys {CREDITS_PER_USD} credits.</p>
      </section>

      <AddCredit scope={c.scope} live={partner.status === "active"} resume={first?.open ?? null} />

      <section aria-labelledby="credit-use-h" className={panel}>
        <h2 id="credit-use-h" className={heading}>Activity</h2>
        {activity.isPending ? <p className={hint}>Loading…</p>
        : activity.isError ? (
          <div className="mt-3 space-y-3">
            <p role="alert" className="text-sm text-destructive">Your credit could not be loaded just now.</p>
            <button type="button" className={quietBtn} onClick={() => { void activity.refetch(); }}>Try again</button>
          </div>
        ) : rows.length === 0 ? <p className={hint}>Nothing yet.</p> : (
          <>
            <ul className="mt-3 divide-y divide-border" data-testid="credit-rows">
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{r.label}</p>
                    <p className="text-muted-foreground">{when(r.at)}{r.naira ? ` · ${naira(r.naira)} paid` : ""}</p>
                  </div>
                  <p className={`shrink-0 font-semibold tabular-nums ${r.added ? "text-foreground" : "text-muted-foreground"}`}>{r.added ? "+" : "−"}{showCredits(r.amount)}</p>
                </li>
              ))}
            </ul>
            {activity.hasNextPage ? <button type="button" className={`${quietBtn} mt-3`} disabled={activity.isFetchingNextPage} onClick={() => { void activity.fetchNextPage(); }}>{activity.isFetchingNextPage ? "Loading…" : "Show earlier"}</button> : null}
          </>
        )}
      </section>
    </div>
  );
}
