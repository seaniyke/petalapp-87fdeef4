import { createFileRoute, Link } from "@tanstack/react-router";
import { QUARTER_DESCRIPTION, QUARTER_LINKS, QUARTER_SHARE_META, QUARTER_TITLE, QuarterHome } from "@/components/quarter/Home";
import { quarterFrontDoor } from "@/lib/quarter-console.functions";

import { QUARTER_SITE_SCHEMA } from "@/components/quarter/brand";

export const Route = createFileRoute("/")({
  // Quarter's own address opens on Quarter; every other address keeps the engine's page.
  loader: async () => { try { return await quarterFrontDoor(); } catch { return { quarter: false }; } },
  head: ({ loaderData }) => loaderData?.quarter ? {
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
  } : {
    meta: [
      { title: "Kimble Engine — software generation API" },
      { name: "description", content: "Kimble Engine is a private software generation service driven over API." },
      { property: "og:title", content: "Kimble Engine — software generation API" },
      { property: "og:description", content: "Private software generation service driven over API." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  },
  component: FrontDoor,
  errorComponent: () => <EngineHome />,
  notFoundComponent: () => <EngineHome />,
});

function FrontDoor() {
  const { quarter } = Route.useLoaderData();
  return quarter ? <QuarterHome /> : <EngineHome />;
}

function EngineHome() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="text-2xl font-semibold text-foreground">Kimble Engine</h1>
        <p className="text-sm text-muted-foreground">
          Private software generation service. Access is by API key only.
        </p>
        <Link
          to="/admin"
          className="inline-flex h-10 items-center rounded-md border border-border px-4 text-sm font-medium text-foreground"
        >
          Operator console
        </Link>
      </div>
    </main>
  );
}
