import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { getBank } from "@/lib/bank.functions";
import { BankPage } from "@/components/embed/BankPage";
import { BANK_LINKS } from "@/components/bank/kit";

const meta = (name: string | null) => {
  const title = name ? `Your ${name} account` : "Your account";
  const description = name ? `Sign in to your ${name} account to see your balance, send money and buy airtime.` : "Sign in to see your balance, send money and buy airtime.";
  return [
    { title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" },
  ];
};

/** A business's bank on its own address: which business is decided by the address the page was opened on. */
export const Route = createFileRoute("/bank/")({
  validateSearch: (s: Record<string, unknown>): { verificationSessionId?: string; tab?: string; view?: "cards" | "wallet" | "ramp" } => ({
    ...(s["view"] === "cards" ? { view: "cards" as const } : {}),
    ...(s["view"] === "wallet" ? { view: "wallet" as const } : {}),
    ...(s["view"] === "ramp" ? { view: "ramp" as const } : {}),
    ...(typeof s["verificationSessionId"] === "string" ? { verificationSessionId: s["verificationSessionId"] } : {}),
    ...(typeof s["tab"] === "string" && /^[a-z]{2,10}$/.test(s["tab"]) ? { tab: s["tab"] } : {}),
  }),
  loader: () => getBank({ data: {} }),
  head: ({ loaderData }) => ({ links: BANK_LINKS, meta: meta(loaderData?.site?.name ?? null) }),
  component: Page,
  errorComponent: Failed,
  notFoundComponent: () => <BankPage data={{ site: null, wallet: null }} returned={false} />,
});

function Page() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return <BankPage data={data} returned={Boolean(search.verificationSessionId)} tab={search.tab} {...(search.view === "cards" ? { only: "cards" as const } : search.view === "wallet" || search.view === "ramp" ? { only: "crypto" as const } : {})} onTab={(tab) => { void navigate({ to: ".", search: (prev) => ({ ...prev, tab }), replace: true, resetScroll: false }); }} />;
}

function Failed({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-xl font-semibold text-foreground">We could not load this page</h1>
        <p className="mt-3 text-sm text-muted-foreground">Check your connection and try again.</p>
        <button type="button" className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground" onClick={() => { void router.invalidate().then(() => reset()); }}>Try again</button>
      </div>
    </main>
  );
}
