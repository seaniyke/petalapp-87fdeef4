import { PagedList } from "@/components/Pager";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { quarterOwnerAutopilot, quarterOwnerSale, quarterOwnerTreasury } from "@/lib/quarter-console.functions";
import { CopyButton, Toggle } from "./console-ui";
import { Empty } from "./Shell";
import { heading, hint, naira, panel, primaryBtn, quietBtn, when } from "./use-console";

type Sale = { id: string; coin: string; coins: string; naira: string; stage: string; waiting_on: string | null; minutes_waiting: number; overdue: boolean; created_at: string | null };
type Desk = {
  cardReturns: { id: string; business: string; amount: string; state: "processing" | "needs_you"; created_at: string | null }[] | null;
  cards: { account_number: string | null; account_name: string | null; bank: string; bank_balance: string | null; card_balance: string | null } | null;
  sales: { waiting: number; naira_owed: string; main_balance: string | null; naira_short: string | null; coins_to_convert: Record<string, string>; data: Sale[] } | null;
  buys: { waiting: number; overdue: number; coins_owed: Record<string, string> } | null;
  autopilot: { on: boolean; note: string | null; crypto_naira: string | null; unclear: number; moves: Move[] } | null;
};
type Move = { id: string; kind: "swap" | "topup"; coin: string | null; coins: string | null; naira: string; fee: string; state: "claimed" | "sent" | "done" | "failed" | "unclear"; created_at: string | null };
const MOVE: Record<Move["state"], string> = { claimed: "Starting", sent: "On its way", done: "Done", failed: "Didn't happen", unclear: "Needs you" };
const NOTE: Record<string, string> = {
  topup_unconfirmed: "A top-up is still being confirmed. No other top-up will be sent until it is confirmed or you resolve it below.",
  waiting_for_price: "Some coins are waiting for a better price before they are swapped. You can swap them yourself any time.",
  crypto_account_short: "The crypto account doesn't hold enough naira to top up yet.",
  crypto_account_unreadable: "The crypto account couldn't be read on the last check.",
  main_account_not_found: "The crypto account couldn't find the main bank account, so nothing was moved.",
  main_account_name_differs: "The main bank account's name didn't match on the crypto account, so nothing was moved.",
  payout_refused: "The crypto account refused the last top-up. Nothing left it.",
};
type Action = "taken" | "not_taken" | "paid" | "retry";
const WAITING: Record<string, string> = { naira: "Waiting for naira", bank: "The bank will be tried again", confirmation: "Waiting for a clear answer", owner: "Needs you" };
const WHERE: Record<string, string> = { opened: "Just placed", taking: "Moving the coins", taken: "Coins in, naira owed", paying: "Paying the bank" };
const amount = (v: string | null) => (v === null ? "Can't be read right now" : naira(v));
const coins = (m: Record<string, string> | undefined) => Object.entries(m ?? {}).filter(([, v]) => Number(v) > 0).map(([c, v]) => `${Number(v).toLocaleString("en-US", { maximumFractionDigits: 8 })} ${c.toUpperCase()}`).join(", ");

