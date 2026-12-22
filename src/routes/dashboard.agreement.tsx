import { createFileRoute } from "@tanstack/react-router";
import { Agreement } from "@/components/quarter/Agreement";
import { useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Your agreement · Quarter", DESCRIPTION = "Read your Quarter service agreement and sign it on screen. No witness needed.";
export const Route = createFileRoute("/dashboard/agreement")({
  head: () => ({ meta: [
    { title: TITLE }, { name: "description", content: DESCRIPTION },
    { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: AgreementPage,
});

/** Where the approval email's button lands: the agreement itself, ready to read and sign. */
function AgreementPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  return <Agreement scope={c.scope} business={partner.name} />;
}
