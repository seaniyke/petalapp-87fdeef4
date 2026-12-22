import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Download, PenLine, RotateCcw, X } from "lucide-react";
import { quarterAgreement, quarterAgreementFile, quarterAgreementSign } from "@/lib/quarter-console.functions";
import { PAD, Party, agreementBody, partyGaps, signerOf, type AgreementBody, type AgreementParty, type AgreementSignature, type PartyDraft } from "@/lib/quarter-agreement";
import { savePdf } from "./PayInvoice";

type Scope = { partner?: string };
type Result = { result: "signed" | "live" | "invoiced"; number: string; invoice: string | null };

/** The business's side while it is still being typed: blanks stand in for what is missing. */
function partyShown(draft: PartyDraft): AgreementParty {
  const parsed = Party.safeParse(draft);
  if (parsed.success) return parsed.data;
  const blank = (v: string | undefined, fallback: string) => (v && v.trim() ? v.trim() : fallback);
  return draft.kind === "individual"
    ? { kind: "individual", legal_name: blank(draft.legal_name, "Your full legal name"), address: blank(draft.address, "your home address") }
    : { kind: "company", legal_name: blank(draft.legal_name, "Your company's registered name"), reg_number: blank(draft.reg_number, "RC"), address: blank(draft.address, "your registered address"), signer_name: blank(draft.signer_name, "The person signing"), signer_title: blank(draft.signer_title, "Director") };
}

/** Where a signature is drawn with a finger, a pen or a mouse. It is kept as lines, so it stays sharp on paper. */
export function SignPad({ strokes, onChange }: { strokes: number[][]; onChange: (next: number[][]) => void }) {
  const live = useRef<number[] | null>(null);
  const at = (e: ReactPointerEvent<SVGSVGElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - box.left) / box.width) * PAD.width), y = Math.round(((e.clientY - box.top) / box.height) * PAD.height);
    return [Math.max(0, Math.min(PAD.width, x)), Math.max(0, Math.min(PAD.height, y))];
  };
  return (
    <svg className="qa-pad" viewBox={`0 0 ${PAD.width} ${PAD.height}`} role="img" aria-label="Draw your signature here" data-testid="sign-pad"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); live.current = [...p, ...p]; onChange([...strokes, live.current]); }}
      onPointerMove={(e) => {
        if (!live.current) return;
        const [x, y] = at(e), n = live.current.length;
        if (Math.abs(x - (live.current[n - 2] ?? 0)) + Math.abs(y - (live.current[n - 1] ?? 0)) < 4 || n >= 3000) return;
        live.current = [...live.current, x, y];
        onChange([...strokes.slice(0, -1), live.current]);
      }}
      onPointerUp={() => { live.current = null; }} onPointerCancel={() => { live.current = null; }}>
      <line x1="40" y1="250" x2="960" y2="250" className="qa-pad-line" />
      {strokes.map((s, i) => <polyline key={i} points={s.reduce((a, v, j) => a + (j % 2 === 0 ? ` ${v}` : `,${v}`), "").trim()} />)}
    </svg>
  );
}

export function Drawn({ signature, name }: { signature: AgreementSignature | null; name: string }) {
  if (signature?.kind === "drawn") return <svg className="qa-pad qa-pad-still" viewBox={`0 0 ${PAD.width} ${PAD.height}`} role="img" aria-label={`Signature of ${name}`}>{signature.strokes.map((s, i) => <polyline key={i} points={s.reduce((a, v, j) => a + (j % 2 === 0 ? ` ${v}` : `,${v}`), "").trim()} />)}</svg>;
  return <p className="qa-script">{name}</p>;
}

/** The agreement as it reads on paper: who it is between, then each part in order. */
function Paper({ body, children }: { body: AgreementBody; children: React.ReactNode }) {
  return (
    <article className="qa-paper" data-testid="agreement-paper">
      <header className="qa-head">
        <p className="qa-brand"><span aria-hidden="true">Qtr</span>Quarter</p>
        <h1>{body.title}</h1>
        <p className="qa-between">Between {body.quarter.name} and {body.you.name}</p>
      </header>
      <dl className="qa-parties">
        {([["Quarter", body.quarter], ["You", body.you]] as const).map(([label, side]) => (
          <div key={label}><dt>{label}</dt><dd><b>{side.name}</b>{side.lines.map((l) => <span key={l}>{l}</span>)}</dd></div>
        ))}
      </dl>
      <div className="qa-open">{body.opening.map((p) => <p key={p}>{p}</p>)}</div>
      <ol className="qa-parts">
        {body.sections.map((s, i) => (
          <li key={s.heading}>
            <h2><span>{i + 1}</span>{s.heading}</h2>
            <ol>{s.clauses.map((c, j) => <li key={c}><span>{i + 1}.{j + 1}</span><p>{c}</p></li>)}</ol>
          </li>
        ))}
      </ol>
      {children}
    </article>
  );
}

