import { createFileRoute } from "@tanstack/react-router";
import { ConnectScreen, CONNECT_TABS, type ConnectTab } from "@/components/quarter/Connect";
import { MoneyTabs, PageHead } from "@/components/quarter/Shell";
import { useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Get paid | Quarter";
const DESCRIPTION = "Payment links and Quarter Connect: collect a payment, share it with your sellers, hold it, pay it out or send it back.";

export const Route = createFileRoute("/dashboard/connect")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { partner?: string; tab?: ConnectTab } => ({
    ...(typeof s["partner"] === "string" ? { partner: s["partner"] } : {}),
    ...(typeof s["tab"] === "string" && (CONNECT_TABS as readonly string[]).includes(s["tab"]) ? { tab: s["tab"] as ConnectTab } : {}),
  }),
  component: Page,
});

function Page() {
  const c = useQuarterConsole();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!c.data?.partner) return null;
  return (
    <div>
      <PageHead title="Money" />
      <MoneyTabs scope={c.scope} on="connect" />
      <ConnectScreen scope={c.scope} tab={tab ?? "links"} onTab={(t) => { void navigate({ to: ".", search: (prev) => ({ ...prev, tab: t }), replace: true }); }} />
    </div>
  );
}
