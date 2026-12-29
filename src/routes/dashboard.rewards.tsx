import { createFileRoute } from "@tanstack/react-router";
import { RewardsDeskView } from "@/components/quarter/Rewards";
import { MoneyTabs, PageHead } from "@/components/quarter/Shell";
import { useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Rewards | Quarter";
const DESCRIPTION = "Cashback and invite rewards for your customers on Quarter: your rewards pool, your rules and what your customers earned.";

export const Route = createFileRoute("/dashboard/rewards")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: RewardsPage,
});

/** Rewards in one place: the pool that pays for them, the rules, and what customers earned. */
function RewardsPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  const wallet = c.data?.wallet as { cash?: { currency: string; available: string }[] } | null;
  return (
    <div>
      <PageHead title="Money" />
      <MoneyTabs scope={c.scope} on="rewards" />
      <RewardsDeskView scope={c.scope} live={partner.status === "active"} earnings={wallet?.cash?.find((x) => x.currency === "ngn")?.available ?? "0"} cards={partner.card_float === true} />
    </div>
  );
}
