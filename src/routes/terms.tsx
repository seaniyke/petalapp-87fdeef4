import { createFileRoute } from "@tanstack/react-router";
import { QUARTER_LINKS } from "@/components/quarter/brand";
import { LegalPage, TERMS } from "@/components/quarter/Legal";

const TITLE = "Terms of Service | Quarter";
const DESCRIPTION = "The terms for using Quarter, a service of HashIT App Limited.";

export const Route = createFileRoute("/terms")({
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
  return <LegalPage title="Terms of Service" lead="The agreement between you and Quarter, in plain words." sections={TERMS} other={{ to: "/privacy", label: "Privacy Policy" }} />;
}
