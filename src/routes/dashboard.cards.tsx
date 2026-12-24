import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { quarterCardDesk, quarterCardFloatAdd, quarterCardFloatCheck } from "@/lib/quarter-console.functions";
import { CopyButton } from "@/components/quarter/console-ui";
import { Empty, MoneyTabs, PageHead } from "@/components/quarter/Shell";
import { field, heading, hint, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

const TITLE = "Cards | Quarter";
const DESCRIPTION = "Your card float on Quarter: what it holds, adding money to it, and the cards it has issued.";

export const Route = createFileRoute("/dashboard/cards")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CardsPage,
});

type Transfer = { id: string; amount: string; status: string; account_number: string | null; account_name: string | null; bank: string; expires_at: string | null };
type CardRow = { id: string; holder: string | null; ending: string | null; brand: string | null; status: string; created_at: string };
const CARD_STATUS: Record<string, string> = { active: "Active", inactive: "Frozen", canceled: "Closed", pending: "Being made" };
const PRESETS = [10_000, 50_000, 200_000] as const;

/** A float business's cards: the float they are paid from, adding money to it, and every card issued. */
function CardsPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  const load = useServerFn(quarterCardDesk);
  const [page, setPage] = useState(1);
  const desk = useQuery({ queryKey: ["quarter-card-desk", c.scope.partner ?? null, page], queryFn: () => load({ data: { ...c.scope, page } }), enabled: Boolean(partner?.card_float) });
  if (!partner) return null;
  const d = desk.data && desk.data.ok ? desk.data : null;
  const cards = (d?.cards ?? []) as CardRow[];
  const pages = d ? Math.max(1, Math.ceil(d.total / d.page_size)) : 1;

  return (
    <div>
      <PageHead title="Money" />
      <MoneyTabs scope={c.scope} on="cards" />
      {!partner.card_float ? <p className={`${panel} text-sm text-muted-foreground`}>Cards paid from a float are not switched on for this business.</p> : (
        <div className="space-y-5">
          <section aria-labelledby="float-h" className={panel}>
            <p className="text-sm font-medium text-muted-foreground">Card float</p>
            <h2 id="float-h" className="mt-1 font-display text-4xl font-bold tracking-[-0.045em] text-foreground" data-testid="float">{desk.isPending ? <span className="text-muted-foreground">…</span> : d ? naira(d.float.available) : "—"}</h2>
            <p className={hint}>{d ? `Each new card takes ${naira(d.float.card_price)} from here. Loading a card moves money from here to that card.` : desk.isPending ? "Loading…" : desk.data && !desk.data.ok ? desk.data.message : "This could not be loaded. Refresh to try again."}</p>
            <div className="mt-6 border-t border-border pt-6"><AddToFloat scope={c.scope} live={partner.status === "active"} /></div>
          </section>

          <section aria-labelledby="cards-h" className={panel}>
            <h2 id="cards-h" className={heading}>Cards{d && d.total ? ` (${d.total})` : ""}</h2>
            {desk.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
              : !d || d.cards === null ? <p role="alert" className="mt-4 text-sm text-destructive">The cards could not be loaded. Refresh to try again.</p>
              : cards.length === 0 ? <Empty title="No cards yet">Cards your app creates show here.</Empty>
              : (
                <>
                  <ul className="qd-rows mt-2">
                    {cards.map((k) => (
                      <li key={k.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">{k.holder ?? "Card"}</p>
                          <p className="mt-0.5 text-sm text-muted-foreground">{k.brand ? `${k.brand} ` : ""}{k.ending ? `ending ${k.ending}` : "number being made"} · {when(k.created_at)}</p>
                        </div>
                        <span className="qd-status shrink-0" data-status={k.status === "active" ? "active" : "testing"}>{CARD_STATUS[k.status] ?? k.status}</span>
                      </li>
                    ))}
                  </ul>
                  {pages > 1 ? (
                    <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                      <button type="button" className={quietBtn} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Back</button>
                      <p className="text-center text-sm text-muted-foreground">Page {page} of {pages}</p>
                      <button type="button" className={quietBtn} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
                    </div>
                  ) : null}
                </>
              )}
          </section>
        </div>
      )}
    </div>
  );
}

