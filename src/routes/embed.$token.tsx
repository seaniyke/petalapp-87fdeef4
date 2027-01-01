import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { PageRecovery } from "@/components/PageRecovery";
import { useEffect, useState, type CSSProperties } from "react";
import type { HostedView } from "@/server/rails/verification.server";
import { getHostedSession } from "@/lib/embed-session.functions";
import { HostedWallet } from "@/components/embed/HostedWallet";
import { BANK_LINKS } from "@/components/bank/kit";
import { DiditCheckScreen } from "@/components/embed/DiditCheckScreen";

const TITLE = "Secure identity check";
const DESCRIPTION = "Confirm your identity securely to continue.";

export const Route = createFileRoute("/embed/$token")({
  head: () => ({
    links: BANK_LINKS,
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  // Didit returns the person here with these two values; they only tell the page to wait for the result.
  validateSearch: (s: Record<string, unknown>): { verificationSessionId?: string; status?: string; tab?: string } => ({
    ...(typeof s["tab"] === "string" && /^[a-z]{2,10}$/.test(s["tab"]) ? { tab: s["tab"] } : {}),
    ...(typeof s["verificationSessionId"] === "string" ? { verificationSessionId: s["verificationSessionId"] } : {}),
    ...(typeof s["status"] === "string" ? { status: s["status"] } : {}),
  }),
  loader: ({ params }) => getHostedSession({ data: { token: params.token } }),
  component: HostedSessionPage,
  errorComponent: HostedSessionError,
  notFoundComponent: () => <Frame title="This link is not valid" body="Go back to the app and start again." />,
});

/** What the person is told to have ready, by what this link's check asks for. */
const INTRO = {
  id: "Have your ID ready. You'll take a photo of it and a short selfie. It takes about two minutes.",
  address: "Have a recent utility bill or bank statement ready, dated within the last three months. You'll upload a photo or PDF of it.",
  both: "Have your ID and a recent utility bill or bank statement ready. You'll take a photo of your ID, a short selfie, and upload the bill.",
} as const;

/** How long the page keeps asking for a result after the person comes back from the check. */
const WAIT_MS = 90_000;

function Frame({ title, body, partner, brand, children }: { title: string; body: string; partner?: string | null; brand?: HostedView["brand"]; children?: React.ReactNode }) {
  const style = brand?.color ? ({ "--primary": brand.color, "--primary-foreground": brand.on_color ?? "#111111", "--ring": brand.color } as CSSProperties) : undefined;
  return (
    <main style={style} className="flex min-h-screen items-center justify-center bg-background px-5 py-10">
      <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-7 text-center shadow-sm">
        {partner ? <div className="mb-6 flex items-center justify-center gap-2.5">
          {brand?.logo ? <img src={brand.logo} alt={`${partner} logo`} className="h-9 w-9 object-contain" /> : null}
          <p className="font-display text-lg font-bold tracking-[-0.03em] text-card-foreground">{partner}</p>
        </div> : null}
        <h1 className="font-display text-xl font-semibold text-card-foreground">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{body}</p>
        {children ? <div className="mt-7 flex flex-col gap-3">{children}</div> : null}
        <p className="mt-8 border-t border-border/60 pt-4 text-[11px] text-muted-foreground">Powered by Quarter</p>
      </section>
    </main>
  );
}

const primary = "inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90";

function HostedSessionError({ error, reset }: ErrorComponentProps) {
  return <PageRecovery error={error} reset={reset} title="We could not load this page" body="Check your connection and try again." />;
}

function HostedSessionPage() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  const { token } = Route.useParams();
  useEffect(() => {
    // If Didit's phone flow returns inside the frame, tell the parent to re-read the session instead of nesting a page.
    if (!search.verificationSessionId || window.parent === window) return;
    window.parent.postMessage({ type: "quarter:identity-returned" }, window.location.origin);
  }, [search.verificationSessionId]);
  const navigate = Route.useNavigate();
  if (page.kind === "wallet") return <HostedWallet token={token} wallet={page.wallet} returned={Boolean(search.verificationSessionId)} tab={search.tab} onTab={(tab) => { void navigate({ to: ".", search: (prev) => ({ ...prev, tab }), replace: true, resetScroll: false }); }} />;
  return <IdentityCheck view={page.view} returned={Boolean(search.verificationSessionId)} />;
}

function IdentityCheck({ view, returned }: { view: HostedView; returned: boolean }) {
  const router = useRouter();
  const [gaveUp, setGaveUp] = useState(false);
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const waiting = (returned || finished) && view.state === "verify";

  useEffect(() => {
    if (!waiting || gaveUp) return;
    const tick = window.setInterval(() => { void router.invalidate(); }, 3000);
    const stop = window.setTimeout(() => setGaveUp(true), WAIT_MS);
    return () => { window.clearInterval(tick); window.clearTimeout(stop); };
  }, [waiting, gaveUp, router]);

  const back = view.return_url ? <a className={primary} href={view.return_url}>Return to {view.partner ?? "the app"}</a> : null;
  const name = view.first_name ? `, ${view.first_name}` : "";

  if (started && view.verify_url) {
    return <DiditCheckScreen
      url={view.verify_url}
      partner={view.partner}
      brand={view.brand}
      onCancel={() => setStarted(false)}
      onComplete={() => { setStarted(false); setFinished(true); void router.invalidate(); }}
    />;
  }

  if (view.state === "verified") return <Frame partner={view.partner} brand={view.brand} title={view.level === 3 ? "You're fully verified" : "You're verified"} body={view.level === 3 ? "Your address has been confirmed. You can go back and carry on." : "Your identity has been confirmed. You can go back and carry on."}>{back}</Frame>;
  if (view.state === "in_review") return <Frame partner={view.partner} brand={view.brand} title="We're reviewing your details" body="Your check is with our team. You'll be told as soon as it's decided; there is nothing more to do now.">{back}</Frame>;
  if (view.state === "declined") return <Frame partner={view.partner} brand={view.brand} title="We couldn't verify you" body="The check did not pass. Go back to the app to try again or get help.">{back}</Frame>;
  if (view.state === "expired") return <Frame title="This link has expired" body="Go back to the app and start again to get a new link." />;
  if (view.state === "unavailable") return <Frame partner={view.partner} brand={view.brand} title="This check can't be continued" body="Go back to the app and start again.">{back}</Frame>;

  if (waiting && !gaveUp) {
    return (
      <Frame partner={view.partner} brand={view.brand} title="Checking your result" body="This usually takes a few seconds. Please keep this page open.">
        <div role="status" aria-label="Checking your result" className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
      </Frame>
    );
  }
  return (
    <Frame
      partner={view.partner} brand={view.brand}
      title={returned ? "Your check isn't finished yet" : view.asks === "address" ? `Confirm your address${name}` : `Verify your identity${name}`}
      body={returned ? "We haven't received a result. You can continue the check where you left off." : INTRO[view.asks]}
    >
      {view.verify_url ? <button type="button" className={primary} onClick={() => { setGaveUp(false); setFinished(false); setStarted(true); }}>{returned ? "Continue the check" : "Start"}</button> : null}
    </Frame>
  );
}
