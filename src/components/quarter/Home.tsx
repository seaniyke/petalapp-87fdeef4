import { Link } from "@tanstack/react-router";

export const QUARTER_TITLE = "Quarter — your own bank, under your own name";
export const QUARTER_DESCRIPTION = "Give your customers accounts, transfers, bills, cards, crypto and dollars under your brand, on your own web address or inside your app.";

const WAYS = [
  { n: "01", title: "On your own address", body: "Point banking.yourbusiness.com at Quarter and your customers get a full bank with your name and colour. No website or app needed." },
  { n: "02", title: "Inside your app or website", body: "Open the same bank in your phone app or behind a button on your site. Copy the code from your dashboard and paste it in." },
  { n: "03", title: "From your own server", body: "Register customers, move money and listen for alerts with your keys when you want full control of the screens." },
] as const;

const INCLUDED = ["Bank accounts", "Transfers", "Airtime, data, TV and electricity", "Naira and dollar cards", "Crypto", "Dollar accounts", "Identity checks", "Earnings you cash out"] as const;

/** Quarter's front page: what it is and the way in. The full marketing site replaces this later. */
export function QuarterHome() {
  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <header className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-5 sm:px-8">
        <p className="font-display text-lg font-semibold tracking-tight">Quarter</p>
        <nav aria-label="Main" className="flex shrink-0 items-center gap-2">
          <Link to="/dashboard" className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">Sign in</Link>
          <Link to="/dashboard" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">Open dashboard</Link>
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-5 sm:px-8">
        <section className="py-14 sm:py-24">
          <h1 className="max-w-3xl font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">Your own bank, under your own name.</h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">Quarter gives your customers accounts, transfers, bills, cards, crypto and dollars with your brand on every screen. You set your fees and keep what you add.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/dashboard" className="inline-flex h-12 items-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">Register your business</Link>
            <Link to="/dashboard/install" className="inline-flex h-12 items-center rounded-xl border border-border px-6 text-sm font-medium text-foreground transition-colors hover:bg-muted">How to add it to your app</Link>
          </div>
        </section>

        <section aria-labelledby="ways-h" className="border-t border-border py-12 sm:py-16">
          <h2 id="ways-h" className="font-display text-xl font-semibold tracking-tight sm:text-2xl">Three ways to offer it</h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-3">
            {WAYS.map((w) => (
              <li key={w.n}>
                <p className="font-mono text-xs text-muted-foreground">{w.n}</p>
                <h3 className="mt-2 font-display text-base font-semibold">{w.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{w.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="inc-h" className="border-t border-border py-12 sm:py-16">
          <h2 id="inc-h" className="font-display text-xl font-semibold tracking-tight sm:text-2xl">What your customers get</h2>
          <ul className="mt-6 flex flex-wrap gap-2">
            {INCLUDED.map((x) => <li key={x} className="rounded-full border border-border px-4 py-2 text-sm text-foreground">{x}</li>)}
          </ul>
        </section>
      </main>

      <footer className="mx-auto max-w-5xl px-5 py-8 text-sm text-muted-foreground sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
          <p>Quarter</p>
          <Link to="/dashboard" className="font-medium text-foreground underline-offset-4 hover:underline">Business dashboard</Link>
        </div>
      </footer>
    </div>
  );
}
