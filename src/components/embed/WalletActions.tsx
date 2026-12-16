import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { hostedAirtimeNetworks, hostedAsk, hostedBanks, hostedBuyAirtime, hostedPreviewTransfer, hostedSendMoney, hostedSendPinCode, hostedSetPin } from "@/lib/bank.functions";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import type { Explained } from "@/server/rails/insights";

type Panel = "send" | "airtime" | "pin" | null;
type Prefill = { amount?: string; account_number?: string; bank_name?: string; phone?: string; network?: string };
type Accent = { style: CSSProperties | undefined; className: string };

const naira = (v: string) => `₦${Number(v).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const card = "rounded-2xl border border-border bg-card p-5";
const label = "text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground";
const field = "mt-1 block h-11 w-full rounded-xl border border-input bg-background px-3 text-base text-foreground outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40";
const button = "inline-flex h-11 w-full items-center justify-center rounded-xl px-5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50";
const quiet = "inline-flex h-11 w-full items-center justify-center rounded-xl border border-border px-5 text-sm font-medium text-card-foreground hover:bg-muted disabled:opacity-50";
const newKey = () => `${crypto.randomUUID().replace(/-/g, "")}`;
const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

/** A refusal in plain words, with the next step as a button. */
function Refusal({ e, onSend, onUpgrade, onPin }: { e: Explained; onSend: (amount: string) => void; onUpgrade: () => void; onPin: () => void }) {
  return (
    <div role="alert" className="mt-4 rounded-xl border border-border bg-muted p-4">
      <p className="text-sm font-semibold text-foreground">{e.title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{e.body}</p>
      {e.actions.length ? (
        <div className="mt-3 flex flex-col gap-2">
          {e.actions.map((a, i) => (
            <button key={i} type="button" className={quiet} onClick={() => { if (a.kind === "send") onSend(a.amount); else if (a.kind === "upgrade") onUpgrade(); else onPin(); }}>{a.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PinField({ value, onChange, id, text = "Your PIN" }: { value: string; onChange: (v: string) => void; id: string; text?: string }) {
  return (
    <label htmlFor={id} className="block text-sm text-foreground">{text}
      <input id={id} type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={value} onChange={(e) => onChange(digits(e.target.value, 4))} className={`${field} tracking-[0.5em]`} />
    </label>
  );
}

export function WalletActions({ token, wallet, accent, onUpgrade }: { token: string | null; wallet: Wallet; accent: Accent; onUpgrade: () => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [prefill, setPrefill] = useState<Prefill>({});
  const [done, setDone] = useState<string | null>(null);
  const scope = token ? { token } : {};
  const pay = wallet.payments;

  function open(p: Panel, fill: Prefill = {}) { setDone(null); setPrefill(fill); setPanel(p); }
  function act(action: string) {
    if (action === "upgrade") onUpgrade();
    else if (action === "set_pin") open("pin");
    else if (action === "send") open("send");
    else if (action === "airtime") open("airtime");
  }
  const finished = (message: string) => { setPanel(null); setDone(message); };

  return (
    <>
      {wallet.insights.length ? (
        <section aria-label="For you" className={card}>
          <p className={label}>For you</p>
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {wallet.insights.map((i) => (
              <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold text-card-foreground">{i.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{i.body}</p>
                {i.action && (i.action !== "set_pin" || pay) ? (
                  <button type="button" onClick={() => act(i.action!)} className="mt-2 text-sm font-semibold text-foreground underline underline-offset-4">
                    {i.action === "upgrade" ? "Upgrade now" : i.action === "set_pin" ? "Set my PIN" : i.action === "send" ? "Send money" : "Buy airtime"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {pay ? (
        <section aria-label="Move money" className={card}>
          <p className={label}>Move money</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button type="button" className={`${button} ${accent.className}`} style={accent.style} onClick={() => open("send")}>Send money</button>
            <button type="button" className={quiet} onClick={() => open("airtime")}>Buy airtime</button>
          </div>
          <button type="button" onClick={() => open("pin")} className="mt-3 text-sm text-muted-foreground underline underline-offset-4">{pay.has_pin ? "Change or reset my PIN" : "Set my PIN"}</button>
          {done ? <p role="status" className="mt-4 rounded-xl bg-muted p-3 text-sm font-medium text-foreground">{done}</p> : null}
          {panel === "send" ? <SendMoney scope={scope} accent={accent} prefill={prefill} hasPin={pay.has_pin} onDone={finished} onUpgrade={onUpgrade} onPin={() => open("pin")} onClose={() => setPanel(null)} /> : null}
          {panel === "airtime" ? <Airtime scope={scope} accent={accent} prefill={prefill} hasPin={pay.has_pin} onDone={finished} onUpgrade={onUpgrade} onPin={() => open("pin")} onClose={() => setPanel(null)} /> : null}
          {panel === "pin" ? <PinSetup scope={scope} accent={accent} hint={pay.email_hint} onDone={() => finished("Your PIN is set. You can now send money and buy airtime.")} onClose={() => setPanel(null)} /> : null}
        </section>
      ) : null}

      {wallet.assistant ? <Assistant scope={scope} accent={accent} canPay={Boolean(pay)} onAction={(type, fill) => { if (type === "upgrade") onUpgrade(); else if (type === "set_pin") open("pin"); else open(type === "send_money" ? "send" : "airtime", fill); }} /> : null}
    </>
  );
}

type PanelProps = { scope: { token?: string }; accent: Accent; prefill: Prefill; hasPin: boolean; onDone: (message: string) => void; onUpgrade: () => void; onPin: () => void; onClose: () => void };

function SendMoney({ scope, accent, prefill, hasPin, onDone, onUpgrade, onPin, onClose }: PanelProps) {
  const router = useRouter();
  const loadBanks = useServerFn(hostedBanks), preview = useServerFn(hostedPreviewTransfer), send = useServerFn(hostedSendMoney);
  const [banks, setBanks] = useState<{ code: string; name: string }[] | null>(null);
  const [bank, setBank] = useState("");
  const [account, setAccount] = useState(prefill.account_number ?? "");
  const [amount, setAmount] = useState(prefill.amount ?? "");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [confirm, setConfirm] = useState<{ account_name: string; session_id: string; fee: string; total: string; key: string } | null>(null);

  useEffect(() => {
    let live = true;
    loadBanks({ data: scope }).then((list) => {
      if (!live) return;
      setBanks(list);
      const want = prefill.bank_name?.toLowerCase().trim();
      const hit = want ? list.find((b) => b.name.toLowerCase().includes(want)) : undefined;
      if (hit) setBank(hit.code);
    }).catch(() => { if (live) setBanks([]); });
    return () => { live = false; };
    // Loaded once when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function check(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await preview({ data: { ...scope, payment: { bank_code: bank, account_number: account, amount } } });
      if (r.ok) setConfirm({ ...r, key: newKey() }); else setRefusal(r.explained);
    } catch { setRefusal({ title: "We couldn't check that", body: "Check your connection and try again. Nothing was sent.", nothingMoved: true, actions: [] }); }
    setBusy(false);
  }
  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy || !confirm) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await send({ data: { ...scope, payment: { bank_code: bank, account_number: account, amount, session_id: confirm.session_id, narration: note, pin, key: confirm.key } } });
      setPin("");
      if (r.ok) { await router.invalidate(); onDone(r.status === "successful" ? `${naira(amount)} sent to ${confirm.account_name}.` : `${naira(amount)} to ${confirm.account_name} is on its way. It will show in your activity.`); return; }
      setRefusal(r.explained);
    } catch { setRefusal({ title: "We couldn't confirm this payment", body: "Check your recent activity before trying again, so it isn't sent twice.", nothingMoved: false, actions: [] }); }
    setBusy(false);
  }
  const again = (a: string) => { setAmount(a); setConfirm(null); setRefusal(null); };

  return (
    <div className="mt-5 border-t border-border pt-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold text-card-foreground">{confirm ? "Check and confirm" : "Send money"}</h2>
        <button type="button" onClick={onClose} className="text-sm text-muted-foreground underline underline-offset-4">Close</button>
      </div>
      {!confirm ? (
        <form onSubmit={(e) => { void check(e); }} className="mt-4 flex flex-col gap-4">
          <label className="block text-sm text-foreground">Bank
            <select required value={bank} onChange={(e) => setBank(e.target.value)} className={field} disabled={banks === null}>
              <option value="">{banks === null ? "Loading banks…" : banks.length ? "Choose a bank" : "Banks couldn't be loaded"}</option>
              {(banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </label>
          <label className="block text-sm text-foreground">Account number
            <input required inputMode="numeric" maxLength={10} value={account} onChange={(e) => setAccount(digits(e.target.value, 10))} className={field} />
          </label>
          <label className="block text-sm text-foreground">Amount (₦)
            <input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 14))} className={field} />
          </label>
          <label className="block text-sm text-foreground">Note (optional)
            <input maxLength={60} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
          </label>
          <button type="submit" disabled={busy || !bank || account.length !== 10 || !amount} className={`${button} ${accent.className}`} style={accent.style}>{busy ? "Checking…" : "Continue"}</button>
        </form>
      ) : (
        <form onSubmit={(e) => { void go(e); }} className="mt-4 flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">To</dt><dd className="min-w-0 truncate text-right font-medium text-card-foreground">{confirm.account_name}</dd>
            <dt className="text-muted-foreground">Account</dt><dd className="text-right tabular-nums text-card-foreground">{account}</dd>
            <dt className="text-muted-foreground">Amount</dt><dd className="text-right tabular-nums text-card-foreground">{naira(amount)}</dd>
            <dt className="text-muted-foreground">Fee</dt><dd className="text-right tabular-nums text-card-foreground">{naira(confirm.fee)}</dd>
            <dt className="font-medium text-card-foreground">Total</dt><dd className="text-right font-semibold tabular-nums text-card-foreground">{naira(confirm.total)}</dd>
          </dl>
          {hasPin ? (
            <>
              <PinField id="send-pin" value={pin} onChange={setPin} />
              <button type="submit" disabled={busy || pin.length !== 4} className={`${button} ${accent.className}`} style={accent.style}>{busy ? "Sending…" : `Send ${naira(amount)}`}</button>
            </>
          ) : <button type="button" className={`${button} ${accent.className}`} style={accent.style} onClick={onPin}>Set my PIN to send</button>}
          <button type="button" className={quiet} disabled={busy} onClick={() => { setConfirm(null); setRefusal(null); }}>Change details</button>
        </form>
      )}
      {refusal ? <Refusal e={refusal} onSend={again} onUpgrade={onUpgrade} onPin={onPin} /> : null}
    </div>
  );
}

function Airtime({ scope, accent, prefill, hasPin, onDone, onUpgrade, onPin, onClose }: PanelProps) {
  const router = useRouter();
  const load = useServerFn(hostedAirtimeNetworks), buy = useServerFn(hostedBuyAirtime);
  const [networks, setNetworks] = useState<{ id: string; name: string }[] | null>(null);
  const [network, setNetwork] = useState("");
  const [phone, setPhone] = useState(prefill.phone ?? "");
  const [amount, setAmount] = useState(prefill.amount ?? "");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Explained | null>(null);
  const [key, setKey] = useState(newKey);

  useEffect(() => {
    let live = true;
    load({ data: scope }).then((list) => {
      if (!live) return;
      setNetworks(list);
      const want = prefill.network?.toLowerCase().trim();
      const hit = want ? list.find((n) => n.name.toLowerCase().includes(want)) : undefined;
      if (hit) setNetwork(hit.id);
    }).catch(() => { if (live) setNetworks([]); });
    return () => { live = false; };
    // Loaded once when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRefusal(null);
    try {
      const r = await buy({ data: { ...scope, payment: { category_id: network, phone, amount, pin, key } } });
      setPin("");
      if (r.ok) { await router.invalidate(); onDone(r.status === "successful" ? `${naira(amount)} airtime sent to ${phone}.` : `${naira(amount)} airtime for ${phone} is on its way.`); return; }
      // A definite refusal can be tried again as a new payment; an unclear one keeps its reference so it can't go twice.
      if (r.explained.nothingMoved) setKey(newKey());
      setRefusal(r.explained);
    } catch { setRefusal({ title: "We couldn't confirm this payment", body: "Check your recent activity before trying again, so it isn't sent twice.", nothingMoved: false, actions: [] }); }
    setBusy(false);
  }

  return (
    <div className="mt-5 border-t border-border pt-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold text-card-foreground">Buy airtime</h2>
        <button type="button" onClick={onClose} className="text-sm text-muted-foreground underline underline-offset-4">Close</button>
      </div>
      <form onSubmit={(e) => { void go(e); }} className="mt-4 flex flex-col gap-4">
        <label className="block text-sm text-foreground">Network
          <select required value={network} onChange={(e) => setNetwork(e.target.value)} className={field} disabled={networks === null}>
            <option value="">{networks === null ? "Loading networks…" : networks.length ? "Choose a network" : "Networks couldn't be loaded"}</option>
            {(networks ?? []).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
        </label>
        <label className="block text-sm text-foreground">Phone number
          <input required inputMode="numeric" maxLength={11} placeholder="08031234567" value={phone} onChange={(e) => setPhone(digits(e.target.value, 11))} className={field} />
        </label>
        <label className="block text-sm text-foreground">Amount (₦)
          <input required inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value, 7))} className={field} />
        </label>
        {hasPin ? (
          <>
            <PinField id="airtime-pin" value={pin} onChange={setPin} />
            <button type="submit" disabled={busy || !network || phone.length !== 11 || !amount || pin.length !== 4} className={`${button} ${accent.className}`} style={accent.style}>{busy ? "Buying…" : amount ? `Buy ${naira(amount)} airtime` : "Buy airtime"}</button>
          </>
        ) : <button type="button" className={`${button} ${accent.className}`} style={accent.style} onClick={onPin}>Set my PIN to buy</button>}
      </form>
      {refusal ? <Refusal e={refusal} onSend={(a) => { setAmount(a.replace(/\.\d+$/, "")); setRefusal(null); }} onUpgrade={onUpgrade} onPin={onPin} /> : null}
    </div>
  );
}

function PinSetup({ scope, accent, hint, onDone, onClose }: { scope: { token?: string }; accent: Accent; hint: string | null; onDone: () => void; onClose: () => void }) {
  const router = useRouter();
  const sendCode = useServerFn(hostedSendPinCode), save = useServerFn(hostedSetPin);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function request() {
    if (busy) return;
    setBusy(true); setProblem(null);
    try { const r = await sendCode({ data: scope }); if (r.ok) setSent(true); else setProblem(r.message); } catch { setProblem("We couldn't send the code. Check your connection and try again."); }
    setBusy(false);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (pin !== again) { setProblem("The two PINs don't match."); return; }
    setBusy(true); setProblem(null);
    try {
      const r = await save({ data: { ...scope, code, pin } });
      if (r.ok) { await router.invalidate(); onDone(); return; }
      setProblem(r.message);
    } catch { setProblem("Your PIN could not be saved. Try again."); }
    setBusy(false);
  }

  return (
    <div className="mt-5 border-t border-border pt-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold text-card-foreground">Your PIN</h2>
        <button type="button" onClick={onClose} className="text-sm text-muted-foreground underline underline-offset-4">Close</button>
      </div>
      {!sent ? (
        <div className="mt-3">
          <p className="text-sm text-muted-foreground">Your PIN approves every payment. To set it, we'll email a code to {hint ?? "the address on your account"} so we know it's you.</p>
          <button type="button" disabled={busy} onClick={() => { void request(); }} className={`${button} ${accent.className} mt-4`} style={accent.style}>{busy ? "Sending…" : "Email me a code"}</button>
        </div>
      ) : (
        <form onSubmit={(e) => { void submit(e); }} className="mt-4 flex flex-col gap-4">
          <label className="block text-sm text-foreground">Code from your email
            <input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(digits(e.target.value, 6))} className={`${field} tracking-[0.3em]`} />
          </label>
          <PinField id="new-pin" value={pin} onChange={setPin} text="New 4-digit PIN" />
          <PinField id="new-pin-again" value={again} onChange={setAgain} text="Type it again" />
          <button type="submit" disabled={busy || code.length !== 6 || pin.length !== 4 || again.length !== 4} className={`${button} ${accent.className}`} style={accent.style}>{busy ? "Saving…" : "Save my PIN"}</button>
          <button type="button" disabled={busy} onClick={() => { void request(); }} className="text-sm text-muted-foreground underline underline-offset-4">Send a new code</button>
        </form>
      )}
      {problem ? <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p> : null}
    </div>
  );
}

function Assistant({ scope, accent, canPay, onAction }: { scope: { token?: string }; accent: Accent; canPay: boolean; onAction: (type: "send_money" | "buy_airtime" | "upgrade" | "set_pin", fill: Prefill) => void }) {
  const ask = useServerFn(hostedAsk);
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<{ type: "send_money" | "buy_airtime" | "upgrade" | "set_pin"; fill: Prefill } | null>(null);
  const NEXT = { send_money: "Open the transfer", buy_airtime: "Open airtime", upgrade: "Upgrade now", set_pin: "Set my PIN" } as const;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (busy || q.length < 2) return;
    setBusy(true); setAsked(q); setReply(null); setNext(null); setText("");
    try {
      const r = await ask({ data: { ...scope, text: q } });
      if (!r.ok) setReply(r.message);
      else {
        setReply(r.reply);
        const a = r.action;
        if (a && a.type !== "none") setNext({ type: a.type, fill: { ...(a.amount ? { amount: a.amount } : {}), ...(a.account_number ? { account_number: a.account_number } : {}), ...(a.bank_name ? { bank_name: a.bank_name } : {}), ...(a.phone ? { phone: a.phone } : {}), ...(a.network ? { network: a.network } : {}) } });
      }
    } catch { setReply("The assistant isn't answering right now. You can still use the buttons above."); }
    setBusy(false);
  }

  return (
    <section aria-label="Assistant" className={card}>
      <p className={label}>Ask or tell me what to do</p>
      <form onSubmit={(e) => { void submit(e); }} className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <label className="sr-only" htmlFor="assistant-q">Your question</label>
        <input id="assistant-q" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={canPay ? "Send 5,000 to 0123456789 at GTBank" : "How much can I send today?"} className={`${field} mt-0`} />
        <button type="submit" disabled={busy || text.trim().length < 2} className={`${button} w-auto ${accent.className}`} style={accent.style}>{busy ? "…" : "Ask"}</button>
      </form>
      {asked ? (
        <div className="mt-4" aria-live="polite">
          <p className="text-sm text-muted-foreground">{asked}</p>
          <p className="mt-2 text-sm text-card-foreground">{busy ? "Looking at your account…" : reply}</p>
          {next ? <button type="button" className={`${quiet} mt-3`} onClick={() => onAction(next.type, next.fill)}>{NEXT[next.type]}</button> : null}
        </div>
      ) : null}
    </section>
  );
}