/** Quarter's owner's money desk: the account that backs every card payment, and crypto sold for naira that is still to be paid. */
export function Treasury() {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterOwnerTreasury), act = useServerFn(quarterOwnerSale), pilot = useServerFn(quarterOwnerAutopilot);
  const desk = useQuery({ queryKey: ["quarter-treasury"], queryFn: () => load(), refetchInterval: 30_000 });
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const d = desk.data && desk.data.ok ? (desk.data as unknown as Desk) : null;

  async function run(action: Action | "settle", sale?: string) {
    if (busy) return;
    setBusy(sale ?? "all"); setError(null);
    try {
      const r = await act({ data: { action, ...(sale ? { sale } : {}) } });
      if (!r.ok) setError(r.message);
      await queryClient.invalidateQueries({ queryKey: ["quarter-treasury"] });
    } catch { setError("That could not be done. Try again."); }
    setBusy(null);
  }

  async function steer(input: { on: boolean } | { move: string; happened: boolean }) {
    if (busy) return;
    setBusy("pilot"); setError(null);
    try {
      const r = await pilot({ data: input });
      if (!r.ok) setError(r.message);
      await queryClient.invalidateQueries({ queryKey: ["quarter-treasury"] });
    } catch { setError("That could not be done. Try again."); }
    setBusy(null);
  }

  if (desk.isPending) return <section className={panel}><p role="status" className="text-sm text-muted-foreground">Loading…</p></section>;
  if (!d) return <section className={panel}><p role="alert" className="text-sm text-destructive">This could not be loaded. Refresh to try again.</p></section>;
  const short = d.sales?.naira_short && Number(d.sales.naira_short) > 0 ? d.sales.naira_short : null;
  const toConvert = coins(d.sales?.coins_to_convert), owedCoins = coins(d.buys?.coins_owed);

  return (
    <div className="space-y-5" data-testid="treasury">
      <section aria-labelledby="cards-acct-h" className={panel}>
        <h2 id="cards-acct-h" className={heading}>Cards account</h2>
        <p className={hint}>Every card payment is paid from here. Keep it funded.</p>
        {d.cards ? (
          <dl className="mt-5 grid gap-5 sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">Account number</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">{d.cards.account_number ?? "Not set"}</dd>
              <p className="mt-1 text-sm text-muted-foreground">{d.cards.bank}{d.cards.account_name ? ` · ${d.cards.account_name}` : ""}</p>
              {d.cards.account_number ? <CopyButton text={d.cards.account_number} label="Copy number" className="mt-2 inline-flex items-center text-sm font-semibold text-foreground" /> : null}
            </div>
            <div><dt className="text-sm text-muted-foreground">At the bank</dt><dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">{amount(d.cards.bank_balance)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Ready for cards</dt><dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">{amount(d.cards.card_balance)}</dd></div>
          </dl>
        ) : <Empty title="The cards account can't be read right now">Refresh in a moment.</Empty>}
      </section>

      <section aria-labelledby="card-returns-h" className={panel}>
        <h2 id="card-returns-h" className={heading}>Card cash returns</h2>
        <p className={hint}>Withdrawn money returns to the main account automatically. The business gets its float back only after the bank confirms.</p>
        {d.cardReturns === null ? <p role="alert" className="mt-4 text-sm text-destructive">Returns could not be read. Refresh to try again.</p> : d.cardReturns?.length ? (
          <PagedList className="qd-rows mt-3">{d.cardReturns.map((r) => <li key={r.id} className="py-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><p className="font-semibold">{naira(r.amount)}</p><span className="qd-status" data-status={r.state === "needs_you" ? "suspended" : "testing"}>{r.state === "needs_you" ? "Needs you" : "Being processed"}</span></div>
            <p className="mt-1 text-sm text-muted-foreground">{when(r.created_at)}</p>
            <CopyButton text={r.id} label="Copy return reference" className="mt-2 inline-flex text-sm font-semibold" />
            {r.state === "needs_you" ? <p className="mt-2 text-sm">The bank did not complete this return. Check this reference with the bank before moving any money yourself.</p> : null}
          </li>)}</PagedList>
        ) : <p className="mt-4 text-sm text-muted-foreground">No card cash returns waiting.</p>}
      </section>

      {d.autopilot ? (
        <section aria-labelledby="pilot-h" className={panel} data-testid="autopilot">
          <h2 id="pilot-h" className={heading}>Autopilot</h2>
          <div className="mt-2 border-t border-border">
            <Toggle label="Swap sold coins and top up by itself" hint="Coins from a sale are swapped to naira. When the main account is short, the naira is moved across." checked={d.autopilot.on} onChange={(on) => { void steer({ on }); }} />
          </div>
          <dl className="mt-3 grid gap-5 sm:grid-cols-3">
            <div><dt className="text-sm text-muted-foreground">Naira in the crypto account</dt><dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">{amount(d.autopilot.crypto_naira)}</dd></div>
          </dl>
          {d.autopilot.on && d.autopilot.note && NOTE[d.autopilot.note] ? <p className="mt-4 text-sm text-foreground">{NOTE[d.autopilot.note]}</p> : null}
          {d.autopilot.moves.length ? (
            <PagedList className="qd-rows mt-3">
              {d.autopilot.moves.map((m) => (
                <li key={m.id} className="py-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                    <p className="min-w-0 font-semibold text-foreground">{m.kind === "swap" ? <>{Number(m.coins ?? 0).toLocaleString("en-US", { maximumFractionDigits: 8 })} {(m.coin ?? "").toUpperCase()} <span className="font-normal text-muted-foreground">swapped for {naira(m.naira)}</span></> : <>{naira(m.naira)} <span className="font-normal text-muted-foreground">to the main account</span></>}</p>
                    <span className="qd-status" data-status={m.state === "unclear" ? "suspended" : m.state === "done" ? "active" : "testing"}>{MOVE[m.state]}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{when(m.created_at)}{Number(m.fee) > 0 ? ` · ${naira(m.fee)} charge` : ""}</p>
                  {m.state === "unclear" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={primaryBtn} disabled={busy !== null} onClick={() => { void steer({ move: m.id, happened: true }); }}>It happened</button>
                      <button type="button" className={quietBtn} disabled={busy !== null} onClick={() => { void steer({ move: m.id, happened: false }); }}>It didn't happen</button>
                    </div>
                  ) : null}
                </li>
              ))}
            </PagedList>
          ) : <p className={`${hint} mt-4`}>Nothing yet. It starts with the next sale.</p>}
        </section>
      ) : null}

      <section aria-labelledby="sales-h" className={panel}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 id="sales-h" className={heading}>Crypto to pay out</h2>
            <p className={hint}>Customers see these as being processed. Each is paid by itself once the naira is in.</p>
          </div>
          <button type="button" className={`${quietBtn} shrink-0 gap-2`} disabled={busy !== null} onClick={() => { void run("settle"); }}><RefreshCw size={16} aria-hidden="true" className={busy === "all" ? "motion-safe:animate-spin" : ""} />Pay now</button>
        </div>
        {d.sales ? (
          <>
            <dl className="mt-5 grid gap-5 sm:grid-cols-3">
              <div><dt className="text-sm text-muted-foreground">Naira owed</dt><dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">{naira(d.sales.naira_owed)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">In the main account</dt><dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">{amount(d.sales.main_balance)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Still needed</dt><dd className={`mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight ${short ? "text-destructive" : "text-foreground"}`}>{short ? naira(short) : "Nothing"}</dd></div>
            </dl>
            {toConvert ? <p className="mt-4 text-sm text-foreground">Coins to turn into naira: <strong>{toConvert}</strong></p> : null}
            {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
            {d.sales.data.length === 0 ? <Empty title="Nothing is waiting">Every sale has been paid.</Empty> : (
              <PagedList className="qd-rows mt-3">
                {d.sales.data.map((s) => {
                  const stuck = s.waiting_on === "owner" || (s.waiting_on === "confirmation" && s.minutes_waiting >= 15);
                  return (
                    <li key={s.id} className="py-4">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                        <p className="min-w-0 font-semibold text-foreground">{naira(s.naira)} <span className="font-normal text-muted-foreground">for {Number(s.coins).toLocaleString("en-US", { maximumFractionDigits: 8 })} {s.coin.toUpperCase()}</span></p>
                        <span className="qd-status" data-status={stuck ? "suspended" : "testing"}>{WAITING[s.waiting_on ?? ""] ?? "In progress"}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{WHERE[s.stage] ?? s.stage} · {when(s.created_at)}</p>
                      {stuck && (s.stage === "paying" || s.stage === "taking" || s.stage === "opened") ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {s.stage === "paying" ? <>
                            <button type="button" className={primaryBtn} disabled={busy !== null} onClick={() => { void run("paid", s.id); }}>The bank paid it</button>
                            <button type="button" className={quietBtn} disabled={busy !== null} onClick={() => { void run("retry", s.id); }}>It wasn't paid, send again</button>
                          </> : <>
                            <button type="button" className={primaryBtn} disabled={busy !== null} onClick={() => { void run("taken", s.id); }}>The coins arrived</button>
                            <button type="button" className={quietBtn} disabled={busy !== null} onClick={() => { void run("not_taken", s.id); }}>No coins moved, end it</button>
                          </>}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </PagedList>
            )}
          </>
        ) : <Empty title="This can't be read right now">Refresh in a moment.</Empty>}
      </section>

      {d.buys && d.buys.waiting > 0 ? (
        <section aria-labelledby="buys-h" className={panel}>
          <h2 id="buys-h" className={heading}>Crypto to hand over</h2>
          <p className={hint}>{d.buys.waiting} paid order{d.buys.waiting === 1 ? "" : "s"} waiting for coins{owedCoins ? `: ${owedCoins}` : ""}. They complete by themselves once the coins are in.</p>
        </section>
      ) : null}
    </div>
  );
}
