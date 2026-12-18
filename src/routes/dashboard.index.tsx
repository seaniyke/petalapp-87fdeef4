import { createFileRoute, Link } from "@tanstack/react-router";
import { kindName } from "@/lib/quarter-earnings";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Mic, X } from "lucide-react";
import { clearIdea, readIdea } from "@/lib/quarter-idea";
import { quarterBanks, quarterCashOut, quarterOwnerIdStart, quarterOwnerIdState, quarterOwnerNameConfirm, quarterOwnerNameStart, quarterPayoutAccount } from "@/lib/quarter-console.functions";
import { showCredits } from "@/lib/credit-units";
import { toast } from "@/lib/notify";
import { field, heading, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";
import { useDeskTalk, useProposal } from "@/components/quarter/desk-guide";
import { Notes, type Note } from "@/components/quarter/Notes";

export const Route = createFileRoute("/dashboard/")({ component: EarningsPage });

type Cash = { currency: string; earned: string; paid_out: string; pending: string; available: string; withdrawable: boolean };
type Settlement = { bank_code: string | null; bank_name: string | null; account_number: string | null; account_name: string | null } | null;
type Payout = { id: string; amount: string; fee: string; status: string; account_number: string | null; created_at: string };
type Earning = { group: string; currency: string; count: number; earned: string };

const money = (currency: string, v: string) => (currency === "ngn" ? naira(v) : `${v} ${currency.toUpperCase()}`);
const product = (group: string) => kindName(group.split(":")[0] ?? group);
const STATUS: Record<string, string> = { successful: "Paid", pending: "Waiting for the bank", failed: "Not sent" };

function EarningsPage() {
  const c = useQuarterConsole();
  const partner = c.data?.partner;
  if (!partner) return null;
  const wallet = c.data?.wallet as { cash?: Cash[]; settlement_account?: Settlement; payout_fee?: { flat?: string }; credit?: { balance: string; owed: string; credits: string; credits_owed: string } | null } | null;
  const credit = wallet?.credit ?? null;
  const cash = wallet?.cash ?? [];
  const ngn = cash.find((x) => x.currency === "ngn");
  const payouts = (c.data?.payouts ?? []) as Payout[];
  const earnings = (c.data?.earnings ?? []) as Earning[];
  const live = partner.status === "active";
  const insights = (c.data?.insights ?? []) as Note[];
  const settlement = wallet?.settlement_account ?? null;

  return (
    <div className="space-y-6">
      <TalkCard />
      <Notes notes={insights} partnerId={partner.id} scope={c.scope} />
      <section aria-labelledby="cash-h" className="qd-wallet">
        <div className="qd-wallet-top">
          <h2 id="cash-h">Earnings you can cash out</h2>
          <span className="qd-wallet-chip">NGN</span>
        </div>
        <p className="qd-wallet-sum" data-testid="available"><Sum value={ngn?.available ?? 0} /></p>
        <dl className="qd-wallet-pods">
          <div><dt>Earned so far</dt><dd>{naira(ngn?.earned ?? 0)}</dd></div>
          <div><dt>Cashed out</dt><dd>{naira(ngn?.paid_out ?? 0)}</dd></div>
          <div><dt>On its way</dt><dd>{naira(ngn?.pending ?? 0)}</dd></div>
        </dl>
        {live ? <a href={settlement ? "#out-h" : "#acct-h"} className="qd-wallet-go qd-wallet-act">{settlement ? "Cash out" : "Add your bank account"}</a> : null}
        {cash.filter((x) => x.currency !== "ngn" && Number(x.earned) > 0).map((x) => (
          <p key={x.currency} className="qd-wallet-note">Also earned: {money(x.currency, x.earned)}. Only naira can be cashed out for now.</p>
        ))}
      </section>

      {credit ? (
        <section aria-labelledby="credit-h" className={`${panel} grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4`} data-testid="credit">
          <div className="min-w-0">
            <h2 id="credit-h" className="text-sm text-muted-foreground">{Number(credit.owed) > 0 ? "Credit owed" : "Credit"}</h2>
            <p className="font-display text-2xl font-bold tracking-[-0.03em] text-foreground">{showCredits(Number(credit.owed) > 0 ? credit.credits_owed : credit.credits)} <span className="text-sm font-medium tracking-normal text-muted-foreground">credits</span></p>
          </div>
          <Link to="/dashboard/credit" search={c.scope} className={`${quietBtn} shrink-0`}>Add or view</Link>
        </section>
      ) : null}

      {!wallet ? (
        <p className={`${panel} text-sm text-muted-foreground`}>{live ? "Your earnings could not be loaded just now. Refresh to try again." : "Your earnings will appear here."}</p>
      ) : (
        <section aria-labelledby="out-h" className={panel}>
          <h2 id="out-h" className={heading}>Cash out</h2>
          {!live ? <p className="mt-3 text-sm text-muted-foreground">Cash-outs open once Quarter approves this business.</p> : (
            <div className="mt-4 grid gap-6 lg:grid-cols-2">
              <PayoutAccount settlement={settlement} scope={c.scope} admin={c.data?.access.admin ?? false} ownerName={partner.owner_name} />
              {settlement ? <CashOut available={ngn?.available ?? "0"} fee={wallet.payout_fee?.flat ?? "0"} settlement={settlement} scope={c.scope} /> : null}
            </div>
          )}
          <div id="payouts-h" className="scroll-mt-32">
            {payouts.length === 0 ? null : (
              <>
                <h3 className="mt-6 border-t border-border pt-5 text-sm font-semibold text-foreground">Recent</h3>
                <ul className="mt-1 divide-y divide-border">
                  {payouts.map((p) => (
                    <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-sm">
                      <div className="min-w-0"><p className="font-medium text-foreground">{naira(p.amount)} <span className="font-normal text-muted-foreground">to {p.account_number ?? "your account"}</span></p><p className="text-muted-foreground">{when(p.created_at)} · fee {naira(p.fee)}</p></div>
                      <p className="shrink-0 text-muted-foreground">{STATUS[p.status] ?? p.status}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="by-h" className={panel}>
        <h2 id="by-h" className={heading}>Where your earnings come from</h2>
        {earnings.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nothing yet. Your share of each fee shows here as customers use your product.</p> : (
          <ul className="mt-3 divide-y divide-border">
            {earnings.map((e) => (
              <li key={e.group} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3 text-sm">
                <p className="min-w-0 truncate text-foreground">{product(e.group)} <span className="text-muted-foreground">· {e.count} {e.count === 1 ? "payment" : "payments"}</span></p>
                <p className="shrink-0 font-medium text-foreground">{money(e.currency, e.earned)}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-sm"><Link to="/dashboard/earnings" search={c.scope} className="font-medium text-foreground underline underline-offset-4">See every payment and download a statement</Link></p>
        <p className="mt-2 text-sm text-muted-foreground">You keep everything you add on top of Quarter's prices. <Link to="/dashboard/settings" search={c.scope} hash="fee-h" className="font-medium text-foreground underline underline-offset-4">Set your prices</Link></p>
      </section>
    </div>
  );
}

/** A balance set like a wallet: small currency sign, large whole naira, quiet kobo. */
function Sum({ value }: { value: unknown }) {
  const [whole, kobo] = naira(value).slice(1).split(".");
  return <><span className="qd-wallet-sign">₦</span>{whole}<span className="qd-wallet-kobo">.{kobo ?? "00"}</span></>;
}

const FOLD_KEY = "quarter-talk-small";
/** The way in to the assistant: speak, or type. It folds down to one row, and stays the way the owner left it. */
function TalkCard() {
  const { talk, chat } = useDeskTalk();
  // This screen is only drawn in the browser, after sign-in, so the saved choice can be read straight away.
  const [small, setSmall] = useState(() => { try { return typeof window !== "undefined" && window.localStorage.getItem(FOLD_KEY) === "1"; } catch { return false; } });
  const fold = (on: boolean) => { setSmall(on); try { if (on) window.localStorage.setItem(FOLD_KEY, "1"); else window.localStorage.removeItem(FOLD_KEY); } catch { /* private browsing: not remembered */ } };
  // What they typed on the front page before signing up, so the conversation carries on from there.
  const [idea, setIdea] = useState<string | null>(() => (typeof window === "undefined" ? null : readIdea()));
  const forget = () => { clearIdea(); setIdea(null); };
  return (
    <section aria-label="Talk to Quarter" className={small ? "qd-talk qd-talk-small" : "qd-talk"} data-testid="talk-card">
      <button type="button" className="qd-talk-mic" onClick={talk} aria-label="Start talking"><Mic size={small ? 20 : 42} strokeWidth={1.7} aria-hidden="true" /></button>
      <p className="qd-talk-say">{small ? "Talk to Quarter" : "Tap the mic to start talking"}</p>
      {idea && !small ? <div className="qd-talk-idea" data-testid="kept-idea">
        <p><span>You told us</span>{idea}</p>
        <button type="button" className="qd-talk-chat" onClick={() => { chat(idea); forget(); }}>Carry on from here</button>
        <button type="button" className="qd-talk-drop" onClick={forget} aria-label="Forget this"><X size={16} aria-hidden="true" /></button>
      </div> : <button type="button" className="qd-talk-chat" onClick={() => chat()}>{small ? "Chat" : "Prefer to chat?"}</button>}
      <button type="button" className="qd-talk-fold" onClick={() => fold(!small)} aria-expanded={!small} aria-label={small ? "Make the mic bigger" : "Make the mic smaller"}>
        {small ? <ChevronDown size={20} aria-hidden="true" /> : <ChevronUp size={20} aria-hidden="true" />}
      </button>
    </section>
  );
}

/** The account earnings are paid to. Sits inside the cash-out section, which is only shown to a working business. */
function PayoutAccount({ settlement, scope, admin, ownerName }: { settlement: Settlement; scope: { partner?: string }; admin: boolean; ownerName: string | null }) {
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
              {found.matches ? "" : admin ? "The name does not match the business name; as the owner you can still save it." : ownerName ? `The name does not match your business name or ${ownerName}, so Quarter has to register it for you.` : "The name does not match your business name."}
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
        {view === "waiting" ? "Your ID check is not finished yet. If you completed it, the answer usually arrives within a minute."
          : view === "review" ? "Quarter is looking at your ID check. You can save your own account once it is confirmed."
          : "Your ID check was not accepted. You can try again, or use your BVN."}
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
          <p className="text-sm text-foreground">{ref ? "Enter the code the bank texted to the phone on your BVN." : "Confirm your name with your BVN. The bank texts a code to the phone on it, and Quarter keeps only your first and last name."}</p>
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
          <p className="text-sm text-foreground">Take a photo of your ID and a quick selfie. You come back here when it is done, and Quarter keeps only your first and last name.</p>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void withId(); }}>{busy ? "Opening…" : "Continue with my ID"}</button>
          <div><button type="button" className={linkBtn} onClick={() => go("bvn")}>Use my BVN instead</button></div>
        </>
      )}
      <p className="text-sm text-muted-foreground">Taken from your credits once the check is done. Neither way works? Write to <a className="font-medium text-foreground underline underline-offset-4" href="mailto:hello@usequarter.com?subject=Add%20my%20payout%20account">hello@usequarter.com</a> and Quarter adds your account for you.</p>
    </div>
  );
}

function CashOut({ available, fee, settlement, scope }: { available: string; fee: string; settlement: Settlement; scope: { partner?: string } }) {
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
    } catch { setError("We could not confirm what happened. Check Recent below before trying again."); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
    setBusy(false);
  }

  return (
    <div className="min-w-0">
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-foreground">Amount in naira
            <input inputMode="decimal" placeholder="0.00" value={amount} disabled={Boolean(confirming)} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} className={`${field} mt-1`} />
          </label>
          <p className="text-sm text-muted-foreground">{naira(available)} available. Each cash-out costs {naira(fee)}, taken from your earnings.</p>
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
