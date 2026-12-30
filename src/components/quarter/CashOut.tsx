import { WindowPager, useWindow } from "@/components/Pager";
import { LIST_PAGE } from "@/lib/paging";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { quarterBanks, quarterCashOut, quarterOwnerIdStart, quarterOwnerIdState, quarterOwnerNameConfirm, quarterOwnerNameStart, quarterPayoutAccount, quarterPayouts } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { field, naira, primaryBtn, quietBtn, when } from "@/components/quarter/use-console";
import { useProposal } from "@/components/quarter/desk-guide";

export type Settlement = { bank_code: string | null; bank_name: string | null; account_number: string | null; account_name: string | null } | null;
export type Payout = { id: string; amount: string; fee: string; status: string; account_number: string | null; created_at: string };
const STATUS: Record<string, string> = { successful: "Paid", pending: "On its way", failed: "Not sent" };

/** Cash-outs, newest first: the latest few arrive with the screen, earlier ones a page at a time. */
export function Cashouts({ first, total, scope }: { first: Payout[]; total: number | null; scope: { partner?: string } }) {
  const load = useServerFn(quarterPayouts);
  const more = useInfiniteQuery({
    queryKey: ["quarter-payouts", scope.partner ?? null, first[0]?.id ?? null], enabled: false,
    initialPageParam: first.length,
    queryFn: async ({ pageParam }) => { const r = await load({ data: { ...scope, offset: pageParam } }); if (!r.ok) throw new Error("unavailable"); return r.rows; },
    getNextPageParam: (last, pages) => (last.length === 0 ? undefined : first.length + pages.reduce((n, p) => n + p.length, 0)),
  });
  const seen = new Set(first.map((p) => p.id));
  // A cash-out made while reading can shift the pages, so one already shown is never shown twice.
  const rows = [...first, ...(more.data?.pages ?? []).flat().filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))];
  const left = total === null ? !more.data || more.hasNextPage : rows.length < total;
  const shown = useWindow(rows, { hasMore: left && first.length >= LIST_PAGE, fetchMore: () => more.fetchNextPage(), busy: more.isFetching });
  return (
    <>
      <h3 className="text-sm font-semibold text-muted-foreground">Recent</h3>
      <ul className="qd-rows" data-testid="payout-rows">
        {shown.slice.map((p) => (
          <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium text-foreground">{naira(p.amount)} <span className="font-normal text-muted-foreground">to {p.account_number ?? "your account"}</span></p><p className="text-muted-foreground">{when(p.created_at)} · fee {naira(p.fee)}</p></div>
            <p className="shrink-0 text-muted-foreground">{STATUS[p.status] ?? p.status}</p>
          </li>
        ))}
      </ul>
      {more.isError ? <p role="alert" className="mt-2 text-sm text-destructive">Earlier cash-outs could not be loaded. Try again.</p> : null}
      <WindowPager of={shown} label="Cash-out pages" />
    </>
  );
}

