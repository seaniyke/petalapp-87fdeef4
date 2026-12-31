import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type CSSProperties } from "react";
import { Check, CreditCard, Lock, Wallet } from "lucide-react";
import { remitCheck } from "@/lib/quarter-remit.functions";
import { receiptText, type SenderPage } from "@/lib/quarter-remit";
import { initials } from "./PayPage";
import { PayRow, toClipboard } from "./PayInvoice";
import { naira, primaryBtn, quietBtn } from "./use-console";

const usd = (v: string | null) => `$${Number(v ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const STEPS = ["Send", "Arrived", "Paid out"];

/**
 * Sending money to someone at home. The sender pays in digital dollars, by card or bank with a licensed payment
 * partner or from their own wallet, to an address made for this link only. The page then watches by itself and
 * shows the money arriving and being paid out in naira. Once dollars have arrived it never says "failed".
 */
export function SendPage({ id, page: first, back = false }: { id: string; page: SenderPage | null; back?: boolean }) {
  const check = useServerFn(remitCheck);
  const [page, setPage] = useState(first);
  const [way, setWay] = useState<"card" | "wallet" | null>(null);
  // Back from paying by card or bank: the page goes straight to watching, and never says the money arrived until it has.
  const [returned, setReturned] = useState(back);
  const [shared, setShared] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);

  const live = page ? page.state === "waiting" || page.state === "processing" : false;
  // The page asks by itself whether the money has arrived; the server looks at most every 20 seconds.
  useEffect(() => {
    if (!id || !live) return;
    let on = true;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try { const r = await check({ data: { id } }); if (on && r.page) setPage(r.page); } catch { /* asked again on the next turn */ }
    };
    if (returned) void ask();
    const t = window.setInterval(() => { void ask(); }, way || returned ? 10_000 : 20_000);
    return () => { on = false; window.clearInterval(t); };
  }, [id, live, way, returned, check]);

  const address = page?.pay?.address ?? null;
  useEffect(() => {
    if (way !== "wallet" || !address) return;
    let on = true;
    void import("qrcode").then((m) => m.toDataURL(address, { width: 420, margin: 2, errorCorrectionLevel: "M" })).then((s) => { if (on) setQr(s); }).catch(() => undefined);
    return () => { on = false; };
  }, [way, address]);

  async function copy(what: string, text: string) {
    if (!(await toClipboard(text))) return;
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
  }

  async function receipt() {
    if (!page) return;
    const text = receiptText({ side: "sender", business: page.business.name, who: page.payee, dollars: page.received, naira: page.naira, at: page.paid_at, ref: page.ref });
    try { if (typeof navigator.share === "function") { await navigator.share({ text }); return; } } catch { return; }
    if (await toClipboard(text)) { setShared(true); window.setTimeout(() => setShared(false), 1800); }
  }

  const brand = page?.business.color ? ({ "--qpay-own": page.business.color, "--qpay-own-on": page.business.on_color ?? "#ffffff" } as CSSProperties) : undefined;
  const tone = page?.business.color ? (page.business.on_color === "#111111" ? "light" : "dark") : "none";
  const at = !page ? 0 : page.state === "paid" ? 2 : page.state === "processing" || page.state === "held" ? 1 : 0;
  const about = page?.rate && page.amount ? Number(page.amount) * Number(page.rate) : null;

  return (
    <main className="qd qpay" style={brand} data-brand={tone} data-ready={ready}>
      <div className="qpay-col">
        {!page ? (
          <section className="qd-card qpay-card text-center">
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground">This link is not available</h1>
            <p className="mt-2 text-[15px] text-muted-foreground">Check the address with whoever sent it to you.</p>
          </section>
        ) : (
          <>
            <header className="qpay-who">
              {page.business.logo ? <img src={page.business.logo} alt="" width={52} height={52} className="qpay-logo" /> : <span className="qpay-logo qpay-letters" aria-hidden="true">{initials(page.business.name)}</span>}
              <p className="min-w-0"><span className="block text-sm text-muted-foreground">{page.kind === "pay" ? "Pay with" : "Send money home with"}</span><span className="block truncate font-display text-[19px] font-semibold tracking-[-0.02em] text-foreground" data-testid="send-business">{page.business.name}</span></p>
            </header>
            <section className="qd-card qpay-card" aria-labelledby="send-h">
              {page.state !== "ended" ? <ol className="qpay-steps" aria-label={`Step ${at + 1} of 3: ${STEPS[at] ?? ""}`}>{STEPS.map((s, i) => <li key={s} data-on={i <= at} aria-hidden="true"><i /><span>{s}</span></li>)}</ol> : null}
              <h1 id="send-h" className="font-display text-[24px] font-semibold leading-tight tracking-[-0.03em] text-foreground [overflow-wrap:anywhere]">{page.kind === "pay" ? "Pay" : "Send money to"} {page.payee}</h1>
              {page.note && page.state === "waiting" ? <p className="mt-2 text-[15px] text-muted-foreground [overflow-wrap:anywhere]">{page.note}</p> : null}

              {page.state === "paid" ? (
                <div className="qpay-stage mt-6" role="status" key="paid">
                  <span className="qpay-tick"><Check size={26} strokeWidth={3} aria-hidden="true" /></span>
                  <p className="mt-4 font-display text-[32px] font-bold leading-none tracking-[-0.04em] text-foreground" data-testid="send-done">{usd(page.received)}</p>
                  <p className="mt-2 text-[15px] font-medium text-foreground">Paid out in naira to {page.payee}'s bank account.</p>
                  <dl className="mt-5 divide-y divide-border overflow-hidden rounded-2xl border border-border text-left text-[14.5px]" data-testid="send-receipt">
                    {page.naira ? <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 px-4 py-3"><dt className="text-muted-foreground">They received</dt><dd className="text-right font-semibold tabular-nums text-foreground">{naira(page.naira)}</dd></div> : null}
                    {page.paid_at ? <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 px-4 py-3"><dt className="text-muted-foreground">Date</dt><dd className="text-right text-foreground">{new Date(page.paid_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</dd></div> : null}
                    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 px-4 py-3"><dt className="text-muted-foreground">Reference</dt><dd className="text-right tabular-nums text-foreground">{page.ref}</dd></div>
                  </dl>
                  <button type="button" onClick={() => { void receipt(); }} className={`${quietBtn} mt-4 w-full`} data-testid="send-receipt-share">{shared ? "Copied" : "Share receipt"}</button>
                  <p className="mt-4 text-sm text-muted-foreground">You can close this page.</p>
                </div>
              ) : page.state === "processing" || page.state === "held" ? (
                <div className="qpay-stage mt-6" role="status" key="processing">
                  <p className="font-display text-[32px] font-bold leading-none tracking-[-0.04em] text-foreground" data-testid="send-arrived">{usd(page.received)}</p>
                  <p className="mt-3 text-[15px] font-medium text-foreground">Your money has arrived and is being processed.</p>
                  <p className="mt-1.5 text-[15px] text-muted-foreground">{page.state === "held" ? `It is safe with ${page.business.name} for ${page.payee}. There is nothing more for you to do, and please don't send it again.` : `${page.message} There is nothing more for you to do, and please don't send it again.`}</p>
                  {page.state === "processing" ? <p className="qpay-clock"><i aria-hidden="true" />This page updates by itself</p> : null}
                </div>
              ) : page.state === "ended" || !page.pay ? (
                <p className="mt-6 rounded-xl bg-muted px-4 py-3 text-[15px] text-foreground" role="status" data-testid="send-ended">This link has ended. Ask {page.payee} for a new one. If you already sent money to it, it is being checked and {page.payee} will be told.</p>
              ) : (
                <div className="qpay-stage mt-6" key="waiting">
                  {page.amount ? <p className="font-display text-[40px] font-bold leading-none tracking-[-0.045em] text-foreground" data-testid="send-amount">{usd(page.amount)}</p> : <p className="text-[15px] text-muted-foreground">Send any amount from $10.</p>}
                  {page.rate ? <p className="mt-2.5 text-[15px] text-muted-foreground" data-testid="send-rate">{about ? <>About <b className="font-semibold text-foreground">{naira(about.toFixed(2))}</b> today. </> : <>About {naira(page.rate)} for each dollar today. </>}The exact naira is fixed when your dollars arrive.</p> : null}

                  {returned ? (
                    <div className="mt-6" role="status" data-testid="send-watching">
                      <p className="text-[15px] font-medium text-foreground">Thank you. We are watching for your payment.</p>
                      <p className="mt-1.5 text-[15px] text-muted-foreground">It shows here once your dollars arrive, which can take a few minutes after you pay. You can keep this page open or come back to it later.</p>
                      <p className="qpay-clock"><i aria-hidden="true" />This page updates by itself</p>
                      <button type="button" onClick={() => setReturned(false)} className={`${quietBtn} mt-3 w-full`}>I haven't paid yet</button>
                    </div>
                  ) : way === null ? (
                    <div className="mt-6 grid gap-3">
                      {page.pay.card ? <button type="button" onClick={() => setWay("card")} className={`${primaryBtn} qpay-main w-full`} data-testid="send-card"><CreditCard size={18} aria-hidden="true" />Pay by card or bank</button> : null}
                      <button type="button" onClick={() => setWay("wallet")} className={`${page.pay.card ? quietBtn : primaryBtn} qpay-main w-full`} data-testid="send-wallet"><Wallet size={18} aria-hidden="true" />Send {page.pay.coin} from a wallet or exchange</button>
                      <p className="text-center text-sm text-muted-foreground">Your money travels as digital dollars ({page.pay.coin}) and is paid out in naira.</p>
                    </div>
                  ) : way === "card" && page.pay.card ? (
                    <div className="mt-6">
                      <p className="text-[15px] text-muted-foreground">You pay on our licensed payment partner's page, with your card or bank. It will ask you to sign in and confirm who you are the first time.</p>
                      <p className="mt-3 rounded-xl bg-muted px-4 py-3 text-[14.5px] text-foreground">Before you pay there, check it shows <b>{page.pay.coin}</b> on <b>{page.pay.network}</b> and an address ending <b className="tabular-nums">{page.pay.address.slice(-6)}</b>.</p>
                      <a href={page.pay.card} target="_blank" rel="noopener noreferrer" className={`${primaryBtn} qpay-main mt-4 w-full`} data-testid="send-card-go">Continue to pay</a>
                      <p className="qpay-clock"><i aria-hidden="true" />Come back here after paying. This page updates by itself.</p>
                      <button type="button" onClick={() => setWay(null)} className={`${quietBtn} mt-3 w-full`}>Choose another way</button>
                    </div>
                  ) : (
                    <div className="mt-6">
                      <p className="text-[15px] text-muted-foreground">Send {page.pay.coin} on the {page.pay.network} network only. Another coin or network will not arrive.</p>
                      <div className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border">
                        {page.amount ? <PayRow label="Amount" value={`${Number(page.amount).toFixed(2)} ${page.pay.coin}`} big copyText={Number(page.amount).toFixed(2)} copied={copied === "amount"} onCopy={(t) => void copy("amount", t)} /> : null}
                        <PayRow label="Network" value={page.pay.network} copied={false} onCopy={() => undefined} />
                        <PayRow label="Address" value={`${page.pay.address.slice(0, 10)}…${page.pay.address.slice(-8)}`} copyText={page.pay.address} copied={copied === "address"} onCopy={(t) => void copy("address", t)} />
                      </div>
                      {qr ? <img src={qr} alt={`QR code of the ${page.pay.network} address`} width={168} height={168} className="mx-auto mt-4 h-[168px] w-[168px] rounded-xl bg-white" /> : <div className="mx-auto mt-4 h-[168px] w-[168px] rounded-xl bg-muted" aria-hidden="true" />}
                      <p className="qpay-clock"><i aria-hidden="true" />This page updates by itself once your dollars arrive.</p>
                      <button type="button" onClick={() => setWay(null)} className={`${quietBtn} mt-3 w-full`}>Choose another way</button>
                    </div>
                  )}
                </div>
              )}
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
