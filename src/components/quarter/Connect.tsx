import { PagedList } from "@/components/Pager";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Check, Copy, Download, QrCode } from "lucide-react";
import { quarterBanks, quarterConnect, quarterConnectDo } from "@/lib/quarter-console.functions";
import { toClipboard } from "./PayInvoice";
import { Empty } from "./Shell";
import { field, heading, hint, naira, panel, primaryBtn, quietBtn, when } from "./use-console";

export const CONNECT_TABS = ["links", "payments", "sellers", "payouts", "rules"] as const;
export type ConnectTab = (typeof CONNECT_TABS)[number];
const TAB_NAME: Record<ConnectTab, string> = { links: "Links", payments: "Payments", sellers: "Sellers", payouts: "Payouts", rules: "Rules" };
type Scope = { partner?: string };
type Action = "link_create" | "link_update" | "settings" | "seller_create" | "seller_update" | "release" | "dispute" | "dispute_close" | "refund" | "payout" | "payout_batch";
type Do = (action: Action, body?: Record<string, unknown>, id?: string) => Promise<{ ok: boolean; pending: boolean; message: string }>;
const key = (what: string) => `${what}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const small = "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-muted px-3 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/10 disabled:opacity-40";
const PAY_STATE: Record<string, string> = { held: "On hold", released: "Ready", disputed: "Disputed", refunded: "Sent back" };
const OUT_STATE: Record<string, string> = { pending: "Being processed", successful: "Paid", failed: "Not sent" };

/** Payment links and Quarter Connect in one place: what is ready, the links, each payment, the sellers and the rules. */
export function ConnectScreen({ scope, tab, onTab }: { scope: Scope; tab: ConnectTab; onTab: (t: ConnectTab) => void }) {
  const load = useServerFn(quarterConnect), act = useServerFn(quarterConnectDo);
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["quarter-connect", scope.partner ?? null], queryFn: () => load({ data: scope }), refetchInterval: 30_000 });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run: Do = async (action, body, id) => {
    setBusy(action); setNote(null);
    try {
      const r = await act({ data: { ...scope, action, ...(id ? { id } : {}), ...(body ? { body } : {}) } });
      await queryClient.invalidateQueries({ queryKey: ["quarter-connect"] });
      setBusy(null);
      if (!r.ok) setNote({ ok: false, text: r.message });
      else if (r.pending) setNote({ ok: true, text: "This is being processed. It will show as paid here once the bank confirms it." });
      return r;
    } catch {
      setBusy(null);
      const text = "We lost the connection. Check below before trying again, so nothing is sent twice.";
      setNote({ ok: false, text });
      return { ok: false, pending: false, message: text };
    }
  };

  if (q.isPending) return <p role="status" className="text-sm text-muted-foreground">Opening…</p>;
  const d = q.data;
  if (!d?.ok) return <section className={panel}><Empty title="This did not load">Refresh to try again.</Empty></section>;
  const business = d.balance?.business as { id: string; balance: { held: string; available: string } } | undefined;
  const sellersOwed = d.balance?.sellers as { held: string; available: string } | undefined;
  const sellers = d.accounts as Seller[];
  const ready = sellers.filter((s) => Number(s.balance.available) >= 100 && s.status === "active");
  const tabs = d.live ? CONNECT_TABS : (["links", "rules"] as const);
  const on = (tabs as readonly string[]).includes(tab) ? tab : "links";

  return (
    <div className="space-y-5">
      <section aria-labelledby="cn-h" className={panel}>
        <p className="text-sm font-medium text-muted-foreground">Yours, ready to pay out</p>
        <h2 id="cn-h" className="mt-1 font-display text-4xl font-bold tracking-[-0.045em] text-foreground" data-testid="connect-ready">{naira(business?.balance.available ?? 0)}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {naira(business?.balance.held ?? 0)} on hold.{sellers.length ? ` Your sellers have ${naira(sellersOwed?.available ?? 0)} ready and ${naira(sellersOwed?.held ?? 0)} on hold.` : ""}
        </p>
        {d.live ? (
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={busy !== null || !business || Number(business.balance.available) < 100}
              onClick={() => { if (business) void run("payout", { account_id: business.id, idempotency_key: key("mine") }); }}>Pay out to my bank</button>
            {sellers.length ? <button type="button" className={quietBtn} disabled={busy !== null || ready.length === 0}
              onClick={() => { void run("payout_batch", { idempotency_key: key("all"), payouts: ready.slice(0, 200).map((s) => ({ account_id: s.id })) }).then((r) => { if (r.ok) setNote({ ok: true, text: `${ready.length} ${ready.length === 1 ? "payout is" : "payouts are"} on the way. Each one shows under Payouts.` }); }); }}>Pay all sellers</button> : null}
          </div>
        ) : <p className="mt-4 rounded-xl bg-muted px-4 py-3 text-sm text-foreground">You can make links now. They start taking money, and sellers and payouts open, once Quarter approves your business.</p>}
        {note ? <p role={note.ok ? "status" : "alert"} className={`mt-4 text-sm font-medium ${note.ok ? "text-foreground" : "text-destructive"}`}>{note.text}</p> : null}
      </section>

      <nav aria-label="Get paid" className="qd-seg">
        {tabs.map((t) => <button key={t} type="button" data-on={on === t} aria-current={on === t ? "page" : undefined} onClick={() => onTab(t)}>{TAB_NAME[t]}</button>)}
      </nav>

      {on === "links" ? <Links links={d.links as LinkRow[]} sellers={sellers} run={run} busy={busy !== null} /> : null}
      {on === "payments" ? <Payments payments={d.payments as PaymentRow[]} sellers={sellers} businessId={business?.id ?? ""} scope={scope} run={run} busy={busy !== null} /> : null}
      {on === "sellers" ? <Sellers sellers={sellers} scope={scope} run={run} busy={busy !== null} /> : null}
      {on === "payouts" ? <Payouts payouts={d.payouts as PayoutRow[]} sellers={sellers} businessId={business?.id ?? ""} /> : null}
      {on === "rules" ? <Rules settings={d.settings} run={run} busy={busy !== null} /> : null}
    </div>
  );
}

type Seller = { id: string; name: string; email: string | null; status: string; auto_payout: boolean; payout_account: { account_number: string | null; account_name: string | null } | null; balance: { held: string; available: string; paid_out: string } };
type LinkRow = { id: string; url: string; title: string; note: string | null; amount: string | null; reusable: boolean; status: string; open: boolean; paid_count: number; paid_total: string; splits: { account_id: string; percent?: number }[]; created_at: string };
type PaymentRow = { id: string; link_id: string | null; reference: string | null; amount: string; fee: string; net: string; refunded: string; status: string; shares: { account_id: string; amount: string }[]; payer: { name: string | null; account_number: string | null; returnable?: boolean } | null; payer_note: { name?: string }; paid_at: string | null; release_at: string | null; manual_release: boolean };
type PayoutRow = { id: string; account_id: string; amount: string; fee: string; status: string; created_at: string; destination: { account_number: string | null; account_name: string | null } };

function Field({ id, label, children, help }: { id: string; label: string; children: ReactNode; help?: string }) {
  return <div><label htmlFor={id} className="block text-sm font-medium text-foreground">{label}</label><div className="mt-1.5">{children}</div>{help ? <p className="mt-1.5 text-sm text-muted-foreground">{help}</p> : null}</div>;
}

// ───────────────────────────── links ─────────────────────────────

function Links({ links, sellers, run, busy }: { links: LinkRow[]; sellers: Seller[]; run: Do; busy: boolean }) {
  const [adding, setAdding] = useState(links.length === 0);
  const [title, setTitle] = useState(""), [amount, setAmount] = useState(""), [text, setText] = useState("");
  const [once, setOnce] = useState(false), [seller, setSeller] = useState(""), [percent, setPercent] = useState("90");
  const [copied, setCopied] = useState<string | null>(null), [qr, setQr] = useState<string | null>(null);
  async function create(e: FormEvent) {
    e.preventDefault();
    const clean = amount.replace(/[,\s₦]/g, "");
    const r = await run("link_create", {
      title: title.trim(), ...(clean ? { amount: clean } : {}), ...(text.trim() ? { note: text.trim() } : {}), reusable: !once,
      ...(seller ? { splits: [{ account_id: seller, percent: Number(percent) }] } : {}),
    });
    if (r.ok) { setTitle(""); setAmount(""); setText(""); setSeller(""); setAdding(false); }
  }
  async function copy(l: LinkRow) { if (await toClipboard(l.url)) { setCopied(l.id); window.setTimeout(() => setCopied((c) => (c === l.id ? null : c)), 1800); } }
  const active = sellers.filter((s) => s.status === "active");
  return (
    <section aria-labelledby="ln-h" className={panel}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0"><h2 id="ln-h" className={heading}>Payment links</h2><p className={hint}>Share a link or its QR code. Whoever opens it pays by bank transfer.</p></div>
        {!adding ? <button type="button" className={primaryBtn} onClick={() => setAdding(true)}>New link</button> : null}
      </div>
      {adding ? (
        <form onSubmit={create} className="mt-5 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
          <Field id="ln-title" label="What is it for?"><input id="ln-title" required minLength={2} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Two nights, Lekki flat" className={field} /></Field>
          <Field id="ln-amount" label="Amount in naira" help="Leave empty to let the payer choose."><input id="ln-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="45,000" className={field} /></Field>
          <div className="sm:col-span-2"><Field id="ln-note" label="A line for the payer (optional)"><input id="ln-note" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} className={field} /></Field></div>
          {active.length ? (
            <>
              <Field id="ln-seller" label="Share it with a seller (optional)">
                <select id="ln-seller" value={seller} onChange={(e) => setSeller(e.target.value)} className={field}><option value="">Keep it all</option>{active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              </Field>
              {seller ? <Field id="ln-pct" label="Seller's share, in percent" help="Of what is left after Quarter's fee. You keep the rest."><input id="ln-pct" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} className={field} /></Field> : null}
            </>
          ) : null}
          <label className="flex items-center gap-2.5 text-[15px] text-foreground sm:col-span-2"><input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} className="h-5 w-5 accent-[var(--foreground)]" />This link can be paid only once</label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={busy || title.trim().length < 2} className={primaryBtn}>Make the link</button>
            {links.length ? <button type="button" className={quietBtn} onClick={() => setAdding(false)}>Cancel</button> : null}
          </div>
        </form>
      ) : null}
      {links.length ? (
        <PagedList className="qd-rows mt-4">
          {links.map((l) => (
            <li key={l.id} className="py-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-foreground">{l.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{l.amount ? naira(l.amount) : "Any amount"} · {l.paid_count ? `${l.paid_count} paid, ${naira(l.paid_total)}` : "Not paid yet"}{l.status === "closed" ? " · Closed" : l.status === "paused" ? " · Paused" : !l.open ? " · Used" : ""}</p>
                </div>
                <button type="button" className={small} aria-label={copied === l.id ? "Link copied" : `Copy the link for ${l.title}`} onClick={() => void copy(l)}>{copied === l.id ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied === l.id ? "Copied" : "Copy"}</button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={small} aria-expanded={qr === l.id} onClick={() => setQr(qr === l.id ? null : l.id)}><QrCode size={15} aria-hidden="true" />QR code</button>
                {l.status === "active" ? <button type="button" className={small} disabled={busy} onClick={() => void run("link_update", { status: "paused" }, l.id)}>Pause</button> : null}
                {l.status === "paused" ? <button type="button" className={small} disabled={busy} onClick={() => void run("link_update", { status: "active" }, l.id)}>Switch on</button> : null}
                {l.status !== "closed" ? <button type="button" className={small} disabled={busy} onClick={() => { if (window.confirm("Close this link for good? Its address will never take money again.")) void run("link_update", { status: "closed" }, l.id); }}>Close</button> : null}
              </div>
              {qr === l.id ? <QrPanel url={l.url} title={l.title} /> : null}
            </li>
          ))}
        </PagedList>
      ) : null}
    </section>
  );
}

/** The link as a QR code to show on a counter or print, made in the browser. */
function QrPanel({ url, title }: { url: string; title: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode").then((m) => m.toDataURL(url, { width: 480, margin: 2, errorCorrectionLevel: "M" })).then((s) => { if (live) setSrc(s); }).catch(() => { if (live) setSrc(null); });
    return () => { live = false; };
  }, [url]);
  return (
    <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-2xl bg-muted p-4">
      {src ? <img src={src} alt={`QR code for ${title}`} width={132} height={132} className="h-[132px] w-[132px] rounded-xl bg-white" /> : <div className="h-[132px] w-[132px] rounded-xl bg-card" aria-hidden="true" />}
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{url}</p>
        {src ? <a href={src} download={`${title.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase() || "pay"}-qr.png`} className={`${small} mt-3 bg-card`}><Download size={15} aria-hidden="true" />Save the picture</a> : null}
      </div>
    </div>
  );
}

// ───────────────────────────── payments ─────────────────────────────

function Payments({ payments, sellers, businessId, scope, run, busy }: { payments: PaymentRow[]; sellers: Seller[]; businessId: string; scope: Scope; run: Do; busy: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [refund, setRefund] = useState<string | null>(null);
  const who = (id: string) => (id === businessId ? "You" : sellers.find((s) => s.id === id)?.name ?? "A seller");
  if (!payments.length) return <section className={panel}><Empty title="No payments yet">Money paid into your links shows here, with who shares it and when it is ready.</Empty></section>;
  return (
    <section aria-label="Payments" className={panel}>
      <PagedList className="qd-rows">
        {payments.map((p) => {
          const state = p.status === "held" ? (p.manual_release || !p.release_at ? "On hold until you release it" : `On hold until ${when(p.release_at)}`) : PAY_STATE[p.status] ?? p.status;
          return (
            <li key={p.id} className="py-4">
              <button type="button" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-left">
                <span className="min-w-0"><span className="block truncate text-base font-semibold text-foreground">{p.payer?.name ?? p.payer_note?.name ?? "A payer"}</span><span className="mt-0.5 block text-sm text-muted-foreground">{when(p.paid_at)} · {state}</span></span>
                <span className="text-base font-semibold tabular-nums text-foreground">{naira(p.amount)}</span>
              </button>
              {open === p.id ? (
                <div className="mt-3 rounded-2xl bg-muted p-4 text-[15px]">
                  <dl className="space-y-1.5">
                    {p.shares.map((s) => <div key={s.account_id} className="flex justify-between gap-3"><dt className="text-muted-foreground">{who(s.account_id)}</dt><dd className="font-medium tabular-nums text-foreground">{naira(s.amount)}</dd></div>)}
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Quarter's fee</dt><dd className="font-medium tabular-nums text-foreground">{naira(p.fee)}</dd></div>
                    {Number(p.refunded) > 0 ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Sent back to the payer</dt><dd className="font-medium tabular-nums text-foreground">{naira(p.refunded)}</dd></div> : null}
                  </dl>
                  {p.status !== "refunded" ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {p.status === "held" ? <button type="button" className={`${small} bg-card`} disabled={busy} onClick={() => void run("release", undefined, p.id)}>Release now</button> : null}
                      <button type="button" className={`${small} bg-card`} disabled={busy} onClick={() => setRefund(refund === p.id ? null : p.id)}>Send it back</button>
                      {p.status === "disputed"
                        ? <button type="button" className={`${small} bg-card`} disabled={busy} onClick={() => void run("dispute_close", {}, p.id)}>Close the dispute</button>
                        : <button type="button" className={`${small} bg-card`} disabled={busy} onClick={() => void run("dispute", {}, p.id)}>Hold for a dispute</button>}
                    </div>
                  ) : null}
                  {refund === p.id ? <RefundForm payment={p} scope={scope} run={run} busy={busy} done={() => setRefund(null)} /> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </PagedList>
    </section>
  );
}

function useBanks(scope: Scope, enabled: boolean) {
  const loadBanks = useServerFn(quarterBanks);
  return useQuery({ queryKey: ["quarter-banks", scope.partner ?? null], queryFn: () => loadBanks({ data: scope }), enabled, staleTime: 3_600_000 });
}

/** Sending a payment back: to where it came from, or to an account in the payer's own name when the bank did not say. */
function RefundForm({ payment, scope, run, busy, done }: { payment: PaymentRow; scope: Scope; run: Do; busy: boolean; done: () => void }) {
  const left = (Number(payment.amount) - Number(payment.refunded)).toFixed(2);
  // The bank fields stay unless the bank's record names both the payer's account and their bank.
  const known = payment.payer?.returnable === true;
  const [amount, setAmount] = useState(left), [bank, setBank] = useState(""), [number, setNumber] = useState("");
  const banks = useBanks(scope, !known);
  async function send(e: FormEvent) {
    e.preventDefault();
    const r = await run("refund", { idempotency_key: key("refund"), amount: amount.replace(/[,\s₦]/g, ""), ...(known ? {} : { bank_code: bank, account_number: number }) }, payment.id);
    if (r.ok) done();
  }
  return (
    <form onSubmit={send} className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
      <Field id={`rf-a-${payment.id}`} label="How much to send back" help={`Up to ${naira(left)}. Sellers give back their part; you cover the rest.`}><input id={`rf-a-${payment.id}`} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} className={field} /></Field>
      {known ? <p className="self-center text-sm text-muted-foreground">It goes back to the account it came from{payment.payer?.name ? `, ${payment.payer.name}` : ""}.</p> : (
        <>
          <Field id={`rf-b-${payment.id}`} label="Payer's bank"><select id={`rf-b-${payment.id}`} required value={bank} onChange={(e) => setBank(e.target.value)} className={field}><option value="">{banks.isPending ? "Loading banks…" : "Choose a bank"}</option>{(banks.data?.banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select></Field>
          <Field id={`rf-n-${payment.id}`} label="Payer's account number" help="It must be in the name the payment came from."><input id={`rf-n-${payment.id}`} inputMode="numeric" required pattern="\d{10}" maxLength={10} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))} className={field} /></Field>
        </>
      )}
      <div className="sm:col-span-2"><button type="submit" disabled={busy} className={primaryBtn}>Send it back</button></div>
    </form>
  );
}

// ───────────────────────────── sellers ─────────────────────────────

function Sellers({ sellers, scope, run, busy }: { sellers: Seller[]; scope: Scope; run: Do; busy: boolean }) {
  const [adding, setAdding] = useState(sellers.length === 0);
  const [name, setName] = useState(""), [bank, setBank] = useState(""), [number, setNumber] = useState(""), [auto, setAuto] = useState(false);
  const banks = useBanks(scope, adding);
  async function add(e: FormEvent) {
    e.preventDefault();
    const r = await run("seller_create", { name: name.trim(), bank_code: bank, account_number: number, auto_payout: auto });
    if (r.ok) { setName(""); setBank(""); setNumber(""); setAuto(false); setAdding(false); }
  }
  return (
    <section aria-labelledby="sl-h" className={panel}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0"><h2 id="sl-h" className={heading}>Sellers</h2><p className={hint}>The people you pay: hosts, vendors, creators, riders. Each is paid into their own bank account.</p></div>
        {!adding ? <button type="button" className={primaryBtn} onClick={() => setAdding(true)}>Add a seller</button> : null}
      </div>
      {adding ? (
        <form onSubmit={add} className="mt-5 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field id="sl-name" label="Name"><input id="sl-name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tolu's Kitchen" className={field} /></Field></div>
          <Field id="sl-bank" label="Their bank"><select id="sl-bank" required value={bank} onChange={(e) => setBank(e.target.value)} className={field}><option value="">{banks.isPending ? "Loading banks…" : "Choose a bank"}</option>{(banks.data?.banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select></Field>
          <Field id="sl-num" label="Their account number" help="We check it with the bank and show you the name on it."><input id="sl-num" inputMode="numeric" required pattern="\d{10}" maxLength={10} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))} className={field} /></Field>
          <label className="flex items-center gap-2.5 text-[15px] text-foreground sm:col-span-2"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="h-5 w-5 accent-[var(--foreground)]" />Pay them by themselves as soon as their money is ready</label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={busy || name.trim().length < 2 || !bank || number.length !== 10} className={primaryBtn}>Add the seller</button>
            {sellers.length ? <button type="button" className={quietBtn} onClick={() => setAdding(false)}>Cancel</button> : null}
          </div>
        </form>
      ) : null}
      {sellers.length ? (
        <PagedList className="qd-rows mt-4">
          {sellers.map((s) => (
            <li key={s.id} className="py-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-foreground">{s.name}{s.status === "paused" ? <span className="font-normal text-muted-foreground"> · Paused</span> : null}</p>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">{s.payout_account?.account_name ?? "No bank account"} {s.payout_account?.account_number ?? ""}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{naira(s.balance.held)} on hold · {naira(s.balance.paid_out)} paid so far{s.auto_payout ? " · Paid by itself" : ""}</p>
                </div>
                <div className="text-right"><p className="text-sm text-muted-foreground">Ready</p><p className={`text-base font-semibold tabular-nums ${Number(s.balance.available) < 0 ? "text-destructive" : "text-foreground"}`}>{naira(s.balance.available)}</p></div>
              </div>
              {Number(s.balance.available) < 0 ? <p className="mt-2 text-sm text-muted-foreground">A payment was sent back after this seller was paid. It comes out of what they earn next.</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={small} disabled={busy || s.status !== "active" || Number(s.balance.available) < 100} onClick={() => void run("payout", { account_id: s.id, idempotency_key: key("seller") })}>Pay out</button>
                <button type="button" className={small} disabled={busy} onClick={() => void run("seller_update", { auto_payout: !s.auto_payout }, s.id)}>{s.auto_payout ? "Stop paying by itself" : "Pay by itself"}</button>
                <button type="button" className={small} disabled={busy} onClick={() => void run("seller_update", { status: s.status === "active" ? "paused" : "active" }, s.id)}>{s.status === "active" ? "Pause" : "Switch on"}</button>
              </div>
            </li>
          ))}
        </PagedList>
      ) : null}
    </section>
  );
}

function Payouts({ payouts, sellers, businessId }: { payouts: PayoutRow[]; sellers: Seller[]; businessId: string }) {
  if (!payouts.length) return <section className={panel}><Empty title="No payouts yet">Money you or your sellers were paid shows here.</Empty></section>;
  return (
    <section aria-label="Payouts" className={panel}>
      <PagedList className="qd-rows">
        {payouts.map((o) => (
          <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3.5">
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-foreground">{o.account_id === businessId ? "You" : sellers.find((s) => s.id === o.account_id)?.name ?? "A seller"}</p>
              <p className="mt-0.5 truncate text-sm text-muted-foreground">{when(o.created_at)} · {OUT_STATE[o.status] ?? o.status}{o.status === "failed" ? ", the money is back in the balance" : ""}</p>
            </div>
            <p className="text-base font-semibold tabular-nums text-foreground">{naira(o.amount)}</p>
          </li>
        ))}
      </PagedList>
    </section>
  );
}

function Rules({ settings, run, busy }: { settings: { hold_hours: number; manual_release: boolean; price: { percent: number; min: string; cap: string } } | null; run: Do; busy: boolean }) {
  const [hours, setHours] = useState(String(settings?.hold_hours ?? 24)), [manual, setManual] = useState(settings?.manual_release ?? false);
  const [saved, setSaved] = useState(false);
  if (!settings) return <section className={panel}><Empty title="This did not load">Refresh to try again.</Empty></section>;
  async function save(e: FormEvent) {
    e.preventDefault(); setSaved(false);
    const n = Math.round(Number(hours));
    const r = await run("settings", { hold_hours: Number.isFinite(n) ? Math.min(2160, Math.max(0, n)) : 24, manual_release: manual });
    if (r.ok) setSaved(true);
  }
  return (
    <section aria-labelledby="rl-h" className={panel}>
      <h2 id="rl-h" className={heading}>Holding money</h2>
      <p className={hint}>Every payment waits before it can be paid out, so a mistake or a complaint can be put right first.</p>
      <form onSubmit={save} className="mt-5 grid gap-4 sm:max-w-md">
        <Field id="rl-hours" label="Hours on hold" help="0 means ready straight away. The most is 90 days (2160 hours)."><input id="rl-hours" inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ""))} disabled={manual} className={field} /></Field>
        <label className="flex items-center gap-2.5 text-[15px] text-foreground"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} className="h-5 w-5 accent-[var(--foreground)]" />Hold every payment until I release it myself</label>
        <div className="flex items-center gap-3"><button type="submit" disabled={busy} className={primaryBtn}>Save</button>{saved ? <span role="status" className="text-sm font-medium text-foreground">Saved</span> : null}</div>
      </form>
      <details className="mt-6 border-t border-border pt-4 text-[15px]">
        <summary className="cursor-pointer font-medium text-foreground">What this costs</summary>
        <p className="mt-2 text-muted-foreground">Quarter takes {settings.price.percent}% of each payment, at least {naira(settings.price.min)} and at most {naira(settings.price.cap)}. Paying out costs the same as a bank transfer of that size. Making links and adding sellers is free.</p>
      </details>
    </section>
  );
}