/** Adds money to the float by bank transfer: the exact amount and the account each copy with a tap, then it watches for the money by itself. */
function AddToFloat({ scope, live }: { scope: { partner?: string }; live: boolean }) {
  const queryClient = useQueryClient();
  const open = useServerFn(quarterCardFloatAdd), check = useServerFn(quarterCardFloatCheck);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [transfer, setTransfer] = useState<Transfer | null>(null);
  const [sent, setSent] = useState(false);
  const n = Number(amount);
  const waiting = transfer && transfer.status !== "paid" && transfer.status !== "expired" ? transfer.id : null;

  // While a transfer is awaited, the bank is asked again every few seconds; nothing needs refreshing.
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => {
      check({ data: { ...scope, transfer: waiting } }).then((r) => {
        if (!r.ok || !("transfer" in r)) return;
        setTransfer(r.transfer as Transfer);
        if (r.transfer.status === "paid") void queryClient.invalidateQueries({ queryKey: ["quarter-card-desk"] });
      }, () => undefined);
    }, 5000);
    return () => window.clearInterval(t);
  }, [waiting, check, scope, queryClient]);

  async function start(e: FormEvent) {
    e.preventDefault();
    if (busy || !(n >= 1000)) return;
    setBusy(true); setError(null);
    try {
      const r = await open({ data: { ...scope, amount: Math.floor(n) } });
      if (r.ok && "transfer" in r) { setTransfer(r.transfer as Transfer); setSent(false); } else setError(r.message);
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }
  const again = () => { setTransfer(null); setAmount(""); setSent(false); setError(null); };

  if (transfer?.status === "paid") {
    return (
      <div role="status" className="flex flex-col items-start gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-foreground text-background motion-safe:animate-[qb-pop_.5s_ease-out_both]"><Check size={24} aria-hidden="true" /></span>
        <p className="font-display text-xl font-semibold text-foreground">{naira(transfer.amount)} received</p>
        <p className="text-sm text-muted-foreground">It's in your float now.</p>
        <button type="button" className={quietBtn} onClick={again}>Add more</button>
      </div>
    );
  }
  if (transfer) {
    const ended = transfer.status === "expired";
    return (
      <div className="space-y-4" data-testid="float-transfer">
        <h3 className={heading}>{ended ? "This account has closed" : sent ? "Waiting for your transfer" : "Send this exact amount"}</h3>
        {ended ? <p className="text-sm text-muted-foreground">No money arrived in time. Start again for a new account.</p> : (
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-muted p-4">
              <dt className="text-sm text-muted-foreground">Amount</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground">{naira(transfer.amount)}</dd>
              <CopyButton text={String(Math.round(Number(transfer.amount)))} label="Copy amount" className="mt-2 inline-flex items-center text-sm font-semibold text-foreground" />
            </div>
            <div className="rounded-2xl bg-muted p-4">
              <dt className="text-sm text-muted-foreground">{transfer.bank}{transfer.account_name ? ` · ${transfer.account_name}` : ""}</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground">{transfer.account_number}</dd>
              <CopyButton text={transfer.account_number ?? ""} label="Copy account" className="mt-2 inline-flex items-center text-sm font-semibold text-foreground" />
            </div>
          </dl>
        )}
        {!ended && sent ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-foreground motion-safe:animate-pulse" />Checking with the bank. This updates by itself.</p> : null}
        {!ended && !sent ? <p className="text-sm text-muted-foreground">Open until {when(transfer.expires_at)}. A different amount will not be added.</p> : null}
        <div className="flex flex-wrap gap-2">
          {!ended && !sent ? <button type="button" className={primaryBtn} onClick={() => setSent(true)}>I've sent the money</button> : null}
          <button type="button" className={quietBtn} onClick={again}>{ended ? "Start again" : "Cancel"}</button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { void start(e); }} className="space-y-4">
      <h3 className={heading}>Add money</h3>
      {!live ? <p className="text-sm text-muted-foreground">Opens once Quarter approves your business.</p> : (
        <>
          <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <button key={p} type="button" className={quietBtn} aria-pressed={n === p} onClick={() => setAmount(String(p))}>{naira(p).replace(".00", "")}</button>)}</div>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Or type an amount (₦)</span>
            <input className={field} inputMode="numeric" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 8))} />
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="submit" className={primaryBtn} disabled={busy || !(n >= 1000)}>{busy ? "Opening…" : "Pay by bank transfer"}</button>
          <p className="text-sm text-muted-foreground">₦1,000 or more, in whole naira.</p>
        </>
      )}
    </form>
  );
}
