import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Gift, Share2, Sparkles, UserPlus } from "lucide-react";
import { inviteLink, ruleWords } from "@/lib/quarter-rewards";
import type { customerRewards } from "@/server/rails/rewards.server";
import { Btn, CopyButton, CountUp, Group, Row, Sheet, Success, day, naira, useAct } from "@/components/bank/kit";

export type RewardsView = NonNullable<Awaited<ReturnType<typeof customerRewards>>>;
type Entry = RewardsView["entries"][number];

/** The customer's rewards, read once and again whenever their account changes. Null while loading or when rewards are off. */
export function useRewards(stamp: unknown) {
  const act = useAct();
  const [view, setView] = useState<RewardsView | null>(null);
  const run = useRef(0);
  const reload = useCallback(() => {
    const id = ++run.current;
    return act("rewards.home").then((d) => { if (id === run.current) setView(d?.ok ? (d as RewardsView) : null); }, () => undefined);
  }, [act]);
  useEffect(() => { void reload(); }, [reload, stamp]);
  return { view, reload };
}

/** The one line that says what this business gives: what is ready, else how to earn. */
function pitch(v: RewardsView): string {
  if (Number(v.balance.available) > 0) return `${naira(v.balance.available)} ready to move`;
  if (v.moving) return `${naira(v.moving.amount)} is on its way to your balance`;
  if (Number(v.balance.waiting) > 0) return `${naira(v.balance.waiting)} on the way`;
  const r = v.program.cashback?.rules[0];
  if (r) return r.mode === "share" ? `Cashback on ${r.label.toLowerCase()}` : `${ruleWords(r)} on ${r.label.toLowerCase()}`;
  if (v.program.referral) return `Invite a friend, get ${naira(v.program.referral.you, 0)}`;
  return "See what you've earned";
}

/** Rewards on the home screen: one card, opened with a tap. */
export function RewardsCard({ view, onOpen }: { view: RewardsView; onOpen: () => void }) {
  const ready = Number(view.balance.available) > 0;
  return (
    <button type="button" onClick={onOpen} className="qb-press qb-reward qb-rise rounded-[22px]!" style={{ animationDelay: "100ms" }} data-ready={ready ? "true" : undefined} data-testid="rewards-card">
      <span className="qb-ico"><Gift className="h-[22px] w-[22px]" /></span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[15px] font-bold text-foreground">Rewards</span>
        <span className="block truncate text-[13.5px] text-muted-foreground">{pitch(view)}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
    </button>
  );
}

/** Rewards on the home screen with their own sheet. Shows nothing when the business gives none and none were earned. */
export function Rewards({ stamp, business, canLink, onMoved }: { stamp: unknown; business: string; canLink: boolean; onMoved: () => void }) {
  const { view, reload } = useRewards(stamp);
  const [open, setOpen] = useState(false);
  if (!view) return null;
  return (
    <>
      <RewardsCard view={view} onOpen={() => setOpen(true)} />
      <RewardsSheet open={open} onClose={() => setOpen(false)} view={view} reload={reload} onMoved={onMoved} business={business} canLink={canLink} />
    </>
  );
}

/** The cashback one payment earned, found by the payment's own reference. Null when it earned none. */
export function useCashback(reference: string | null | undefined): string | null {
  const act = useAct();
  const [amount, setAmount] = useState<string | null>(null);
  useEffect(() => {
    setAmount(null);
    if (!reference) return;
    let live = true;
    act("rewards.home").then((d) => {
      const hit = live && d?.ok ? (d as RewardsView).entries.find((e) => e.kind === "cashback" && e.reference === reference && e.state !== "taken_back") : null;
      if (hit) setAmount(hit.amount);
    }, () => undefined);
    return () => { live = false; };
  }, [act, reference]);
  return amount;
}

const STATE: Record<Entry["state"], string> = { waiting: "On the way", available: "Ready", moving: "Being processed", moved: "Moved to balance", taken_back: "Taken back" };

