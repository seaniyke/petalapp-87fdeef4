/** Quarter's own mark and the font every Quarter screen loads. */
export const QUARTER_LINKS = [
  { rel: "icon", type: "image/svg+xml", href: "/quarter-icon.svg" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..900&display=swap" },
];

export function Logo({ tone }: { tone: "ink" | "white" }) {
  return <span className={`q-logo q-logo-${tone}`}><span className="q-logo-mark" aria-hidden="true">Qtr</span><span className="q-logo-word">Quarter</span></span>;
}
