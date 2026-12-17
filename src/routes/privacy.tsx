import { createFileRoute } from "@tanstack/react-router";
import { QUARTER_LINKS } from "@/components/quarter/brand";
import { LegalPage, PRIVACY } from "@/components/quarter/Legal";

const TITLE = "Privacy Policy | Quarter";
const DESCRIPTION = "How Quarter, a service of HashIT App Limited, collects, uses and protects personal information.";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    links: QUARTER_LINKS,
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return <LegalPage title="Privacy Policy" lead="What we collect, why, who sees it, and the choices you have." sections={PRIVACY} other={{ to: "/terms", label: "Terms of Service" }} />;
}
