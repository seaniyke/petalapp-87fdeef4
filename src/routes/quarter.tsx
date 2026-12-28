import { createFileRoute } from "@tanstack/react-router";
import { QUARTER_DESCRIPTION, QUARTER_LINKS, QUARTER_SHARE_META, QUARTER_TITLE, QuarterHome } from "@/components/quarter/Home";

export const Route = createFileRoute("/quarter")({
  head: () => ({
    links: [...QUARTER_LINKS, { rel: "canonical", href: "https://usequarter.com/" }],
    meta: [
      { title: QUARTER_TITLE }, { name: "description", content: QUARTER_DESCRIPTION },
      { property: "og:title", content: QUARTER_TITLE }, { property: "og:description", content: QUARTER_DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:title", content: QUARTER_TITLE }, { name: "twitter:description", content: QUARTER_DESCRIPTION },
      ...QUARTER_SHARE_META,
    ],
  }),
  component: QuarterHome,
});
