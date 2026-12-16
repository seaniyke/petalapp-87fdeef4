import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { startHostedUpgrade } from "@/lib/embed-session.functions";
import { bankSignOut, bankStartUpgrade } from "@/lib/bank.functions";
import { WalletActions } from "./WalletActions";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";

const naira = (v: string) => `₦${Number(v).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Lagos time on the server and in the browser alike, so the page renders the same in both. */
const day = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }) : "";
};

const UNLOCKS: Record<string, string> = {
  bank_account: "Bank account", bill_payments: "Bills and airtime", bank_transfer: "Transfers", ngn_card: "Naira card",
  crypto: "Crypto", usd_account: "Dollar account", usd_card: "Dollar card",
};
const NEEDS: Record<string, string> = {
  bvn_or_nin: "your BVN or NIN", id_document_and_selfie: "a photo of your ID and a short selfie", proof_of_address: "a recent utility bill or bank statement",
};
const UPGRADE_ERRORS: Record<string, string> = {
  expired: "This page has expired. Go back to the app and open it again.",
  not_allowed: "Upgrades aren't available from this page. Go back to the app to continue.",
  nothing_to_do: "There's nothing to upgrade right now.",
  in_review: "Your last check is with our team. You'll be told as soon as it's decided.",
  too_many_attempts: "You've started several checks today. Please try again tomorrow.",
  unavailable: "We couldn't start the check. Please try again in a moment.",
};
/** How long the page keeps looking for a result after the person comes back from a check. */
const WAIT_MS = 90_000;

const card = "rounded-2xl border border-border bg-card p-5";
const label = "text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground";

/** `token` is the session link's secret; null when the customer signed in themselves on a business's banking address (`slug` names it on Quarter's own address). */
export function HostedWallet({ token, slug, wallet, returned }: { token: string | null; slug?: string; wallet: Wallet; returned: boolean }) {
  const router = useRouter();
  const start = useServerFn(startHostedUpgrade), startOwn = useServerFn(bankStartUpgrade), signOut = useServerFn(bankSignOut);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);

  const brand = wallet.partner.color;
  const accent = brand ? { backgroundColor: brand, color: wallet.partner.on_color ?? "#ffffff" } : undefined;
  const accentClass = brand ? "" : "bg-primary text-primary-foreground";
  const waiting = returned && wallet.upgrade.state === "in_progress" && !gaveUp;

  // Back from the check: keep looking for the result for a while.
  useEffect(() => {
    if (!waiting) return;
    const tick = window.setInterval(() => { void router.invalidate(); }, 3000);
    const stop = window.setTimeout(() => setGaveUp(true), WAIT_MS);
    return () => { window.clearInterval(tick); window.clearTimeout(stop); };
  }, [waiting, router]);

  // The partner's own Custard AI agent, loaded only in the browser and removed when the page goes.
  const agent = wallet.support?.agent ?? null;
  useEffect(() => {
    if (!agent) return;
    const s = document.createElement("script");
    s.src = `https://custardai.dev/widget.js?agent=${encodeURIComponent(agent)}`;
    s.async = true;
    s.dataset["agent"] = agent;
    document.body.appendChild(s);
    return () => { s.remove(); };
  }, [agent]);

  async function upgrade() {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = token ? await start({ data: { token } }) : await startOwn({ data: slug ? { slug } : {} });
      if (r.url) { window.location.assign(r.url); return; }
      if (r.error) setProblem(UPGRADE_ERRORS[r.error] ?? UPGRADE_ERRORS["unavailable"]!);
      await router.invalidate();
    } catch {
      setProblem("We couldn't start the check. Check your connection and try again.");
    }
    setBusy(false);
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* the number is on screen to copy by hand */ }
  }

  const level = wallet.level;
  const up = wallet.upgrade;
  const button = "inline-flex h-11 w-full items-center justify-center rounded-xl px-5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50";

  return (
    <main className="min-h-screen bg-background px-4 py-6">
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <header className="flex items-center justify-between gap-3 px-1">
          <div className="min-w-0">
            {wallet.partner.name ? <p className={label}>{wallet.partner.name}</p> : null}
            <h1 className="truncate font-display text-xl font-semibold text-foreground">{wallet.first_name ? `Hello, ${wallet.first_name}` : "Your account"}</h1>
          </div>
          {wallet.return_url ? <a href={wallet.return_url} className="shrink-0 rounded-[10px] border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">Back to app</a> : null}
          {wallet.signed_in && !token ? <button type="button" onClick={() => { void signOut().then(() => router.invalidate(), () => router.invalidate()); }} className="shrink-0 rounded-[10px] border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">Sign out</button> : null}
        </header>

        {wallet.account !== undefined ? (
          <section aria-label="Balance" className={`rounded-2xl p-5 ${accentClass}`} style={accent}>
            <p className="text-xs font-medium uppercase tracking-[0.12em] opacity-80">Available balance</p>
            <p className="mt-2 font-display text-3xl font-semibold tabular-nums">{wallet.account ? naira(wallet.account.balance) : wallet.has_bank ? "—" : naira("0")}</p>
            {wallet.account?.account_number ? (
              <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <div className="min-w-0 text-sm">
                  <p className="truncate opacity-80">{wallet.account.bank}{wallet.account.account_name ? ` · ${wallet.account.account_name}` : ""}</p>
                  <p className="mt-0.5 font-medium tabular-nums tracking-wide">{wallet.account.account_number}</p>
                </div>
                <button type="button" onClick={() => { void copy(wallet.account!.account_number!); }} className="shrink-0 rounded-[10px] border border-current/30 px-3 py-1.5 text-xs font-semibold hover:opacity-80">
                  {copied ? "Copied" : "Copy number"}
                </button>
              </div>
            ) : (
              <p className="mt-4 text-sm opacity-90">{!wallet.has_bank ? "Your bank account opens once you add your BVN or NIN in the app." : "Your balance can't be shown right now. Reopen this page to try again."}</p>
            )}
          </section>
        ) : null}

        <WalletActions token={token} wallet={wallet} accent={{ style: accent, className: accentClass }} onUpgrade={() => { void upgrade(); }} />

        {level ? (
          <section aria-label="Account level" className={card}>
            <div className="flex items-baseline justify-between gap-3">
              <p className={label}>Account level</p>
              <p className="text-sm font-semibold text-card-foreground">Level {level.level} · {level.name}</p>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5" role="img" aria-label={`Level ${level.level} of 3`}>
              {[1, 2, 3].map((n) => <span key={n} className={`h-1.5 rounded-full ${n <= level.level ? accentClass || "" : "bg-muted"}`} style={n <= level.level ? accent : undefined} />)}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-muted-foreground">Per transfer</dt><dd className="font-medium tabular-nums text-card-foreground">{level.limits.single_transfer === null ? "No limit" : naira(level.limits.single_transfer)}</dd></div>
              <div><dt className="text-muted-foreground">Per day</dt><dd className="font-medium tabular-nums text-card-foreground">{level.limits.daily_transfer === null ? "No limit" : naira(level.limits.daily_transfer)}</dd></div>
            </dl>
            {level.unlocks.length ? <p className="mt-3 text-sm text-muted-foreground">Includes {level.unlocks.map((u) => UNLOCKS[u] ?? u).join(", ").toLowerCase()}.</p> : null}

            {level.next && up.state !== "top" ? (
              <div className="mt-5 border-t border-border pt-4">
                <p className="text-sm font-medium text-card-foreground">Next: Level {level.next.level} · {level.next.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {up.state === "in_review" ? "Your check is with our team. You'll be told as soon as it's decided."
                    : up.state === "bank_first" ? `Add ${NEEDS["bvn_or_nin"]} in the app to open your bank account.`
                    : waiting ? "Checking your result. This usually takes a few seconds."
                    : `You'll need ${level.next.requires.map((r) => NEEDS[r] ?? r).join(" and ")}. It takes about two minutes.`}
                </p>
                {up.state === "declined" ? <p className="mt-2 text-sm text-destructive">Your last check didn't pass. You can try again.</p> : null}
                {waiting ? <div role="status" aria-label="Checking your result" className="mt-4 h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary" /> : null}
                {!waiting && up.state === "in_progress" && up.verify_url ? <a href={up.verify_url} rel="noreferrer" className={`${button} ${accentClass} mt-4`} style={accent}>Continue your check</a> : null}
                {!waiting && (up.state === "available" || up.state === "declined") ? (
                  <button type="button" disabled={busy} onClick={() => { void upgrade(); }} className={`${button} ${accentClass} mt-4`} style={accent}>{busy ? "Starting…" : `Upgrade to level ${level.next.level}`}</button>
                ) : null}
                {problem ? <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p> : null}
              </div>
            ) : (
              <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">You're on the highest level.</p>
            )}
          </section>
        ) : null}

        {wallet.cards !== undefined ? (
          <section aria-label="Cards" className={card}>
            <p className={label}>Cards</p>
            {wallet.cards.length ? (
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {wallet.cards.map((c, i) => (
                  <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium tabular-nums text-card-foreground">{c.masked_pan ?? "Card"}</p>
                      <p className="text-xs text-muted-foreground">{[c.brand, c.currency.toUpperCase(), c.expiry ? `Expires ${c.expiry}` : null].filter(Boolean).join(" · ")}</p>
                    </div>
                    <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-medium capitalize text-muted-foreground">{c.status}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-muted-foreground">You don't have a card yet.</p>}
          </section>
        ) : null}

        {wallet.activity !== undefined ? (
          <section aria-label="Recent activity" className={card}>
            <p className={label}>Recent activity</p>
            {wallet.activity === null ? <p className="mt-3 text-sm text-muted-foreground">Your activity can't be shown right now.</p>
              : wallet.activity.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nothing yet. Money you receive or send will appear here.</p>
              : (
                <ul className="mt-3 flex flex-col divide-y divide-border">
                  {wallet.activity.map((a, i) => (
                    <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-card-foreground">{a.narration}</p>
                        <p className="text-xs text-muted-foreground">{day(a.at)}</p>
                      </div>
                      <p className={`shrink-0 text-sm font-semibold tabular-nums text-card-foreground`}>{a.direction === "credit" ? "+" : "−"}{naira(a.amount)}</p>
                    </li>
                  ))}
                </ul>
              )}
          </section>
        ) : null}

        {token ? <p className="pb-4 pt-2 text-center text-[11px] text-muted-foreground">Secured by Quarter</p> : <div className="pb-4" />}
      </div>
    </main>
  );
}
