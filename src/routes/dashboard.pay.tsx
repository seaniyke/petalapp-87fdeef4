import { createFileRoute } from "@tanstack/react-router";
import { PayInvoice } from "@/components/quarter/PayInvoice";
import { PageHead } from "@/components/quarter/Shell";
import { useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Pay your invoice · Quarter", DESCRIPTION = "Pay your Quarter invoice by bank transfer in one step.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const Route = createFileRoute("/dashboard/pay")({
  head: () => ({ meta: [
    { title: TITLE }, { name: "description", content: DESCRIPTION },
    { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  validateSearch: (s: Record<string, unknown>): { invoice?: string } => {
    const invoice = s["invoice"];
    return typeof invoice === "string" && UUID.test(invoice) ? { invoice } : {};
  },
  component: PayPage,
});

/** Where the invoice email's button lands: the payment itself. */
function PayPage() {
  const c = useQuarterConsole();
  const { invoice } = Route.useSearch();
  if (!c.data?.partner) return null;
  return (
    <div className="space-y-5">
      <PageHead title="Pay your invoice" />
      <PayInvoice scope={c.scope} invoice={invoice} />
    </div>
  );
}
