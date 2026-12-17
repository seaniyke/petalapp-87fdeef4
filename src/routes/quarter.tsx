import { createFileRoute } from "@tanstack/react-router";
import { QUARTER_DESCRIPTION, QUARTER_TITLE, QuarterHome } from "@/components/quarter/Home";

export const Route = createFileRoute("/quarter")({
  head: () => ({
    links: [{ rel: "icon", type: "image/svg+xml", href: "/quarter-icon.svg" }],
    meta: [
      { title: QUARTER_TITLE }, { name: "description", content: QUARTER_DESCRIPTION },
      { property: "og:title", content: QUARTER_TITLE }, { property: "og:description", content: QUARTER_DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QuarterHome,
});