/** The account earnings are paid to. Sits inside the cash-out section, which is only shown to a working business. */
export function PayoutAccount({ settlement, scope, admin, ownerName }: { settlement: Settlement; scope: { partner?: string }; admin: boolean; ownerName: string | null }) {
  const queryClient = useQueryClient();
  const loadBanks = useServerFn(quarterBanks);
  const check = useServerFn(quarterPayoutAccount);
  const [editing, setEditing] = useState(false);
  const [bank, setBank] = useState("");
  const [number, setNumber] = useState("");
  const [found, setFound] = useState<{ account_name: string | null; matches: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = editing || !settlement;
  // The assistant may open this form, with the account number the owner gave it; the owner still checks and saves.
  const tell = useProposal(["update_payout_account"], (p) => { setEditing(true); setFound(null); if (p.value && /^\d{10}$/.test(p.value)) setNumber(p.value); });
  const banks = useQuery({ queryKey: ["quarter-banks"], queryFn: () => loadBanks({ data: scope }), enabled: open, staleTime: 3_600_000 });

  async function run(save: boolean) {
    setBusy(true); setError(null);
    try {
      const r = await check({ data: { ...scope, bank_code: bank, account_number: number, save } });
      if (!r.ok) { setError(r.message); setFound(null); if (save) tell("failed", { reason: "refused", nothingMoved: true }); }
      else if (save) { tell("completed", { outcome: "successful" }, { screen: "payout_account" }); toast.success("Payout account saved"); setEditing(false); setFound(null); setNumber(""); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setFound(r.lookup);
    } catch { setError("The bank could not be reached. Try again."); }
    setBusy(false);
  }

  return (
    <div aria-labelledby="acct-h" role="group" className="min-w-0">
      <h3 id="acct-h" className="scroll-mt-32 text-sm font-semibold text-foreground">{settlement && !editing ? "Paid to" : "Your bank account"}</h3>
      {settlement && !editing ? (
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg bg-muted p-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{settlement.account_name ?? "Your account"}</p>
            <p className="text-sm text-muted-foreground">{settlement.bank_name ? `${settlement.bank_name} · ` : ""}{settlement.account_number}</p>
          </div>
          <button type="button" className={`${quietBtn} shrink-0`} onClick={() => setEditing(true)}>Change</button>
        </div>
      ) : (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-muted-foreground">Any Nigerian bank, in your business's name or {ownerName ? <>in <strong className="font-semibold text-foreground">{ownerName}</strong>'s</> : "your own"}.</p>
          <label className="block text-sm text-foreground">Bank
            <select className={`${field} mt-1`} value={bank} onChange={(e) => { setBank(e.target.value); setFound(null); }}>
              <option value="">{banks.isPending ? "Loading banks…" : "Choose a bank"}</option>
              {(banks.data?.banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </label>
          <label className="block text-sm text-foreground">Account number
            <input inputMode="numeric" maxLength={10} value={number} onChange={(e) => { setNumber(e.target.value.replace(/\D/g, "")); setFound(null); }} className={`${field} mt-1`} />
          </label>
          {found ? (
            <p role="status" className="rounded-lg bg-muted p-3 text-sm text-foreground">
              This account belongs to <strong className="font-semibold">{found.account_name}</strong>.{" "}
              {found.matches ? "" : admin ? "The name is different from the business name. As Quarter's owner you can still save it." : ownerName ? `The name isn't your business name or ${ownerName}, so Quarter has to add it for you.` : "That isn't your business name."}
            </p>
          ) : null}
          {!admin && !ownerName ? <OwnerIdStatus scope={scope} /> : null}
          {found && !found.matches && !admin && !ownerName ? <OwnerName scope={scope} onDone={() => setFound(null)} /> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            {found && (found.matches || admin)
              ? <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void run(true); }}>{busy ? "Saving…" : "Save this account"}</button>
              : <button type="button" className={primaryBtn} disabled={busy || !bank || number.length !== 10} onClick={() => { void run(false); }}>{busy ? "Checking…" : "Check account"}</button>}
            {settlement ? <button type="button" className={quietBtn} onClick={() => { setEditing(false); setFound(null); setError(null); }}>Cancel</button> : null}
          </div>
        </div>
      )}
    </div>
  );
}

/** How long the page keeps asking about an ID check by itself after it opens; after that the owner asks. */
const ID_WATCH_MS = 180_000;

/**
 * Where the owner's ID-and-selfie check stands, shown when they come back from it. It asks by itself for a few
 * minutes, and the confirmed name appears on the form above as soon as it is saved.
 */
function OwnerIdStatus({ scope }: { scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const read = useServerFn(quarterOwnerIdState);
  const [since] = useState(() => Date.now());
  const state = useQuery({
    queryKey: ["quarter-owner-id", scope.partner ?? null], queryFn: () => read({ data: scope }), staleTime: 0, retry: false,
    refetchInterval: (q) => (q.state.data?.ok && q.state.data.state === "waiting" && Date.now() - since < ID_WATCH_MS ? 4000 : false),
  });
  const view = state.data?.ok ? state.data.state : "none";
  useEffect(() => { if (view === "confirmed") void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }, [view, queryClient]);
  if (view === "none" || view === "confirmed") return null;
  return (
    <div role="status" data-testid="owner-id-status" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg bg-muted p-3 text-sm text-foreground">
      <p className="min-w-0">
        {view === "waiting" ? "Still checking your ID. It usually takes under a minute."
          : view === "review" ? "We're reviewing your ID. You can save your account once it's confirmed."
          : "Your ID wasn't accepted. Try again, or use your BVN."}
      </p>
      {view === "waiting" ? <button type="button" className={`${quietBtn} shrink-0`} disabled={state.isFetching} onClick={() => { void state.refetch(); }}>{state.isFetching ? "Checking…" : "Check again"}</button> : null}
    </div>
  );
}

const linkBtn = "inline-flex min-h-11 items-center text-left text-sm font-semibold text-foreground underline underline-offset-4";

/**
 * For an account in the owner's own name: their name is confirmed once, and the account can then be saved. There
 * is always a next way: the BVN code, then an ID and a selfie when the code cannot be received, then Quarter.
 */
function OwnerName({ scope, onDone }: { scope: { partner?: string }; onDone: () => void }) {
  const queryClient = useQueryClient();
  const begin = useServerFn(quarterOwnerNameStart), finish = useServerFn(quarterOwnerNameConfirm), beginId = useServerFn(quarterOwnerIdStart);
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState<"bvn" | "id">("bvn");
  const [bvn, setBvn] = useState("");
  const [ref, setRef] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (next: "bvn" | "id") => { setWay(next); setRef(false); setCode(""); setError(null); };

  async function send() {
    setBusy(true); setError(null);
    try {
      const r = await begin({ data: { ...scope, bvn } });
      if (r.ok) { setRef(true); setBvn(""); } else setError(r.message);
    } catch { setError("The bank could not be reached. Try again, or use your ID instead."); }
    setBusy(false);
  }
  async function confirm() {
    if (!ref) return;
    setBusy(true); setError(null);
    try {
      const r = await finish({ data: { ...scope, code } });
      if (r.ok) { toast.success(`Name confirmed: ${r.name}`); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); onDone(); }
      else setError(r.message);
    } catch { setError("The bank could not be reached. Try again, or use your ID instead."); }
    setBusy(false);
  }
  async function withId() {
    setBusy(true); setError(null);
    try {
      const r = await beginId({ data: scope });
      if (r.ok) { window.location.assign(r.url); return; }
      setError(r.message);
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }

  if (!open) return <button type="button" className={quietBtn} onClick={() => setOpen(true)}>It's my own account</button>;
  return (
    <div className="space-y-3 rounded-lg bg-muted p-3" data-testid="owner-name">
      {way === "bvn" ? (
        <>
          <p className="text-sm text-foreground">{ref ? "Enter the code the bank texted you." : "Confirm your name with your BVN. You get a code by text, and we keep only your name."}</p>
          {ref ? (
            <label className="block text-sm text-foreground">Code from the bank
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className={`${field} mt-1`} />
            </label>
          ) : (
            <label className="block text-sm text-foreground">Your BVN
              <input inputMode="numeric" autoComplete="off" maxLength={11} value={bvn} onChange={(e) => setBvn(e.target.value.replace(/\D/g, ""))} className={`${field} mt-1`} />
            </label>
          )}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {ref
            ? <button type="button" className={primaryBtn} disabled={busy || code.length < 4} onClick={() => { void confirm(); }}>{busy ? "Checking…" : "Confirm my name"}</button>
            : <button type="button" className={primaryBtn} disabled={busy || bvn.length !== 11} onClick={() => { void send(); }}>{busy ? "Sending…" : "Send me a code"}</button>}
          <div className="flex flex-wrap gap-x-5">
            {ref ? <button type="button" className={linkBtn} onClick={() => go("bvn")}>Send a new code</button> : null}
            <button type="button" className={linkBtn} onClick={() => go("id")}>{ref ? "No code? Use my ID instead" : "No access to that phone? Use my ID"}</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-foreground">Take a photo of your ID and a quick selfie. We keep only your name.</p>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void withId(); }}>{busy ? "Opening…" : "Continue with my ID"}</button>
          <div><button type="button" className={linkBtn} onClick={() => go("bvn")}>Use my BVN instead</button></div>
        </>
      )}
      <p className="text-sm text-muted-foreground">This check uses a few credits. Stuck? Write to <a className="font-medium text-foreground underline underline-offset-4" href="mailto:hello@usequarter.com?subject=Add%20my%20payout%20account">hello@usequarter.com</a>.</p>
    </div>
  );
}

export function CashOut({ available, fee, settlement, scope }: { available: string; fee: string; settlement: Settlement; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const send = useServerFn(quarterCashOut);
  const [amount, setAmount] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null); // the idempotency key of the cash-out being confirmed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;
  // The assistant may fill in the amount; the owner still presses Cash out and confirms.
  const tell = useProposal(["request_payout"], (p) => { if (p.amount) { setConfirming(null); setError(null); setAmount(p.amount); } });

  async function confirm() {
    if (!confirming) return;
    setBusy(true); setError(null);
    try {
      const r = await send({ data: { ...scope, amount, key: confirming } });
      if (r.ok) { tell("completed", { outcome: r.pending ? "pending" : "successful" }, { amount: Number(amount), fee: Number(fee), currency: "NGN" }); toast.success(r.pending ? "Cash-out sent to the bank" : "Cash-out paid", r.pending ? { description: r.message } : {}); setAmount(""); setConfirming(null); }
      else { tell("failed", { reason: "refused", nothingMoved: true }); setError(r.message); setConfirming(null); }
      await queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
    } catch { setError("We couldn't confirm that. Check your recent cash-outs before trying again."); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
    setBusy(false);
  }

  return (
    <div className="min-w-0">
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-foreground">Amount in naira
            <input inputMode="decimal" placeholder="0.00" value={amount} disabled={Boolean(confirming)} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} className={`${field} mt-1`} />
          </label>
          <p className="text-sm text-muted-foreground">{naira(available)} ready. {naira(fee)} fee each time.</p>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {confirming ? (
            <div className="rounded-lg bg-muted p-3">
              <p className="text-sm text-foreground">Send <strong className="font-semibold">{naira(amount)}</strong> to {settlement?.account_name ?? "your account"} ({settlement?.account_number})?</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void confirm(); }}>{busy ? "Sending…" : "Yes, send it"}</button>
                <button type="button" className={quietBtn} disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
              </div>
            </div>
          ) : <button type="button" className={primaryBtn} disabled={!valid} onClick={() => { setError(null); setConfirming(crypto.randomUUID()); }}>Cash out</button>}
        </div>
    </div>
  );
}
