import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { bankSetFirstPin, hostedBanks, hostedPreviewTransfer, hostedSendMoney, hostedSendPinCode, hostedSetPin } from "@/lib/bank.functions";
import { airtimeAmountAllowed, AIRTIME_MIN_MESSAGE } from "@/lib/airtime";
import { initialsOf, type Beneficiary } from "@/lib/quarter-neobank";
import type { Explained } from "@/server/rails/insights";
import { Btn, Field, Lines, Notice, Pick, PinDots, Segmented, Sheet, Skeleton, Slide, Success, cx, digits, lost, money, naira, newKey, useAct, useBank, useFn } from "./kit";

export type Prefill = { amount?: string; account_number?: string; bank_code?: string; bank_name?: string; phone?: string; network?: string; note?: string; number?: string; plan?: string };
export type BillKind = "airtime" | "data" | "tv" | "power";

/** The last step of every payment: what will happen, then the PIN. */
export function Confirm({ rows, cta, busy, refusal, onPay, onBack, onAmount, children }: { rows: [string, ReactNode, boolean?][]; cta: string; busy: boolean; refusal: Explained | null; onPay: (pin: string) => void; onBack?: () => void; onAmount?: (a: string) => void; children?: ReactNode }) {
  const { hasPin, canPay, onPin, design } = useBank();
  const [pin, setPin] = useState("");
  const wrong = Boolean(refusal && /PIN/.test(refusal.title));
  useEffect(() => { if (refusal) setPin(""); }, [refusal]);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (pin.length === 4 && !busy) onPay(pin); }}>
      <Lines rows={rows} />
      {children}
      {!canPay ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Payments aren't open on this page. Go back to the app to do this.</p>
        : hasPin ? (
          <>
            <PinDots value={pin} onChange={setPin} wrong={wrong} autoFocus label="Enter your PIN to approve" />
            {design?.confirm === "slide"
              ? <Slide busy={busy} disabled={pin.length !== 4} onDone={() => { if (pin.length === 4 && !busy) onPay(pin); }}>Slide to {cta.charAt(0).toLowerCase()}{cta.slice(1)}</Slide>
              : <Btn type="submit" busy={busy} disabled={pin.length !== 4}>{cta}</Btn>}
          </>
        ) : <Btn onClick={onPin}>Set my PIN to continue</Btn>}
      {onBack ? <Btn tone="plain" className="h-10" disabled={busy} onClick={onBack}>Change details</Btn> : null}
      {refusal ? <Notice e={refusal} {...(onAmount ? { onAmount } : {})} /> : null}
    </form>
  );
}

