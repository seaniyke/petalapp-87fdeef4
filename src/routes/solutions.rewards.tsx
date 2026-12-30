import { createFileRoute } from "@tanstack/react-router";
import { MarketingPage } from "@/components/quarter/MarketingPage";
import { marketingHead } from "@/components/quarter/marketing-content";
import { QUARTER_LINKS } from "@/components/quarter/brand";

export const Route = createFileRoute("/solutions/rewards")({
  head: () => { const head = marketingHead("rewards"); return { ...head, links: [...QUARTER_LINKS, ...head.links] }; },
  component: Page,
});
function Page() { return <MarketingPage pageKey="rewards"/>; }