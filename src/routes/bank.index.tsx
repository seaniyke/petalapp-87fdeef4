import { createFileRoute, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import { PageRecovery } from "@/components/PageRecovery";
import { appEnter, appProposal, getBank } from "@/lib/bank.functions";
import { Approve, DoorRefused, PracticeEnter } from "@/components/bank/AppDoor";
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
  validateSearch: (s: Record<string, unknown>): { verificationSessionId?: string; tab?: string; enter?: string; c?: string; approve?: string; view?: "cards" | "wallet" | "ramp" } => ({
    ...(s["view"] === "cards" ? { view: "cards" as const } : {}),
    ...(s["view"] === "wallet" ? { view: "wallet" as const } : {}),
    ...(s["view"] === "ramp" ? { view: "ramp" as const } : {}),
    ...(typeof s["verificationSessionId"] === "string" ? { verificationSessionId: s["verificationSessionId"] } : {}),
    ...(typeof s["tab"] === "string" && /^[a-z]{2,10}$/.test(s["tab"]) ? { tab: s["tab"] } : {}),
    // A business's own built app sends its visitor here to sign in (`enter`, with the app's own challenge) or to approve a change (`approve`).
    ...(typeof s["enter"] === "string" && s["enter"].length <= 600 && typeof s["c"] === "string" && /^[a-f0-9]{64}$/.test(s["c"]) ? { enter: s["enter"], c: s["c"] } : {}),
    ...(typeof s["approve"] === "string" && /^qp_[A-Za-z0-9]{40}$/.test(s["approve"]) ? { approve: s["approve"] } : {}),
  }),
  loaderDeps: ({ search }) => ({ enter: search.enter, c: search.c, approve: search.approve }),
  loader: async ({ deps }) => ({ ...(await getBank({ data: {} })), door: await doorFor(deps, undefined) }),
  head: ({ loaderData }) => ({ links: BANK_LINKS, meta: meta(loaderData?.site?.name ?? null) }),
  component: Page,
  errorComponent: Failed,
  notFoundComponent: () => <BankPage data={{ site: null, wallet: null }} returned={false} />,
});

type DoorAsk = { enter?: string | undefined; c?: string | undefined; approve?: string | undefined };
/** What a built app's visitor came here for: the way back once signed in, or the change waiting for their approval. */
async function doorFor(ask: DoorAsk, slug: string | undefined) {
  const scope = slug ? { slug } : {};
  if (ask.enter && ask.c) {
    const r = await appEnter({ data: { ...scope, return: ask.enter, c: ask.c } });
    if (r.kind === "go") throw redirect({ href: r.url });
    return { kind: "enter" as const, state: r.kind, returnUrl: ask.enter, challenge: ask.c };
  }
  if (ask.approve) return { kind: "approve" as const, token: ask.approve, view: await appProposal({ data: { ...scope, token: ask.approve } }) };
  return null;
}

function Page() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const door = data.door;
  if (door && data.site) {
    if (door.kind === "enter" && door.state === "refused") return <DoorRefused site={data.site} />;
    if (door.kind === "enter" && door.state === "practice") return <PracticeEnter site={data.site} returnUrl={door.returnUrl} challenge={door.challenge} />;
    if (door.kind === "approve" && door.view.state !== "sign_in") return <Approve key={door.token} site={data.site} token={door.token} view={door.view} />;
  }
  return <BankPage data={data} returned={Boolean(search.verificationSessionId)} tab={search.tab} {...(search.view === "cards" ? { only: "cards" as const } : search.view === "wallet" || search.view === "ramp" ? { only: "crypto" as const } : {})} onTab={(tab) => { void navigate({ to: ".", search: (prev) => ({ ...prev, tab }), replace: true, resetScroll: false }); }} />;
}

function Failed({ error, reset }: ErrorComponentProps) {
  return <PageRecovery error={error} reset={reset} title="We could not load this page" body="Check your connection and try again." />;
}
