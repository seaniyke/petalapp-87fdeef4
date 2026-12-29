import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { quarterRewards, quarterRewardsDo } from "@/lib/quarter-console.functions";
import {
  GROUP_LABEL, MAX_BOOST, MAX_FLAT_NGN, MAX_PERCENT, MODE_LABEL, REWARD_GROUPS, REWARD_MODES, cashbackFor, depositSplit,
  type Program, type PublicFunding, type RewardGroup, type RewardMode, type RewardsDesk,
} from "@/lib/quarter-rewards";
import { CopyButton, Toggle } from "@/components/quarter/console-ui";
import { field, heading, hint, label, naira, panel, primaryBtn, quietBtn, when } from "@/components/quarter/use-console";

type Scope = { partner?: string };
type RuleDraft = { mode: RewardMode; value: string };
type Draft = {
  enabled: boolean; cashback: boolean; rules: Record<RewardGroup, RuleDraft>; perPayment: string; perMonth: string; boost: string;
  invites: boolean; referrer: string; friend: string; minPayment: string; holdHours: string; minRedeem: string;
};
const money = (v: string) => v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 10);
const whole = (v: string | null | undefined) => (v ? String(Number(v)) : "");
const draftOf = (p: Program): Draft => ({
  enabled: p.enabled, cashback: p.cashback.on,
  rules: Object.fromEntries(REWARD_GROUPS.map((g) => [g, { mode: p.cashback.rules[g]?.mode ?? "off", value: p.cashback.rules[g]?.value ? String(p.cashback.rules[g]!.value) : "" }])) as Record<RewardGroup, RuleDraft>,
  perPayment: whole(p.cashback.max_per_payment), perMonth: whole(p.cashback.monthly_cap), boost: String(p.cashback.first_boost ?? 1),
  invites: p.referral.on, referrer: whole(p.referral.referrer), friend: whole(p.referral.friend), minPayment: whole(p.referral.min_payment), holdHours: String(p.referral.hold_hours ?? 24), minRedeem: whole(p.min_redeem),
});
const amount = (v: string, fallback: string | null) => (/^\d{1,9}(\.\d{1,2})?$/.test(v) && Number(v) > 0 ? v : fallback);
/** The programme a draft saves, keeping the settings this screen does not show exactly as they were. */
function programOf(d: Draft, was: Program) {
  const top = (m: RewardMode) => (m === "flat" ? MAX_FLAT_NGN : m === "share" ? 100 : MAX_PERCENT);
  return {
    enabled: d.enabled,
    cashback: {
      ...was.cashback, on: d.cashback,
      rules: Object.fromEntries(REWARD_GROUPS.map((g) => { const r = d.rules[g], v = Math.min(top(r.mode), Math.max(0, Number(r.value) || 0)); return [g, { mode: v > 0 ? r.mode : "off", value: r.mode === "off" ? 0 : v }]; })),
      max_per_payment: amount(d.perPayment, null), monthly_cap: amount(d.perMonth, null), first_boost: Math.min(MAX_BOOST, Math.max(1, Number(d.boost) || 1)),
    },
    referral: { ...was.referral, on: d.invites, referrer: amount(d.referrer, "0") ?? "0", friend: amount(d.friend, "0") ?? "0", min_payment: amount(d.minPayment, null), hold_hours: Math.min(720, Math.max(0, Math.floor(Number(d.holdHours) || 0))) },
    min_redeem: amount(d.minRedeem, "0") ?? "0",
  };
}
/** One plain sentence showing what a rule gives, so the owner sees the effect before saving. */
function example(d: Draft, was: Program): string | null {
  const g = REWARD_GROUPS.find((x) => d.rules[x].mode !== "off" && Number(d.rules[x].value) > 0);
  if (!d.cashback || !g) return null;
  if (d.rules[g].mode === "share") return `${GROUP_LABEL[g]}: your customer gets ${Number(d.rules[g].value)}% of what you earn on each payment, never more than you earned.`;
  const got = cashbackFor(programOf(d, was).cashback as Program["cashback"], { group: g, amount: 100_000, earned: 0, first: false, usedThisMonth: 0, level: 3 });
  return `A ₦1,000 ${GROUP_LABEL[g].toLowerCase()} payment gives your customer ${naira(got / 100)} back.`;
}

