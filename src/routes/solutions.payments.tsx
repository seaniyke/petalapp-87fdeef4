import { createFileRoute } from "@tanstack/react-router";
import { MarketingPage } from "@/components/quarter/MarketingPage";
import { marketingHead } from "@/components/quarter/marketing-content";
import { QUARTER_LINKS } from "@/components/quarter/brand";

export const Route = createFileRoute("/solutions/payments")({
  head: () => { const head = marketingHead("payments"); return { ...head, links: [...QUARTER_LINKS, ...head.links] }; },
  component: Page,
});
function Page() { return <MarketingPage pageKey="payments"/>; }
