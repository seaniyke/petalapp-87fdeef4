import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { quarterOwnerLimits } from "@/lib/quarter-console.functions";
import { LimitsView } from "@/components/quarter/Limits";
import { OwnerTabs, PageHead } from "@/components/quarter/Shell";
import { panel, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Quarter's limits", DESCRIPTION = "How much a customer can send and hold at each level, edited by Quarter's owner.";
export const Route = createFileRoute("/dashboard/limits")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: LimitsPage,
});

/** How much a customer can send and hold at each level. Only Quarter's owner sees it. */
function LimitsPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterOwnerLimits);
  const admin = c.data?.access.admin === true;
  const list = useQuery({ queryKey: ["quarter-limits"], queryFn: () => load(), enabled: admin });
  if (!c.data) return null;
  if (!admin) return <p className="text-sm text-muted-foreground">This page is for Quarter's owner.</p>;
  return (
    <div className="space-y-5">
      <PageHead title="Limits" sub="How much a customer can send and hold." />
      <OwnerTabs scope={c.scope} on="limits" />
      {list.isPending ? <section className={panel}><p role="status" className="text-sm text-muted-foreground">Loading…</p></section>
        : list.isError || list.data?.ok === false ? <section className={panel}><p role="alert" className="text-sm text-destructive">The limits could not be loaded. Refresh to try again.</p></section>
        : <LimitsView levels={list.data.levels} wallet={list.data.wallet} />}
    </div>
  );
}
