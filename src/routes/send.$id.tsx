import { createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { PageRecovery } from "@/components/PageRecovery";
import { remitPage } from "@/lib/quarter-remit.functions";
import { SendPage } from "@/components/quarter/SendPage";
import { QUARTER_LINKS } from "@/components/quarter/brand";

const meta = (payee: string | null, business: string | null) => {
  const t = payee && business ? `Send money to ${payee} with ${business}` : "Send money home";
  const d = payee && business ? `Send money to ${payee} in Nigeria. Pay in digital dollars by card, bank or wallet, and it is paid out in naira to their bank account.` : "This link is not available.";
  return [
    { title: t }, { name: "description", content: d }, { property: "og:title", content: t }, { property: "og:description", content: d },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" },
  ];
};

/** A money-from-abroad link's own page: anyone with the address can pay it, nobody signs in. */
export const Route = createFileRoute("/send/$id")({
  // `paid` is set on the way back from paying by card or bank; anything else the payment page adds is dropped.
  validateSearch: (s: Record<string, unknown>): { paid?: 1 } => (s["paid"] === 1 || s["paid"] === "1" ? { paid: 1 } : {}),
  loader: ({ params }) => remitPage({ data: { id: params.id.slice(0, 64) } }),
  head: ({ loaderData }) => ({ links: QUARTER_LINKS, meta: meta(loaderData?.page?.payee ?? null, loaderData?.page?.business.name ?? null) }),
  component: Page,
  errorComponent: Failed,
  notFoundComponent: () => <SendPage id="" page={null} />,
});

function Page() {
  const { page } = Route.useLoaderData();
  const { id } = Route.useParams();
  const { paid } = Route.useSearch();
  return <SendPage id={id} page={page} back={paid === 1} />;
}

function Failed({ error, reset }: ErrorComponentProps) {
  return <PageRecovery error={error} reset={reset} body="Nothing was taken. Check your connection and try again." />;
}