/** The business's rewards: the pool that pays for them, adding to it, the rules, and what customers earned. */
export function RewardsDeskView({ scope, live, earnings, cards }: { scope: Scope; live: boolean; earnings: string; cards: boolean }) {
  const load = useServerFn(quarterRewards);
  const desk = useQuery({ queryKey: ["quarter-rewards", scope.partner ?? null], queryFn: () => load({ data: scope }) });
  const d = desk.data?.ok ? desk.data.desk : null;
  if (desk.isPending) return <p className={`${panel} text-sm text-muted-foreground`}>Loading…</p>;
  if (!d || !desk.data?.ok) return <p className={`${panel} text-sm text-muted-foreground`}>We couldn't load your rewards just now. Refresh to try again.</p>;
  const [wholePart, kobo] = Number(d.pool.balance).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).split(".");
  // With rewards on and nothing in the pool, no reward can be given: the chip says so rather than "On".
  const state = !d.program.enabled ? "Off" : Number(d.pool.balance) <= 0 ? "Empty" : d.low ? "Running low" : "On";
  return (
    <div className="space-y-5">
      <section aria-labelledby="pool-h" className="qd-wallet">
        <div className="qd-wallet-top">
          <h2 id="pool-h">Rewards pool</h2>
          <span className="qd-wallet-chip" data-testid="rewards-state">{state}</span>
        </div>
        <p className="qd-wallet-sum" data-testid="pool-balance"><span className="qd-wallet-sign">₦</span>{wholePart}<span className="qd-wallet-kobo">.{kobo ?? "00"}</span></p>
        <dl className="qd-wallet-pods">
          <div><dt>Added</dt><dd>{naira(d.pool.funded)}</dd></div>
          <div><dt>Given to customers</dt><dd>{naira(d.pool.given)}</dd></div>
          <div><dt>Customers rewarded</dt><dd>{d.stats.customers.toLocaleString("en-NG")}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="add-h" className={panel}>
        <h2 id="add-h" className={heading}>Add to your pool</h2>
        {live ? <AddToPool scope={scope} desk={d} earnings={earnings} /> : <p className={hint}>Set your rules now. Your pool opens when your business is live.</p>}
      </section>

      <Rules scope={scope} desk={d} cards={cards} />

      <section aria-labelledby="given-h" className={panel}>
        <h2 id="given-h" className={heading}>Rewards given</h2>
        {desk.data.activity.length === 0 ? <p className={hint}>No rewards yet. They show here as your customers earn them.</p> : (
          <ul className="qd-rows">
            {desk.data.activity.map((e) => (
              <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                <span className="min-w-0"><span className="block truncate text-sm font-medium text-foreground">{e.customer}</span><span className="block truncate text-sm text-muted-foreground">{e.title} · {when(e.at)}</span></span>
                <span className={`text-sm font-semibold tabular-nums ${e.state === "taken_back" ? "text-muted-foreground line-through" : "text-foreground"}`}>{naira(e.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        {d.stats.invited > 0 ? <p className={`${hint} mt-3`}>{d.stats.invited} friend{d.stats.invited === 1 ? "" : "s"} invited · {d.stats.joined} joined and paid.</p> : null}
      </section>

      {d.fundings.length ? (
        <section aria-labelledby="added-h" className={panel}>
          <h2 id="added-h" className={heading}>Added to the pool</h2>
          <ul className="qd-rows">
            {d.fundings.map((f) => (
              <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                <span className="min-w-0"><span className="block text-sm font-medium text-foreground">{f.source === "earnings" ? "From your earnings" : "Bank transfer"}</span>
                  <span className="block text-sm text-muted-foreground">{when(f.at)}{f.state === "checking" ? " · Quarter is checking this payment" : Number(f.fee) > 0 ? ` · ${naira(f.amount)} sent, ${naira(f.fee)} fee` : ""}</span></span>
                <span className="text-sm font-semibold tabular-nums text-foreground">{f.state === "checking" ? "—" : `+${naira(f.net)}`}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** Adds money to the pool: from earnings at once, or by bank transfer with the exact amount and account a tap away. */
function AddToPool({ scope, desk, earnings }: { scope: Scope; desk: RewardsDesk; earnings: string }) {
  const queryClient = useQueryClient();
  const act = useServerFn(quarterRewardsDo);
  const [source, setSource] = useState<"earnings" | "transfer">(Number(earnings) > 0 ? "earnings" : "transfer");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [transfer, setTransfer] = useState<PublicFunding | null>(desk.open);
  const [sent, setSent] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const key = useRef("");
  const n = Number(value);
  const split = depositSplit(Math.round((Number.isFinite(n) ? n : 0) * 100), source === "transfer" ? desk.deposit_fee : null);
  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ["quarter-rewards"] }); void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); };
  const waiting = transfer && (transfer.state === "waiting" || transfer.state === "opening") ? transfer.id : null;

  // While a transfer is awaited the bank is asked again every few seconds; nothing needs refreshing.
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => {
      act({ data: { ...scope, action: "check", id: waiting } }).then((r) => {
        if (!r.ok || !r.funding) return;
        setTransfer(r.funding);
        if (r.funding.state === "added") refresh();
      }, () => undefined);
    }, 5000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, act, scope.partner]);

  const ok = source === "earnings" ? n > 0 && n <= Number(earnings) : n >= desk.limits.min && n <= desk.limits.max && Number.isInteger(n);
  async function start(e: FormEvent) {
    e.preventDefault();
    if (busy || !ok) return;
    if (!key.current) key.current = `rw${crypto.randomUUID().replace(/-/g, "")}`;
    setBusy(true); setError(null);
    try {
      const r = await act({ data: { ...scope, action: "fund", body: { source, amount: source === "transfer" ? String(Math.round(n)) : n.toFixed(2), idempotency_key: key.current } } });
      key.current = "";
      if (!r.ok || !r.funding) setError(r.message || "That did not go through. Nothing was moved.");
      else if (r.funding.source === "earnings") { setAdded(r.funding.net); setValue(""); refresh(); }
      else { setTransfer(r.funding); setSent(false); }
    } catch { setError("That did not go through. Check your connection and try again."); }
    setBusy(false);
  }
  const cancel = () => {
    const id = transfer && transfer.state === "waiting" ? transfer.id : null;
    setTransfer(null); setValue(""); setSent(false); setError(null);
    if (id) void act({ data: { ...scope, action: "dismiss", id } }).then(refresh, () => undefined);
  };

  if (added || transfer?.state === "added") {
    const net = added ?? transfer?.net ?? "0";
    return (
      <div role="status" className="mt-4 flex flex-col items-start gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-foreground text-background motion-safe:animate-[qb-pop_.5s_ease-out_both]"><Check size={24} aria-hidden="true" /></span>
        <p className="font-display text-xl font-semibold text-foreground">{naira(net)} added</p>
        <p className="text-sm text-muted-foreground">It's in your rewards pool now.</p>
        <button type="button" className={quietBtn} onClick={() => { setAdded(null); setTransfer(null); setSent(false); }}>Add more</button>
      </div>
    );
  }
  if (transfer) {
    const ended = transfer.state === "expired" || transfer.state === "failed", checking = transfer.state === "checking";
    return (
      <div className="mt-4 space-y-4" data-testid="pool-transfer">
        <h3 className="text-base font-semibold text-foreground">{checking ? "Quarter is checking this payment" : ended ? "This account has closed" : sent ? "Waiting for your transfer" : "Send this exact amount"}</h3>
        {checking ? <p className="text-sm text-muted-foreground">The amount that arrived was different from what was asked for. We'll sort it out and tell you.</p>
          : ended ? <p className="text-sm text-muted-foreground">No money arrived in time. Start again for a new account.</p> : (
          <>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl bg-muted p-4">
                <dt className="text-sm text-muted-foreground">Amount</dt>
                <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground">{naira(transfer.amount)}</dd>
                <CopyButton text={String(Math.round(Number(transfer.amount)))} label="Copy amount" className="mt-2 inline-flex items-center text-sm font-semibold text-foreground" />
              </div>
              <div className="rounded-2xl bg-muted p-4">
                <dt className="text-sm text-muted-foreground">{transfer.bank}{transfer.account_name ? ` · ${transfer.account_name}` : ""}</dt>
                <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground">{transfer.account_number ?? "…"}</dd>
                {transfer.account_number ? <CopyButton text={transfer.account_number} label="Copy account" className="mt-2 inline-flex items-center text-sm font-semibold text-foreground" /> : null}
              </div>
            </dl>
            <p className="text-sm text-muted-foreground" data-testid="pool-transfer-terms">{naira(transfer.net)} goes into your pool. Quarter's fee is {naira(transfer.fee)}.</p>
          </>
        )}
        {!ended && !checking && sent ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-foreground motion-safe:animate-pulse" />Checking with the bank. This updates by itself.</p> : null}
        {!ended && !checking && !sent ? <p className="text-sm text-muted-foreground">Open until {when(transfer.expires_at)}. A different amount will not be added.</p> : null}
        <div className="flex flex-wrap gap-2">
          {!ended && !checking && !sent ? <button type="button" className={primaryBtn} onClick={() => setSent(true)}>I've sent the money</button> : null}
          <button type="button" className={quietBtn} onClick={cancel}>{ended || checking ? "Start again" : "Cancel"}</button>
        </div>
      </div>
    );
  }
  const percent = desk.deposit_fee.percent ?? 0;
  return (
    <form onSubmit={start} className="mt-4 space-y-4">
      <div className="qd-seg mb-0!" role="group" aria-label="Where the money comes from">
        <button type="button" data-on={source === "earnings"} aria-pressed={source === "earnings"} onClick={() => { setSource("earnings"); setError(null); }}>From my earnings</button>
        <button type="button" data-on={source === "transfer"} aria-pressed={source === "transfer"} onClick={() => { setSource("transfer"); setError(null); }}>Bank transfer</button>
      </div>
      <div>
        <label htmlFor="pool-amount" className={label}>Amount</label>
        <input id="pool-amount" inputMode="decimal" autoComplete="off" placeholder={source === "earnings" ? "0.00" : desk.limits.min.toLocaleString("en-NG")} value={value} onChange={(e) => setValue(source === "transfer" ? e.target.value.replace(/\D/g, "").slice(0, 8) : money(e.target.value))} className={`${field} mt-1 max-w-xs`} />
        <p className={hint} data-testid="pool-terms">
          {source === "earnings" ? `Free. You have ${naira(earnings)} in earnings.`
            : n >= desk.limits.min ? `${naira(split.net / 100)} goes into your pool. Quarter's fee is ${naira(split.fee / 100)}${percent ? ` (${percent}%)` : ""}.`
            : `Quarter takes ${percent}% of each bank transfer. From ${naira(desk.limits.min)}.`}
        </p>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <button type="submit" className={primaryBtn} disabled={busy || !ok}>{busy ? "One moment…" : source === "earnings" ? "Move to pool" : "Get account to pay"}</button>
    </form>
  );
}

/** The rules: what customers earn on each kind of payment, and what an invite pays. One Save. */
function Rules({ scope, desk, cards }: { scope: Scope; desk: RewardsDesk; cards: boolean }) {
  const queryClient = useQueryClient();
  const act = useServerFn(quarterRewardsDo);
  const [was, setWas] = useState(desk.program);
  const [d, setD] = useState<Draft>(() => draftOf(desk.program));
  const [busy, setBusy] = useState(false), [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<Draft>) => { setD((x) => ({ ...x, ...patch })); setNote(null); };
  const groups = useMemo(() => REWARD_GROUPS.filter((g) => g !== "cards" || cards || (desk.program.cashback.rules.cards?.mode ?? "off") !== "off"), [cards, desk.program]);
  const changed = JSON.stringify(programOf(d, was)) !== JSON.stringify(programOf(draftOf(was), was));
  const sample = example(d, was);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const r = await act({ data: { ...scope, action: "save", body: programOf(d, was) } });
      if (r.ok && r.program) { setWas(r.program); setD(draftOf(r.program)); setNote({ ok: true, text: "Saved." }); void queryClient.invalidateQueries({ queryKey: ["quarter-rewards"] }); }
      else setNote({ ok: false, text: r.message || "That could not be saved. Nothing was changed." });
    } catch { setNote({ ok: false, text: "That could not be saved. Check your connection and try again." }); }
    setBusy(false);
  }
  const small = `${field} mt-1`;
  return (
    <form onSubmit={save} className={panel} aria-labelledby="rules-h">
      <h2 id="rules-h" className={heading}>Your rules</h2>
      <div className="mt-2 divide-y divide-border">
        <Toggle label="Rewards" hint="Your customers earn while this is on and your pool can cover it." checked={d.enabled} onChange={(v) => set({ enabled: v })} />
        <div className="py-3">
          <Toggle label="Cashback" hint="A little back on payments your customers make." checked={d.cashback} onChange={(v) => set({ cashback: v })} />
          {d.cashback ? (
            <div className="mt-2 space-y-3" data-testid="cashback-rules">
              {groups.map((g) => {
                const r = d.rules[g];
                return (
                  <div key={g} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_88px] items-end gap-2">
                    <span className="pb-3 text-sm font-medium text-foreground">{GROUP_LABEL[g]}</span>
                    <select aria-label={`${GROUP_LABEL[g]}: how cashback is worked out`} value={r.mode} onChange={(e) => set({ rules: { ...d.rules, [g]: { mode: (REWARD_MODES as readonly string[]).includes(e.target.value) ? (e.target.value as RewardMode) : "off", value: "" } } })} className={field}>
                      {REWARD_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                    </select>
                    <input aria-label={`${GROUP_LABEL[g]}: ${r.mode === "flat" ? "naira back" : "percent"}`} inputMode="decimal" disabled={r.mode === "off"} placeholder={r.mode === "flat" ? "₦" : r.mode === "off" ? "" : "%"} value={r.value} onChange={(e) => set({ rules: { ...d.rules, [g]: { ...r, value: money(e.target.value).slice(0, 6) } } })} className={field} />
                  </div>
                );
              })}
              {sample ? <p className="text-sm text-muted-foreground" data-testid="cashback-example">{sample}</p> : null}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={label}>Most per payment (₦)<input inputMode="decimal" placeholder="No limit" value={d.perPayment} onChange={(e) => set({ perPayment: money(e.target.value) })} className={small} /></label>
                <label className={label}>Most per customer a month (₦)<input inputMode="decimal" placeholder="No limit" value={d.perMonth} onChange={(e) => set({ perMonth: money(e.target.value) })} className={small} /></label>
                <label className={label}>First cashback multiplied by<input inputMode="decimal" value={d.boost} onChange={(e) => set({ boost: money(e.target.value).slice(0, 3) })} className={small} /></label>
              </div>
            </div>
          ) : null}
        </div>
        <div className="py-3">
          <Toggle label="Invites" hint="A customer invites a friend. Both are rewarded after the friend's first payment." checked={d.invites} onChange={(v) => set({ invites: v })} />
          {d.invites ? (
            <div className="mt-2 grid gap-3 sm:grid-cols-2" data-testid="invite-rules">
              <label className={label}>The customer who invited gets (₦)<input inputMode="decimal" value={d.referrer} onChange={(e) => set({ referrer: money(e.target.value) })} className={small} /></label>
              <label className={label}>Their friend gets (₦)<input inputMode="decimal" value={d.friend} onChange={(e) => set({ friend: money(e.target.value) })} className={small} /></label>
              <label className={label}>Friend's first payment, at least (₦)<input inputMode="decimal" placeholder="Any amount" value={d.minPayment} onChange={(e) => set({ minPayment: money(e.target.value) })} className={small} /></label>
              <label className={label}>Hours before it can be moved<input inputMode="numeric" value={d.holdHours} onChange={(e) => set({ holdHours: e.target.value.replace(/\D/g, "").slice(0, 3) })} className={small} /></label>
              <p className="text-sm text-muted-foreground sm:col-span-2">The friend must have a confirmed bank account. Nobody is rewarded for signing up alone.</p>
            </div>
          ) : null}
        </div>
        <div className="py-3">
          <label className={label}>Customers can move rewards to their balance from (₦)<input inputMode="decimal" value={d.minRedeem} onChange={(e) => set({ minRedeem: money(e.target.value) })} className={`${small} block max-w-xs`} /></label>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryBtn} disabled={busy || !changed}>{busy ? "Saving…" : "Save rules"}</button>
        {note ? <p role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-muted-foreground" : "text-destructive"}`}>{note.text}</p> : null}
      </div>
    </form>
  );
}
