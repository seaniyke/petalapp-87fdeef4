import { createFileRoute, Navigate } from "@tanstack/react-router";
import { GoLive } from "@/components/quarter/GoLive";
import { useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Go live · Quarter", DESCRIPTION = "Tell Quarter about your business and apply to go live. Nothing to pay until you're approved.";
export const Route = createFileRoute("/dashboard/go-live")({
  head: () => ({ meta: [
    { title: TITLE }, { name: "description", content: DESCRIPTION },
    { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: GoLivePage,
});

/** The go-live application, for a business still in test mode. A live business has nothing to apply for. */
function GoLivePage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  if (partner.status !== "testing") return <Navigate to="/dashboard" search={c.scope} replace />;
  return <GoLive scope={c.scope} business={partner.name} />;
}
