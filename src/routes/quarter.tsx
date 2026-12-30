import { createFileRoute } from "@tanstack/react-router";
import { QUARTER_DESCRIPTION, QUARTER_LINKS, QUARTER_SHARE_META, QUARTER_TITLE, QuarterHome } from "@/components/quarter/Home";

import { QUARTER_SITE_SCHEMA } from "@/components/quarter/brand";

export const Route = createFileRoute("/quarter")({
  head: () => ({
    scripts: [{ type: "application/ld+json", children: JSON.stringify(QUARTER_SITE_SCHEMA) }],
    links: [...QUARTER_LINKS, { rel: "canonical", href: "https://usequarter.com/" }],
    meta: [
      { title: QUARTER_TITLE }, { name: "description", content: QUARTER_DESCRIPTION },
      { property: "og:title", content: QUARTER_TITLE }, { property: "og:description", content: QUARTER_DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://usequarter.com/" },
      { name: "twitter:title", content: QUARTER_TITLE }, { name: "twitter:description", content: QUARTER_DESCRIPTION },
      ...QUARTER_SHARE_META,
    ],
  }),
  component: QuarterHome,
});