/** Everything about the customer's rewards: what is ready, moving it to their balance, how they earn, and inviting friends. */
export function RewardsSheet({ open, onClose, view, reload, onMoved, business, canLink }: { open: boolean; onClose: () => void; view: RewardsView | null; reload: () => Promise<unknown>; onMoved: () => void; business: string; /** Only a customer's own sign-in has an address that is safe to share. */ canLink: boolean }) {
  const act = useAct();
  const key = useRef("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ amount: string; pending: boolean } | null>(null);
  const [problem, setProblem] = useState<{ title: string; body: string } | null>(null);
  const [shared, setShared] = useState(false);
  useEffect(() => { if (!open) { setDone(null); setProblem(null); setShared(false); } }, [open]);
  // A move still with the bank is looked at again every few seconds, so "being processed" turns into money by itself.
  const moving = Boolean(view?.moving);
  useEffect(() => {
    if (!open || !moving) return;
    const t = window.setInterval(() => { void reload().then(onMoved); }, 6000);
    return () => window.clearInterval(t);
  }, [open, moving, reload, onMoved]);

  const move = async () => {
    if (busy) return;
    if (!key.current) key.current = `rw${crypto.randomUUID().replace(/-/g, "")}`;
    setBusy(true); setProblem(null);
    try {
      const r = await act("rewards.move", { key: key.current });
      if (r?.ok) { key.current = ""; setDone({ amount: String(r.amount ?? "0"), pending: r.status !== "successful" }); await reload(); onMoved(); }
      else { key.current = ""; setProblem({ title: String(r?.explained?.title ?? "That didn't go through"), body: String(r?.explained?.body ?? "Your rewards are still here. Please try again.") }); }
    } catch { setProblem({ title: "We couldn't confirm that", body: "Check your rewards again in a moment before trying again." }); }
    finally { setBusy(false); }
  };

  const invite = view?.invite ?? null, referral = view?.program.referral ?? null;
  const link = invite && canLink && typeof window !== "undefined" ? inviteLink(`${window.location.origin}${window.location.pathname}`, invite.code) : null;
  const share = async () => {
    if (!invite) return;
    const text = `Join me on ${business}. Use my code ${invite.code} when you sign up${referral && Number(referral.friend) > 0 ? ` and get ${naira(referral.friend, 0)}` : ""}.`;
    try {
      if (typeof navigator.share === "function") await navigator.share({ title: business, text, ...(link ? { url: link } : {}) });
      else { await navigator.clipboard.writeText(link ? `${text} ${link}` : text); setShared(true); }
    } catch { /* the customer closed the share sheet */ }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Rewards">
      {done ? (
        <Success title={done.pending ? "Being processed" : "Moved to your balance"} body={done.pending ? `${naira(done.amount)} is on its way to your balance. You don't need to do anything.` : `${naira(done.amount)} is in your balance now.`} onDone={() => setDone(null)} />
      ) : !view ? (
        <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Your rewards can't be shown right now.</p>
      ) : (
        <div className="flex flex-col gap-5 pb-2">
          <section aria-label="Your rewards" className="qb-reward-hero">
            <p className="text-[13.5px] font-semibold opacity-75">Ready to move</p>
            <p className="mt-1.5 text-[40px] font-extrabold leading-none tracking-[-0.05em]" data-testid="rewards-available"><CountUp value={Number(view.balance.available)} format={(n) => naira(n)} /></p>
            <p className="mt-2 text-[13.5px] opacity-80">
              {Number(view.balance.waiting) > 0 ? `${naira(view.balance.waiting)} more on the way · ` : ""}{naira(view.balance.earned)} earned so far
            </p>
          </section>

          {view.moving ? (
            <div role="status" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-2xl bg-muted p-4">
              <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary" />
              <p className="text-[14px] leading-snug text-foreground"><span className="font-bold">Being processed.</span> {naira(view.moving.amount)} is on its way to your balance.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Btn busy={busy} disabled={!view.can_move} onClick={() => { void move(); }}>Move to my balance</Btn>
              {!view.can_move ? <p className="text-center text-[13px] text-muted-foreground">{Number(view.balance.available) > 0 ? `You can move your rewards once you have ${naira(view.program.min_redeem, 0)}.` : "Rewards you earn show up here."}</p> : null}
            </div>
          )}
          {problem ? <p role="alert" className="rounded-2xl bg-destructive/10 p-4 text-[14px] leading-snug text-foreground"><span className="font-bold">{problem.title}.</span> {problem.body}</p> : null}

          {view.program.cashback ? (
            <Group title="How you earn">
              {view.program.cashback.rules.map((r) => (
                <Row key={r.group} tone="brand" icon={<Sparkles className="h-5 w-5" />} title={r.label} sub={r.mode === "share" ? "Cashback on every payment" : undefined} right={r.mode === "share" ? undefined : ruleWords(r)} />
              ))}
              {view.program.cashback.first_boost > 1 ? <p className="px-4 py-3 text-[13.5px] text-muted-foreground">Your first cashback is multiplied by {view.program.cashback.first_boost}.</p> : null}
            </Group>
          ) : null}

          {invite && referral ? (
            <section aria-label="Invite friends" className="rounded-[26px] bg-card p-5 shadow-(--qb-shadow)">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                <span className="qb-ico"><UserPlus className="h-[22px] w-[22px]" /></span>
                <div className="min-w-0">
                  <h3 className="text-[17px] font-bold text-foreground">{Number(referral.friend) > 0 ? `Give ${naira(referral.friend, 0)}, get ${naira(referral.you, 0)}` : `Invite a friend, get ${naira(referral.you, 0)}`}</h3>
                  <p className="text-[13.5px] leading-snug text-muted-foreground">When your friend opens an account and makes their first payment{Number(referral.min_payment) > 0 ? ` of ${naira(referral.min_payment, 0)} or more` : ""}.</p>
                </div>
              </div>
              <div className="qb-code mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <div className="min-w-0"><p className="text-[12px] font-medium text-muted-foreground">Your code</p><p className="truncate font-mono text-[22px] font-bold tracking-[0.12em] text-foreground" data-testid="invite-code">{invite.code}</p></div>
                <CopyButton text={invite.code} />
              </div>
              <Btn tone="soft" className="mt-3" onClick={() => { void share(); }}><Share2 className="h-[18px] w-[18px]" />{shared ? "Invite copied" : "Share my invite"}</Btn>
              <p className="mt-3 text-center text-[13px] text-muted-foreground">{invite.invited === 0 ? "No friends invited yet." : `${invite.invited} invited · ${invite.joined} joined`}</p>
              {invite.invited > 0 ? <div className="qb-invite-bar mt-2" role="img" aria-label={`${invite.joined} of ${invite.invited} friends joined`}><span style={{ width: `${Math.round((invite.joined / Math.max(1, invite.invited)) * 100)}%` }} /></div> : null}
            </section>
          ) : null}

          <Group title="Your rewards">
            {view.entries.length === 0 ? <p className="p-4 text-[14px] text-muted-foreground">Nothing yet. What you earn will appear here.</p>
              : view.entries.map((e) => (
                <Row key={e.id} tone={e.state === "taken_back" ? "plain" : "good"} icon={e.kind === "cashback" ? <Sparkles className="h-5 w-5" /> : <Gift className="h-5 w-5" />} title={e.title}
                  sub={`${STATE[e.state]}${e.state === "waiting" && e.available_at ? ` · ready ${day(e.available_at)}` : e.at ? ` · ${day(e.at)}` : ""}`}
                  right={<span className={e.state === "taken_back" ? "text-muted-foreground line-through" : "text-[var(--qb-good)]"}>+{naira(e.amount)}</span>} />
              ))}
          </Group>
        </div>
      )}
    </Sheet>
  );
}