/** `seq` goes up each time the form is asked for, so a form asked for again starts fresh with the new details. */
export function SendSheet({ open, onClose, prefill, seq = 0 }: { open: boolean; onClose: () => void; prefill: Prefill; seq?: number }) {
  return <Sheet open={open} onClose={onClose} title="Send money">{open ? <Send key={seq} prefill={prefill} onClose={onClose} /> : null}</Sheet>;
}
function Send({ prefill, onClose }: { prefill: Prefill; onClose: () => void }) {
  const act = useAct(), { scope, refresh, report } = useBank();
  const tok = scope.token ? { token: scope.token } : {};
  const loadBanks = useFn("banks", useServerFn(hostedBanks)), preview = useFn("transfer.preview", useServerFn(hostedPreviewTransfer)), send = useFn("transfer.send", useServerFn(hostedSendMoney));
  const [banks, setBanks] = useState<{ code: string; name: string }[] | null>(null);
  const [saved, setSaved] = useState<Beneficiary[]>([]);
  const [bank, setBank] = useState(prefill.bank_code ?? "");
  const [account, setAccount] = useState(prefill.account_number ?? "");
  const [amount, setAmount] = useState(prefill.amount ?? "");
  const [note, setNote] = useState(prefill.note ?? "");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [confirm, setConfirm] = useState<{ account_name: string; session_id: string; fee: string; total: string; key: string } | null>(null);
  const [sent, setSent] = useState<{ body: string; status: string } | null>(null);

  useEffect(() => {
    let live = true;
    loadBanks({ data: tok }).then((list) => {
      if (!live) return;
      setBanks(list);
      if (prefill.bank_code && list.some((b) => b.code === prefill.bank_code)) { setBank(prefill.bank_code); return; }
      const want = prefill.bank_name?.toLowerCase().trim();
      const hit = want ? list.find((b) => b.name.toLowerCase().includes(want)) : undefined;
      if (hit) setBank(hit.code);
    }, () => { if (live) setBanks([]); });
    act("beneficiaries.list", {}).then((r) => {
      if (live && r && Array.isArray(r.items)) setSaved((r.items as Beneficiary[]).slice(0, 4));
    }, () => {});
    return () => { live = false; };
    // Loaded once when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function check(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await preview({ data: { ...tok, payment: { bank_code: bank, account_number: account, amount } } });
      if (r.ok) { setConfirm({ ...r, key: newKey() }); report("awaiting_approval"); } else setRefusal(r.explained);
    } catch { setRefusal({ title: "We couldn't check that", body: "Check your connection and try again. Nothing was sent.", nothingMoved: true, actions: [] }); }
    setBusy(false);
  }
  async function go(pin: string) {
    if (busy || !confirm) return;
    setBusy(true); setRefusal(null);
    try {
      const bankName = banks?.find((b) => b.code === bank)?.name;
      const r = await send({ data: { ...tok, payment: { bank_code: bank, account_number: account, amount, session_id: confirm.session_id, narration: note, ...(bankName ? { bank_name: bankName } : {}), account_name: confirm.account_name, pin, key: confirm.key } } });
      if (r.ok) { void refresh(); report("completed", { outcome: r.status === "successful" ? "successful" : "pending" }, { amount: Number(amount), fee: Number(confirm.fee), total: Number(confirm.total), currency: "NGN" }); setSent({ status: r.status, body: r.status === "successful" ? `${naira(amount)} sent to ${confirm.account_name}.` : `${naira(amount)} to ${confirm.account_name} is on its way. It will show in your activity.` }); }
      else { setRefusal(r.explained); report("failed", { reason: "refused", nothingMoved: r.explained.nothingMoved }); }
    } catch { setRefusal(lost); report("failed", { nothingMoved: false }); }
    setBusy(false);
  }
  const again = (a: string) => { setAmount(a); setConfirm(null); setRefusal(null); report("prepared"); };

  if (sent) return <Success title={sent.status === "successful" ? "Money sent" : "Transfer pending"} body={sent.body} onDone={onClose} />;
  if (confirm) {
    return <Confirm busy={busy} refusal={refusal} cta={`Send ${naira(amount)}`} onPay={(pin) => { void go(pin); }} onBack={() => { setConfirm(null); setRefusal(null); report("prepared"); }} onAmount={again}
      rows={[["To", confirm.account_name], ["Account", account], ["Amount", naira(amount)], ["Fee", naira(confirm.fee)], ["Total", naira(confirm.total), true]]} />;
  }
  return (
    <form onSubmit={(e) => { void check(e); }} className="flex flex-col gap-4">
      {saved.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-[12.5px] font-semibold text-muted-foreground">Recent recipients</p>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {saved.map((b) => (
              <button key={b.id} type="button" onClick={() => { setBank(b.bank_code); setAccount(b.account_number); }}
                className={cx("qb-press flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-[13px] font-semibold transition-colors",
                  bank === b.bank_code && account === b.account_number ? "border-foreground bg-foreground text-background" : "border-border bg-muted text-foreground")}>
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-background/15 text-[11px] font-extrabold">{initialsOf(b.account_name)}</span>
                <span className="max-w-[120px] truncate">{b.account_name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <Pick label="Bank" required value={bank} onChange={(e) => setBank(e.target.value)} disabled={banks === null}>
        <option value="">{banks === null ? "Loading banks…" : banks.length ? "Choose a bank" : "Banks couldn't be loaded"}</option>
        {(banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
      </Pick>
      <Field label="Account number" required inputMode="numeric" maxLength={10} value={account} onChange={(e) => setAccount(digits(e.target.value, 10))} />
      <Field label="Amount (₦)" required inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(money(e.target.value))} className="text-[22px] font-bold tabular-nums" />
      <Field label="Note (optional)" maxLength={60} value={note} onChange={(e) => setNote(e.target.value)} />
      <Btn type="submit" busy={busy} disabled={!bank || account.length !== 10 || !amount}>Continue</Btn>
      {refusal ? <Notice e={refusal} onAmount={again} /> : null}
    </form>
  );
}

const BILL: Record<BillKind, { title: string; who: string; number?: string; done: string }> = {
  airtime: { title: "Buy airtime", who: "Network", done: "Airtime sent" },
  data: { title: "Buy data", who: "Network", done: "Data sent" },
  tv: { title: "Pay for TV", who: "Provider", number: "Decoder or smartcard number", done: "TV paid" },
  power: { title: "Buy electricity", who: "Electricity company", number: "Meter number", done: "Electricity paid" },
};
type Option = { id: string; name: string; logo: string | null };
type Plan = { code: string; name: string; amount: string };

export function BillSheet({ kind, onClose, prefill, seq = 0 }: { kind: BillKind | null; onClose: () => void; prefill: Prefill; seq?: number }) {
  return <Sheet open={kind !== null} onClose={onClose} title={kind ? BILL[kind].title : ""}>{kind ? <Bill key={`${kind}-${seq}`} kind={kind} prefill={prefill} onClose={onClose} /> : null}</Sheet>;
}
function Bill({ kind, prefill, onClose }: { kind: BillKind; prefill: Prefill; onClose: () => void }) {
  const act = useAct(), { refresh, report } = useBank(), meta = BILL[kind];
  const [options, setOptions] = useState<Option[] | null>(null);
  const [who, setWho] = useState("");
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [plan, setPlan] = useState("");
  const [phone, setPhone] = useState(prefill.phone ?? "");
  const [number, setNumber] = useState(prefill.number ?? "");
  const [vend, setVend] = useState<"PREPAID" | "POSTPAID">("PREPAID");
  const [amount, setAmount] = useState(prefill.amount ?? "");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [confirm, setConfirm] = useState<{ key: string; name: string | null } | null>(null);
  const [paid, setPaid] = useState<{ body: string; status: string; token?: string } | null>(null);
  const needsPlan = kind === "data" || kind === "tv", needsPhone = kind === "airtime" || kind === "data";

  useEffect(() => {
    let live = true;
    act("bills.catalog", { kind }).then((r) => {
      if (!live) return;
      const list: Option[] = Array.isArray(r?.options) ? r.options : [];
      setOptions(list);
      const want = prefill.network?.toLowerCase().trim();
      const hit = want ? list.find((n) => n.name.toLowerCase().includes(want)) : undefined;
      if (hit) setWho(hit.id);
    }, () => { if (live) setOptions([]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  useEffect(() => {
    if (!needsPlan || !who) { setPlans(null); setPlan(""); return; }
    let live = true;
    setPlans(null); setPlan("");
    act("bills.plans", { category_id: who }).then((r) => {
      if (!live) return;
      const list: Plan[] = Array.isArray(r?.plans) ? r.plans : [];
      setPlans(list);
      const want = prefill.plan?.toLowerCase().trim();
      const hit = want ? list.find((p) => p.name.toLowerCase().includes(want)) : undefined;
      if (hit) setPlan(hit.code);
    }, () => { if (live) setPlans([]); });
    return () => { live = false; };
    // The plan asked for is chosen once, when the list arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act, who, needsPlan]);

  const chosen = plans?.find((p) => p.code === plan) ?? null;
  const total = needsPlan ? chosen?.amount ?? "" : amount;
  const whoName = options?.find((o) => o.id === who)?.name ?? "";
  const target = needsPhone ? phone : number;
  const ready = Boolean(who && total && Number(total) > 0 && (kind !== "airtime" || airtimeAmountAllowed(total)) && (needsPhone ? /^0[7-9]\d{9}$/.test(phone) : number.length >= 5) && (!needsPlan || chosen));

  async function next(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setRefusal(null);
    if (needsPhone) { setConfirm({ key: newKey(), name: null }); report("awaiting_approval"); return; }
    setBusy(true);
    try {
      const r = await act("bills.check", { category_id: who, number });
      if (r?.ok) { setConfirm({ key: newKey(), name: r.name ?? null }); report("awaiting_approval"); } else setRefusal(r?.explained ?? lost);
    } catch { setRefusal({ title: "We couldn't check that number", body: "Check your connection and try again. Nothing was charged.", nothingMoved: true, actions: [] }); }
    setBusy(false);
  }
  async function pay(pin: string) {
    if (busy || !confirm) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await act("bills.pay", { kind, category_id: who, amount: total, ...(needsPhone ? { phone } : { number }), ...(chosen ? { bundle_code: chosen.code } : {}), ...(kind === "power" ? { vend_type: vend } : {}), pin, key: confirm.key });
      if (r?.ok) {
        void refresh();
        report("completed", { outcome: r.status === "successful" ? "successful" : "pending" }, { amount: Number(total), currency: "NGN" });
        setPaid({ status: r.status, body: `${naira(total)} ${kind === "airtime" ? "airtime" : kind === "data" ? "of data" : kind === "tv" ? "TV subscription" : "of electricity"} for ${target}${r.status === "successful" ? "." : " is on its way."}`, ...(r.token ? { token: r.token } : {}) });
      } else {
        // A definite refusal can be tried again as a new payment; an unclear one keeps its reference so it can't go twice.
        if (r?.explained?.nothingMoved) setConfirm({ ...confirm, key: newKey() });
        setRefusal(r?.explained ?? lost);
        report("failed", { reason: "refused", nothingMoved: r?.explained?.nothingMoved === true });
      }
    } catch { setRefusal(lost); report("failed", { nothingMoved: false }); }
    setBusy(false);
  }

  if (paid) return <Success title={paid.status === "successful" ? meta.done : "Payment pending"} body={paid.body} keep={paid.token ? { label: "Your meter token", value: paid.token } : undefined} onDone={onClose} />;
  if (confirm) {
    return <Confirm busy={busy} refusal={refusal} cta={`Pay ${naira(total)}`} onPay={(pin) => { void pay(pin); }} onBack={() => { setConfirm(null); setRefusal(null); report("prepared"); }}
      rows={[[meta.who, whoName], ...(confirm.name ? [["Name", confirm.name] as [string, ReactNode]] : []), [needsPhone ? "Phone" : meta.number ?? "Number", target], ...(chosen ? [["Plan", chosen.name] as [string, ReactNode]] : []), ["Total", naira(total), true]]} />;
  }
  return (
    <form onSubmit={(e) => { void next(e); }} className="flex flex-col gap-4">
      {options === null ? <Skeleton className="h-[52px]" /> : options.length > 0 && options.length <= 5 ? (
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-muted-foreground">{meta.who}</p>
          <div role="radiogroup" aria-label={meta.who} className="grid grid-cols-2 gap-2">
            {options.map((o) => (
              <button key={o.id} type="button" role="radio" aria-checked={who === o.id} onClick={() => setWho(o.id)} className={cx("qb-press flex h-[52px] items-center gap-2.5 rounded-2xl px-3.5 text-left text-[15px] font-semibold", who === o.id ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-(--qb-shadow)")}>
                {o.logo ? <img src={o.logo} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 shrink-0 rounded-full bg-white object-contain" /> : null}
                <span className="min-w-0 truncate">{o.name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Pick label={meta.who} required value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">{options.length ? "Choose" : "Couldn't be loaded. Try again shortly."}</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Pick>
      )}
      {kind === "power" ? <Segmented label="Meter type" value={vend} onChange={setVend} options={[{ value: "PREPAID", label: "Prepaid" }, { value: "POSTPAID", label: "Postpaid" }]} /> : null}
      {needsPhone ? <Field label="Phone number" required inputMode="numeric" maxLength={11} placeholder="08031234567" value={phone} onChange={(e) => setPhone(digits(e.target.value, 11))} />
        : <Field label={meta.number ?? "Number"} required inputMode="numeric" maxLength={30} value={number} onChange={(e) => setNumber(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 30))} />}
      {needsPlan ? (
        who ? (
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-muted-foreground">Plan</p>
            {plans === null ? <div className="flex flex-col gap-2"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
              : plans.length === 0 ? <p className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">No plans could be loaded. Try again shortly.</p>
              : (
                <div role="radiogroup" aria-label="Plan" className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                  {plans.map((p) => (
                    <button key={p.code} type="button" role="radio" aria-checked={plan === p.code} onClick={() => setPlan(p.code)} className={cx("qb-press grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl px-4 py-3 text-left", plan === p.code ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-(--qb-shadow)")}>
                      <span className="min-w-0 truncate text-[15px] font-medium">{p.name}</span>
                      <span className="shrink-0 text-[15px] font-bold tabular-nums">{naira(p.amount, 0)}</span>
                    </button>
                  ))}
                </div>
              )}
          </div>
        ) : null
      ) : (
        <>
          <Field label="Amount (₦)" required inputMode="numeric" placeholder="0" value={amount} onChange={(e) => setAmount(digits(e.target.value, 7))} className="text-[22px] font-bold tabular-nums" />
          {kind === "airtime" ? <p className="text-[13px] text-muted-foreground">{AIRTIME_MIN_MESSAGE}</p> : null}
          {kind === "airtime" ? <div className="grid grid-cols-4 gap-2">{["100", "500", "1000", "2000"].map((a) => <button key={a} type="button" onClick={() => setAmount(a)} className={cx("qb-press h-10 rounded-xl text-[14px] font-semibold tabular-nums", amount === a ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-(--qb-shadow)")}>{naira(a, 0)}</button>)}</div> : null}
        </>
      )}
      <Btn type="submit" busy={busy} disabled={!ready}>Continue</Btn>
      {refusal ? <Notice e={refusal} /> : null}
    </form>
  );
}

export function PinSheet({ open, onClose, firstPin, hint }: { open: boolean; onClose: () => void; firstPin: boolean; hint: string | null }) {
  return <Sheet open={open} onClose={onClose} title="Your PIN">{open ? <PinSetup firstPin={firstPin} hint={hint} onClose={onClose} /> : null}</Sheet>;
}
function PinSetup({ firstPin, hint, onClose }: { firstPin: boolean; hint: string | null; onClose: () => void }) {
  const { scope, refresh, report } = useBank();
  const tok = scope.token ? { token: scope.token } : {};
  const sendCode = useFn("pin.code", useServerFn(hostedSendPinCode)), save = useFn("pin.set", useServerFn(hostedSetPin)), saveFirst = useFn("pin.first", useServerFn(bankSetFirstPin));
  const [sent, setSent] = useState(firstPin);
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [needCode, setNeedCode] = useState(!firstPin);

  async function request() {
    if (busy) return;
    setBusy(true); setProblem(null);
    try { const r = await sendCode({ data: tok }); if (r.ok) setSent(true); else setProblem(r.message); } catch { setProblem("We couldn't send the code. Check your connection and try again."); }
    setBusy(false);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (pin !== again) { setProblem("The two PINs don't match."); setAgain(""); return; }
    setBusy(true); setProblem(null);
    try {
      const r = needCode ? await save({ data: { ...tok, code, pin } }) : await saveFirst({ data: { pin } });
      if (r.ok) { await refresh(); setDone(true); report("completed", { outcome: "successful" }); }
      else if (!needCode && /emailed code/.test(r.message)) { setNeedCode(true); setSent(false); setProblem(null); }
      else setProblem(r.message);
    } catch { setProblem("Your PIN could not be saved. Try again."); }
    setBusy(false);
  }

  if (done) return <Success title="Your PIN is set" body="You'll enter it to approve every payment." onDone={onClose} />;
  if (!sent) {
    return (
      <div className="flex flex-col gap-5">
        <p className="text-[15px] leading-snug text-muted-foreground">Your PIN approves every payment. To set it, we'll email a code to {hint ?? "the address on your account"} so we know it's you.</p>
        <Btn busy={busy} onClick={() => { void request(); }}>Email me a code</Btn>
        {problem ? <p role="alert" className="text-[14px] text-destructive">{problem}</p> : null}
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { void submit(e); }} className="flex flex-col gap-5">
      {needCode ? <Field label="Code from your email" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(digits(e.target.value, 6))} className="text-center text-[22px] font-bold tracking-[0.4em]" />
        : <p className="text-[15px] leading-snug text-muted-foreground">Choose four digits you'll remember. You'll enter them to approve every payment.</p>}
      <PinDots value={pin} onChange={setPin} label="New 4-digit PIN" autoFocus={!needCode} />
      <PinDots value={again} onChange={setAgain} label="Type it again" />
      <Btn type="submit" busy={busy} disabled={(needCode && code.length !== 6) || pin.length !== 4 || again.length !== 4}>Save my PIN</Btn>
      {needCode ? <Btn tone="plain" className="h-10" disabled={busy} onClick={() => { void request(); }}>Send a new code</Btn> : null}
      {problem ? <p role="alert" className="text-center text-[14px] text-destructive">{problem}</p> : null}
    </form>
  );
}
