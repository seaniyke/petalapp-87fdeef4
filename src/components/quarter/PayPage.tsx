import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { Check, Lock } from "lucide-react";
import { payBegin, payCheck } from "@/lib/quarter-pay.functions";
import { amountToPaste, timeLeft } from "@/lib/topup-limits";
import { PayRow, PaySteps, toClipboard } from "./PayInvoice";
import { field, naira, primaryBtn, quietBtn } from "./use-console";

type Link = { title: string; note: string | null; business: string; color: string | null; on_color?: string | null; logo?: string | null; amount: string | null; min_amount: string | null; max_amount: string | null; open: boolean; closed_reason: string | null; redirect_url: string | null };
type Payment = { id: string; amount: string; state: "paid" | "awaiting" | "expired" | "failed" | "preparing"; pay_to: { bank: string; account_number: string; account_name: string | null; expires_at: string } | null; paid_at: string | null };

/** A new id for this visit's payment, so tapping twice opens one account and not two. */
const newAttempt = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-pay-attempt`);

/** Up to two letters that stand for a business with no logo. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? "", second = words[1] ?? "";
  return ((second ? first.slice(0, 1) + second.slice(0, 1) : first.slice(0, 2)) || "•").toUpperCase();
}
const paidWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : null);

/** Who is being paid: the business's own logo, or its letters on its colour. */
function Who({ link }: { link: Link }) {
  return (
    <header className="qpay-who">
      {link.logo ? <img src={link.logo} alt="" width={52} height={52} className="qpay-logo" /> : <span className="qpay-logo qpay-letters" aria-hidden="true">{initials(link.business)}</span>}
      <p className="min-w-0"><span className="block text-sm text-muted-foreground">You are paying</span><span className="block truncate font-display text-[19px] font-semibold tracking-[-0.02em] text-foreground" data-testid="pay-business">{link.business}</span></p>
    </header>
  );
}
/** Where the payer is: the amount, the transfer, the confirmation. */
function Progress({ at }: { at: number }) {
  const steps = ["Amount", "Transfer", "Confirmed"];
  return <ol className="qpay-steps" aria-label={`Step ${Math.min(at, 2) + 1} of 3: ${steps[Math.min(at, 2)] ?? ""}`}>{steps.map((s, i) => <li key={s} data-on={i <= at} aria-hidden="true"><i /><span>{s}</span></li>)}</ol>;
}

/**
 * Paying a link by bank transfer: the amount, then an account number that takes exactly that amount for half an
 * hour, then the page watches for the money by itself. Nothing is asked of the payer beyond the transfer.
 */
export function PayPage({ slug, link }: { slug: string; link: Link | null }) {
  const begin = useServerFn(payBegin), check = useServerFn(payCheck);
  const [amount, setAmount] = useState(""), [name, setName] = useState("");
  const [payment, setPayment] = useState<Payment | null>(null);
  const [attempt, setAttempt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null), [sent, setSent] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => { setNow(Date.now()); const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);

  const waiting = payment?.state === "awaiting" || payment?.state === "preparing";
  const payId = payment?.id ?? null;
  // The page asks by itself whether the money has arrived, faster once the payer says it was sent.
  useEffect(() => {
    if (!payId || !waiting) return;
    let live = true;
    const ask = async () => {
      try { const r = await check({ data: { slug, payment: payId } }); if (live && r.ok) setPayment(r.payment as Payment); } catch { /* asked again on the next turn */ }
    };
    const t = window.setInterval(() => { void ask(); }, sent ? 3000 : 6000);
    if (sent) void ask();
    return () => { live = false; window.clearInterval(t); };
  }, [payId, waiting, sent, slug, check]);

  const paid = payment?.state === "paid";
  // After a paid link with somewhere to return to, the payer is taken back a moment later.
  const back = link?.redirect_url ?? null;
  useEffect(() => {
    if (!paid || !back) return;
    const t = window.setTimeout(() => { window.location.assign(back); }, 4000);
    return () => window.clearTimeout(t);
  }, [paid, back]);

  const limits = useMemo(() => {
    if (!link || link.amount) return null;
    if (link.min_amount && link.max_amount) return `Between ${naira(link.min_amount)} and ${naira(link.max_amount)}`;
    if (link.min_amount) return `At least ${naira(link.min_amount)}`;
    if (link.max_amount) return `Up to ${naira(link.max_amount)}`;
    return "Any amount from ₦100";
  }, [link]);

  async function start(e: FormEvent) {
    e.preventDefault();
    if (busy || !link) return;
    const id = attempt ?? newAttempt();
    setAttempt(id); setBusy(true); setError(null);
    try {
      const r = await begin({ data: { slug, attempt: id, ...(link.amount ? {} : { amount: amount.replace(/[,\s₦]/g, "") }), ...(name.trim() ? { payer: { name: name.trim() } } : {}) } });
      if (r.ok) setPayment(r.payment as Payment);
      else setError(r.message);
    } catch { setError("We could not reach the bank just now. Nothing was taken. Try again."); }
    setBusy(false);
  }
  function again() { setPayment(null); setAttempt(null); setSent(false); setError(null); }
  async function copy(what: string, text: string) {
    if (!(await toClipboard(text))) return;
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
  }

  const left = timeLeft(payment?.pay_to?.expires_at ?? null, now);
  const closed = payment?.state === "expired" || payment?.state === "failed" || (payment?.state === "awaiting" && now > 0 && left === "0:00");

  const stage = paid ? 2 : payment && !closed ? 1 : 0;
  const brand = link?.color ? ({ "--qpay-own": link.color, "--qpay-own-on": link.on_color ?? "#ffffff" } as CSSProperties) : undefined;
  // A dark colour is lightened on a dark screen, so the button never disappears into the page.
  const tone = link?.color ? (link.on_color === "#111111" ? "light" : "dark") : "none";
  const when = paidWhen(payment?.paid_at ?? null);

  return (
    <main className="qd qpay" style={brand} data-brand={tone} data-ready={now > 0}>
      <div className="qpay-col">
        {!link ? (
          <section className="qd-card qpay-card text-center">
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground">This link is not available</h1>
            <p className="mt-2 text-[15px] text-muted-foreground">Check the address with whoever sent it to you.</p>
          </section>
        ) : (
          <>
            <Who link={link} />
            <section className="qd-card qpay-card" aria-labelledby="pay-h">
              {link.open || paid ? <Progress at={stage} /> : null}
              <h1 id="pay-h" className="font-display text-[24px] font-semibold leading-tight tracking-[-0.03em] text-foreground [overflow-wrap:anywhere]">{link.title}</h1>
              {link.note && !payment ? <p className="mt-2 text-[15px] text-muted-foreground [overflow-wrap:anywhere]">{link.note}</p> : null}

              {paid ? (
                <div className="qpay-stage mt-6" role="status" key="paid">
                  <span className="qpay-tick"><Check size={26} strokeWidth={3} aria-hidden="true" /></span>
                  <p className="mt-4 font-display text-[32px] font-bold leading-none tracking-[-0.04em] text-foreground" data-testid="pay-done">{naira(payment!.amount)}</p>
                  <p className="mt-2 text-[15px] font-medium text-foreground">Received. {link.business} has been told.</p>
                  <dl className="qpay-receipt">
                    <div><dt>Paid to</dt><dd>{link.business}</dd></div>
                    <div><dt>For</dt><dd>{link.title}</dd></div>
                    {when ? <div><dt>When</dt><dd>{when}</dd></div> : null}
                  </dl>
                  {back ? <a href={back} className={`${primaryBtn} qpay-main mt-5 w-full`}>Continue</a> : <p className="mt-4 text-sm text-muted-foreground">You can close this page.</p>}
                </div>
              ) : !link.open ? (
                <p className="mt-6 rounded-xl bg-muted px-4 py-3 text-[15px] text-foreground" role="status" data-testid="pay-closed">{link.closed_reason}</p>
              ) : payment && closed ? (
                <div className="qpay-stage mt-6" key="closed">
                  <p className="rounded-xl bg-muted px-4 py-3 text-[15px] text-foreground" role="status">This account has closed. If you already sent the money, it is being checked and will show here. If you have not, start again for a new account number.</p>
                  <button type="button" onClick={again} className={`${primaryBtn} qpay-main mt-4 w-full`}>Get a new account number</button>
                </div>
              ) : payment?.pay_to ? (
                <div className="qpay-stage mt-5" key="transfer">
                  <p className="text-[15px] text-muted-foreground">Send exactly this amount from your banking app.</p>
                  <div className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border">
                    <PayRow label="Amount" value={naira(payment.amount)} big copyText={amountToPaste(payment.amount)} copied={copied === "amount"} onCopy={(t) => void copy("amount", t)} />
                    <PayRow label="Account number" value={payment.pay_to.account_number} copyText={payment.pay_to.account_number} copied={copied === "account"} onCopy={(t) => void copy("account", t)} />
                    <PayRow label="Bank" value={payment.pay_to.bank} copied={false} onCopy={() => undefined} />
                    {payment.pay_to.account_name ? <PayRow label="Account name" value={payment.pay_to.account_name} copied={false} onCopy={() => undefined} /> : null}
                  </div>
                  {left ? <p className="qpay-clock" data-testid="pay-clock"><i aria-hidden="true" />This account closes in <b>{left}</b></p> : null}
                  {sent ? (
                    <div className="mt-5" role="status"><PaySteps done={false} last={`${link.business} is told`} /></div>
                  ) : (
                    <button type="button" onClick={() => setSent(true)} className={`${primaryBtn} qpay-main mt-5 w-full`}>I have sent it</button>
                  )}
                  <button type="button" onClick={again} className={`${quietBtn} mt-3 w-full`}>{link.amount ? "Start again" : "Change the amount"}</button>
                </div>
              ) : payment ? (
                <p className="mt-6 text-[15px] text-muted-foreground" role="status">Getting your account number…</p>
              ) : (
                <form onSubmit={start} className="qpay-stage mt-6 space-y-4" noValidate key="amount">
                  {link.amount ? (
                    <p className="font-display text-[40px] font-bold leading-none tracking-[-0.045em] text-foreground" data-testid="pay-amount">{naira(link.amount)}</p>
                  ) : (
                    <div>
                      <label htmlFor="pay-amount" className="block text-sm font-medium text-foreground">Amount in naira</label>
                      <div className="qpay-amount mt-1.5"><span aria-hidden="true">₦</span><input id="pay-amount" inputMode="numeric" autoComplete="off" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="5,000" aria-describedby="pay-limits" /></div>
                      <p id="pay-limits" className="mt-1.5 text-sm text-muted-foreground">{limits}</p>
                    </div>
                  )}
                  <div>
                    <label htmlFor="pay-name" className="block text-sm font-medium text-foreground">Your name <span className="font-normal text-muted-foreground">(optional)</span></label>
                    <input id="pay-name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1.5`} />
                  </div>
                  <button type="submit" disabled={busy || (!link.amount && !amount.trim())} className={`${primaryBtn} qpay-main w-full`}>{busy ? "Getting your account number…" : "Pay by bank transfer"}</button>
                  <p className="text-center text-sm text-muted-foreground">You get an account number for this payment only.</p>
                </form>
              )}
              {error ? <p role="alert" className="mt-4 text-sm font-medium text-destructive">{error}</p> : null}
            </section>
          </>
        )}
        <a className="qpay-by" href="https://usequarter.com" target="_blank" rel="noopener noreferrer" aria-label="Secured by Quarter">
          <Lock size={13} aria-hidden="true" /><span>Secured by</span><span className="qpay-qtr" aria-hidden="true">Qtr</span><b aria-hidden="true">Quarter</b>
        </a>
      </div>
    </main>
  );
}
