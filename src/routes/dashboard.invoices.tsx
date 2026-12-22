import { createFileRoute } from "@tanstack/react-router";
import { Invoices } from "@/components/quarter/Invoices";
import { MoneyTabs, PageHead } from "@/components/quarter/Shell";
import { useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Invoices | Quarter";
const DESCRIPTION = "Your Quarter invoices and receipts, each one ready to download.";

export const Route = createFileRoute("/dashboard/invoices")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: InvoicesPage,
});

function InvoicesPage() {
  const c = useQuarterConsole();
  if (!c.data?.partner) return null;
  return (
    <div>
      <PageHead title="Money" />
      <MoneyTabs scope={c.scope} on="invoices" />
      <Invoices scope={c.scope} />
    </div>
  );
}
