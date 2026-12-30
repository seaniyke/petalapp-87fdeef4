import { createFileRoute, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import { PageRecovery } from "@/components/PageRecovery";
import { getBank } from "@/lib/bank.functions";
import { BankPage } from "@/components/embed/BankPage";
import { BANK_LINKS } from "@/components/bank/kit";

const meta = (name: string | null, thrift = false) => {
  const title = name ? `Your ${name} account` : "Your account";
  const description = name && thrift ? `Open or sign in to your ${name} account: save with your group, pay each round and take your turn.` : name ? `Open or sign in to your ${name} account: send money, pay bills and use cards, crypto and dollars.` : "Sign in to see your balance, send money and buy airtime.";
  return [
    { title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" },
  ];
};

/** A business's bank on Quarter's own address, by its short name. */
export const Route = createFileRoute("/bank/$slug")({
  validateSearch: (s: Record<string, unknown>): { verificationSessionId?: string; tab?: string; view?: "ramp" | "cards" | "wallet" } => ({
    // `view=ramp` is the buy-and-sell page a business links to from its own product: the same bank, sign in and PIN, showing crypto only.
    ...(s["view"] === "ramp" ? { view: "ramp" as const } : {}),
    ...(s["view"] === "cards" ? { view: "cards" as const } : {}),
    ...(s["view"] === "wallet" ? { view: "wallet" as const } : {}),
    ...(typeof s["verificationSessionId"] === "string" ? { verificationSessionId: s["verificationSessionId"] } : {}),
    ...(typeof s["tab"] === "string" && /^[a-z]{2,10}$/.test(s["tab"]) ? { tab: s["tab"] } : {}),
  }),
  loader: async ({ params, location }) => {
    const data = await getBank({ data: { slug: params.slug } });
    // Its app has moved to the business's own domain name: the short link follows it, keeping the screen asked for.
    if ("moved" in data && typeof data.moved === "string") throw redirect({ href: `${data.moved}${location.searchStr}` });
    return data;
  },
  head: ({ loaderData }) => ({ links: BANK_LINKS, meta: meta(loaderData?.site?.name ?? null, loaderData?.site?.lead === "thrift") }),
  component: Page,
  errorComponent: Failed,
  notFoundComponent: () => <BankPage data={{ site: null, wallet: null }} returned={false} />,
});

function Page() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const { slug } = Route.useParams();
  const navigate = Route.useNavigate();
  return <BankPage data={data} slug={slug} returned={Boolean(search.verificationSessionId)} tab={search.tab} {...(search.view === "ramp" || search.view === "wallet" ? { only: "crypto" as const } : search.view === "cards" ? { only: "cards" as const } : {})} onTab={(tab) => { void navigate({ to: ".", search: (prev) => ({ ...prev, tab }), replace: true, resetScroll: false }); }} />;
}

function Failed({ error, reset }: ErrorComponentProps) {
  return <PageRecovery error={error} reset={reset} title="We could not load this page" body="Check your connection and try again." />;
}
