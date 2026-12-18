import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/quarter-unsubscribe")({
  head: () => ({
    meta: [
      { title: "Quarter email preferences" }, { name: "description", content: "Opt out of Quarter product updates for partners." },
      { property: "og:title", content: "Quarter email preferences" }, { property: "og:description", content: "Opt out of Quarter product updates for partners." },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({ token: typeof search["token"] === "string" ? search["token"] : "" }),
  component: QuarterUnsubscribe,
});

type Phase = "loading" | "ready" | "already" | "invalid" | "busy" | "done" | "error";

function QuarterUnsubscribe() {
  const { token } = Route.useSearch();
  const [phase, setPhase] = useState<Phase>("loading");
  useEffect(() => {
    if (!token) { setPhase("invalid"); return; }
    void fetch(`/api/public/email/quarter-unsubscribe?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) { setPhase("invalid"); return; }
        const data = await response.json() as { alreadyUnsubscribed?: boolean };
        setPhase(data.alreadyUnsubscribed ? "already" : "ready");
      })
      .catch(() => setPhase("error"));
  }, [token]);

  async function confirm() {
    setPhase("busy");
    const response = await fetch("/api/public/email/quarter-unsubscribe", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
    }).catch(() => null);
    setPhase(response?.ok ? "done" : "error");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm">
        <p className="text-sm font-bold text-foreground">Qtr · Quarter</p>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-foreground">Product-update emails</h1>
        {phase === "loading" || phase === "busy" ? <p role="status" className="mt-4 text-sm text-muted-foreground">{phase === "busy" ? "Saving your preference…" : "Checking your link…"}</p> : null}
        {phase === "ready" ? <>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">Stop Quarter product updates and partner news. Your sign-in, password and essential account emails will still arrive.</p>
          <button type="button" onClick={() => { void confirm(); }} className="mt-6 min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Unsubscribe</button>
        </> : null}
        {phase === "done" || phase === "already" ? <p role="status" className="mt-4 text-sm leading-6 text-foreground">You are unsubscribed from Quarter product updates. Essential account emails are unaffected.</p> : null}
        {phase === "invalid" ? <p role="alert" className="mt-4 text-sm text-destructive">This unsubscribe link is not valid. Open the link from a recent Quarter product update.</p> : null}
        {phase === "error" ? <>
          <p role="alert" className="mt-4 text-sm text-destructive">Your preference could not be saved. Check your connection and try again.</p>
          <button type="button" onClick={() => { void confirm(); }} className="mt-5 min-h-11 rounded-lg border border-border px-4 text-sm font-semibold text-foreground">Try again</button>
        </> : null}
        <Link to="/quarter" className="mt-7 inline-block text-sm font-medium text-foreground underline underline-offset-4">Back to Quarter</Link>
      </section>
    </main>
  );
}