/**
 * The service agreement, read and signed on one screen. A business approved by Quarter signs with the details
 * Quarter reviewed; one that is already live fills its details in first. No witness, no upload, no printing.
 */
export function Agreement({ scope, business }: { scope: Scope; business: string }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterAgreement), signFn = useServerFn(quarterAgreementSign), fileFn = useServerFn(quarterAgreementFile);
  const view = useQuery({ queryKey: ["quarter-agreement", scope.partner ?? null], queryFn: () => load({ data: scope }), staleTime: 0 });
  const [draft, setDraft] = useState<PartyDraft>({});
  const [strokes, setStrokes] = useState<number[][]>([]);
  const [typed, setTyped] = useState(false), [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false), [getting, setGetting] = useState(false), [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const signAt = useRef<HTMLElement>(null), top = useRef<HTMLDivElement>(null);
  const data = view.data && view.data.ok ? view.data : null;

  const filled = useRef(false);
  useEffect(() => {
    if (!data || data.state !== "open" || filled.current) return;
    filled.current = true;
    setDraft(data.draft);
  }, [data]);

  const set = (key: Exclude<keyof PartyDraft, "kind">, value: string) => { setDraft((d) => ({ ...d, [key]: value })); setError(null); };
  const points = strokes.reduce((a, s) => a + s.length / 2, 0);
  async function sign() {
    const gap = partyGaps(draft);
    if (gap) { setError(gap); return; }
    if (!typed && points < 12) { setError("Sign in the box first."); return; }
    if (!agreed) { setError("Tick the box to say you agree."); return; }
    setBusy(true); setError(null);
    try {
      const r = await signFn({ data: { ...scope, party: draft, signature: typed ? { kind: "typed" } : { kind: "drawn", strokes }, agreed: true } });
      if (r.ok) {
        setDone({ result: r.result, number: r.number, invoice: r.invoice });
        await Promise.all([view.refetch(), queryClient.invalidateQueries({ queryKey: ["quarter-console"] })]);
        top.current?.scrollTo({ top: 0, behavior: "smooth" });
      } else setError(r.message);
    } catch { setError("That could not be sent. Check your connection and try again."); }
    setBusy(false);
  }
  async function download() {
    if (getting) return;
    setGetting(true); setError(null);
    try {
      const r = await fileFn({ data: scope });
      if (r.ok) savePdf(r.base64, r.filename); else setError(r.message);
    } catch { setError("That could not be downloaded. Try again."); }
    setGetting(false);
  }

  const signed = data?.state === "signed" ? data : null;
  const open = data?.state === "open" ? data : null;
  const company = draft.kind === "company";
  const input = (key: Exclude<keyof PartyDraft, "kind">, label: string, placeholder: string, auto = "off") => (
    <label className="qa-field"><span>{label}</span><input value={draft[key] ?? ""} onChange={(e) => set(key, e.target.value)} placeholder={placeholder} autoComplete={auto} maxLength={260} /></label>
  );
  const shown = open ? partyShown(draft) : null;

  return (
    <div className="qa" role="dialog" aria-modal="true" aria-label="Service agreement" ref={top}>
      <header className="qa-top">
        <span className="qa-mark" aria-hidden="true">Qtr</span>
        <p>Agreement <span>{business}</span></p>
        {signed ? <button type="button" className="qa-get" onClick={() => { void download(); }} disabled={getting}><Download size={16} aria-hidden="true" />{getting ? "Getting it…" : "Download"}</button> : null}
        <Link to="/dashboard" search={scope} className="qa-close" aria-label="Close"><X size={20} aria-hidden="true" /></Link>
      </header>
      <div className="qa-stage">
        {view.isPending ? <p role="status" className="qa-wait">One moment…</p>
        : !data ? <div className="qa-note"><h1>This isn't available right now.</h1><p>{view.data && !view.data.ok ? view.data.message : "Refresh to try again."}</p><Link to="/dashboard" search={scope} className="qa-btn">Back to your dashboard</Link></div>
        : data.state === "closed" ? <div className="qa-note"><h1>Your agreement opens once you're approved.</h1><p>Apply to go live first. We'll email you the moment it's ready to sign.</p><Link to="/dashboard" search={scope} className="qa-btn">Back to your dashboard</Link></div>
        : signed ? (
          <>
            <section className="qa-done" data-testid="agreement-signed" role="status">
              <span className="qa-tick" aria-hidden="true"><Check size={26} strokeWidth={2.6} /></span>
              <div>
                <h1>{done?.result === "live" ? "Signed. You're live." : done?.result === "invoiced" ? "Signed. One step left." : "Signed."}</h1>
                <p>{done?.result === "invoiced" ? "Your invoice is ready. Pay it by bank transfer and you go live the moment it arrives." : `Agreement ${signed.number}, signed ${signed.signed_on}. Your copy is in your email too.`}</p>
              </div>
              {done?.result === "invoiced" && done.invoice ? <Link to="/dashboard/pay" search={{ ...scope, invoice: done.invoice }} className="qa-btn">Pay your invoice</Link>
                : <Link to="/dashboard" search={scope} className="qa-btn">{done ? "Open your dashboard" : "Back to your dashboard"}</Link>}
            </section>
            {error ? <p role="alert" className="qa-error">{error}</p> : null}
            <Paper body={signed.body}>
              <section className="qa-sign" aria-label="Signatures">
                <h2>Signatures</h2>
                <div className="qa-sides">
                  <div className="qa-side"><p className="qa-who">For Quarter</p><Drawn signature={signed.quarter.signature} name={signed.quarter.name} /><p className="qa-name">{signed.quarter.name}</p><p className="qa-role">{signed.quarter.title}</p><p className="qa-role">{signed.signed_on}</p></div>
                  <div className="qa-side"><p className="qa-who">For you</p><Drawn signature={signed.signature} name={signed.signer.name} /><p className="qa-name">{signed.signer.name}</p><p className="qa-role">{signed.signer.title}</p><p className="qa-role">{signed.signed_on}</p></div>
                </div>
              </section>
            </Paper>
          </>
        ) : open && shown ? (
          <>
            {open.locked ? null : (
              <section className="qa-details" aria-labelledby="qa-details-h">
                <h1 id="qa-details-h">First, who is signing?</h1>
                <div className="qa-kinds" role="radiogroup" aria-label="Signing as">
                  {([["company", "A registered company"], ["individual", "Just me, no company"]] as const).map(([kind, label]) => (
                    <button key={kind} type="button" role="radio" aria-checked={draft.kind === kind} onClick={() => { setDraft((d) => ({ ...d, kind })); setError(null); }}>{label}{draft.kind === kind ? <Check size={16} strokeWidth={2.6} aria-hidden="true" /> : null}</button>
                  ))}
                </div>
                {draft.kind ? (
                  <div className="qa-grid">
                    {input("legal_name", company ? "Registered name" : "Full legal name", company ? "Acme Technologies Limited" : "Ada Ngozi Okafor", company ? "organization" : "name")}
                    {company ? input("reg_number", "CAC number", "RC 1234567") : null}
                    <div className="qa-wide">{input("address", company ? "Registered address" : "Home address", "12 Allen Avenue, Ikeja, Lagos State, Nigeria", "street-address")}</div>
                  </div>
                ) : null}
              </section>
            )}
            <Paper body={agreementBody(shown)}>
              <section className="qa-sign" aria-label="Signatures" ref={signAt}>
                <h2>Signatures</h2>
                <div className="qa-sides">
                  <div className="qa-side"><p className="qa-who">For Quarter</p><Drawn signature={open.quarter.signature} name={open.quarter.name} /><p className="qa-name">{open.quarter.name}</p><p className="qa-role">{open.quarter.title}</p><p className="qa-role">Already signed</p></div>
                  <div className="qa-side qa-mine">
                    <p className="qa-who">For you</p>
                    {typed ? <p className="qa-script" data-testid="typed-signature">{signerOf(shown).name}</p> : <SignPad strokes={strokes} onChange={(next) => { setStrokes(next); setError(null); }} />}
                    <div className="qa-pad-acts">
                      {typed ? null : <button type="button" onClick={() => setStrokes([])} disabled={strokes.length === 0}><RotateCcw size={14} aria-hidden="true" />Clear</button>}
                      <button type="button" onClick={() => { setTyped((t) => !t); setError(null); }}>{typed ? "Draw it instead" : "Type it instead"}</button>
                    </div>
                    {company ? <div className="qa-grid">{input("signer_name", "Your full name", "Ada Okafor", "name")}{input("signer_title", "Your role", "Director", "organization-title")}</div>
                      : <><p className="qa-name">{shown.legal_name}</p><p className="qa-role">Signing for yourself</p></>}
                  </div>
                </div>
                <label className="qa-agree"><input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(null); }} /><span>I have read this agreement and I agree to it{company ? ` for ${shown.legal_name}` : ""}.</span></label>
                {error ? <p role="alert" className="qa-error">{error}</p> : null}
                <button type="button" className="qa-btn qa-submit" disabled={busy} onClick={() => { void sign(); }} data-testid="agreement-sign">{busy ? "Signing…" : "Sign and submit"}</button>
                <p className="qa-small">No witness needed. Your signed copy is emailed to you straight away.</p>
              </section>
            </Paper>
            <button type="button" className="qa-jump" onClick={() => signAt.current?.scrollIntoView({ behavior: "smooth", block: "start" })}><PenLine size={16} aria-hidden="true" />Go to sign</button>
          </>
        ) : null}
      </div>
    </div>
  );
}
