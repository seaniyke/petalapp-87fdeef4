/** Quarter's own mark and the font every Quarter screen loads. */
import quarterShare from "@/assets/quarter-share.jpg.asset.json";

/** An actual 1200 × 630 view of Quarter's homepage, not the engine's preview. */
export const QUARTER_SHARE_META = [
  { property: "og:site_name", content: "Quarter" },
  { property: "og:image", content: `https://usequarter.com${quarterShare.url}` },
  { property: "og:image:width", content: "1200" },
  { property: "og:image:height", content: "630" },
  { property: "og:image:type", content: "image/jpeg" },
  { property: "og:image:alt", content: "Quarter. Build or embed financial products." },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:image", content: `https://usequarter.com${quarterShare.url}` },
  { name: "twitter:image:alt", content: "Quarter. Build or embed financial products." },
];

/** Public facts also shown in Quarter's footer; no licence, rating or pricing claims. */
export const QUARTER_SITE_SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": "https://usequarter.com/#organization", name: "Quarter", legalName: "HashIT App Limited", url: "https://usequarter.com/" },
    { "@type": "WebSite", "@id": "https://usequarter.com/#website", name: "Quarter", url: "https://usequarter.com/", publisher: { "@id": "https://usequarter.com/#organization" } },
  ],
};

export const QUARTER_LINKS = [
  { rel: "icon", type: "image/svg+xml", href: "/quarter-icon.svg" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..900&display=swap" },
];

export function Logo({ tone }: { tone: "ink" | "white" }) {
  return <span className={`q-logo q-logo-${tone}`}><span className="q-logo-mark" aria-hidden="true">Qtr</span><span className="q-logo-word">Quarter</span></span>;
}
