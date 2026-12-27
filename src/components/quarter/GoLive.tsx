import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Check, X } from "lucide-react";
import { quarterApplication, quarterApplicationSave, quarterApplicationSubmit } from "@/lib/quarter-console.functions";
import { missingDocs, type PublicDoc } from "@/lib/quarter-documents";
import { GoLiveDocuments } from "./GoLiveDocuments";
import { BAND_WORDS, CUSTOMER_BANDS, REVIEW_HOURS, answered, firstOpen, questionsFor, type ApplicantKind, type CustomerBand, type Draft, type QuestionId } from "@/lib/quarter-golive";

type Scope = { partner?: string };
type TextKey = Exclude<keyof Draft, "confirmed" | "customers" | "party">;
const MISSING: Record<QuestionId, string> = {
  party: "Pick one.", name: "Add the full name.", number: "That doesn't look like a CAC number. Try RC 1234567.", about: "Tell us a little more, at least a short sentence.",
  place: "Add your street, city and state.", person: "Add a phone number we can reach.", customers: "Pick the closest one.", website: "That link is too long.", documents: "Add each document that isn't marked optional.",
};
const PARTY_WORDS: Record<ApplicantKind, [string, string]> = { company: ["A registered company", "You have a CAC number"], individual: ["Just me", "No company yet"] };

/**
 * The go-live application: one question at a time, Enter to move on, saved as it goes. Nothing is paid here.
 * Once it is sent, Quarter reviews it within REVIEW_HOURS while the business keeps testing.
 */
export function GoLive({ scope, business }: { scope: Scope; business: string }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterApplication), saveFn = useServerFn(quarterApplicationSave), sendFn = useServerFn(quarterApplicationSubmit);
  const app = useQuery({ queryKey: ["quarter-application", scope.partner ?? null], queryFn: () => load({ data: scope }), staleTime: 0 });
  const [draft, setDraft] = useState<Draft>({});
  const [docs, setDocs] = useState<PublicDoc[]>([]);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const qs = questionsFor(draft.party), REVIEW = qs.length, solo = draft.party === "individual";
  const at = (id: QuestionId) => Math.max(0, qs.findIndex((x) => x.id === id));

  // What was typed before is put back once, and the application opens at the first question still to answer.
  const filled = useRef(false);
  const data = app.data && app.data.ok ? app.data : null;
  useEffect(() => {
    if (!data || filled.current) return;
    filled.current = true;
    setDraft(data.answers); setDocs(data.documents);
    const open = firstOpen(data.answers, data.documents.map((d) => d.kind));
    const list = questionsFor(data.answers.party);
    setStep(open ? Math.max(0, list.findIndex((q) => q.id === open)) : list.length);
  }, [data]);

  // Each new question takes the cursor, so the whole thing can be done from the keyboard.
  useEffect(() => { stage.current?.querySelector<HTMLElement>("input:not([type=checkbox]), textarea, [data-first]")?.focus({ preventScroll: true }); }, [step, data]);

  const kinds = docs.map((d) => d.kind);
  const set = (key: TextKey, value: string) => { setDraft((d) => ({ ...d, [key]: value })); setError(null); };
  const keep = (next: Draft) => { void saveFn({ data: { ...scope, answers: next } }).catch(() => undefined); };
  function go(to: number) { setError(null); setStep(Math.max(0, Math.min(REVIEW, to))); }
  function next(e?: FormEvent, with_: Draft = draft) {
    e?.preventDefault();
    const q = questionsFor(with_.party)[step];
    if (!q) return;
    if (!answered(q.id, with_, kinds)) { setError(MISSING[q.id]); return; }
    keep(with_);
    // Fixing what Quarter asked for goes straight back to the last screen once nothing else is missing.
    go(data?.status === "changes" && firstOpen(with_, kinds) === null ? REVIEW : step + 1);
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (draft.confirmed !== true) { setError("Tick the box to confirm."); return; }
    const open = firstOpen(draft, kinds);
    if (open) { go(at(open)); setError(MISSING[open]); return; }
    setBusy(true); setError(null);
    try {
      const r = await sendFn({ data: { ...scope, answers: draft } });
      if (r.ok) { setSent(true); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("That could not be sent. Check your connection and try again."); }
    setBusy(false);
  }

  const status = sent ? "submitted" : data?.status ?? "none";
  // A company whose application went in before documents were asked for adds them here, without sending again.
  const owed = status === "submitted" && draft.party === "company" ? missingDocs("company", draft.reg_number, kinds).length : 0;
  const late = status === "submitted" && draft.party === "company" && (owed > 0 || (data?.status === "submitted" && data.documents.length < docs.length));
  const editing = status === "none" || status === "draft" || status === "changes";
  const shown = editing ? step : REVIEW + 1;
  const input = (key: TextKey, label: string, o: { placeholder?: string; type?: string; mode?: "tel" | "url" | "text"; auto?: string; solo?: boolean } = {}) => (
    <label className="qg-field"><span className={o.solo ? "sr-only" : undefined}>{label}</span>
      <input value={draft[key] ?? ""} onChange={(e) => set(key, e.target.value)} placeholder={o.placeholder} type={o.type ?? "text"} inputMode={o.mode ?? "text"} autoComplete={o.auto ?? "off"} maxLength={200} enterKeyHint="next" />
    </label>
  );
  const frame = (id: string, title: string, hint: string | null, body: ReactNode, ok = "OK") => (
    <form key={id} className="qg-q" onSubmit={next} noValidate>
      <p className="qg-n">{step + 1}<ArrowRight size={13} aria-hidden="true" />{qs.length}</p>
      <h1>{title}</h1>
      {hint ? <p className="qg-hint">{hint}</p> : null}
      {body}
      {error ? <p role="alert" className="qg-error">{error}</p> : null}
      <div className="qg-go"><button type="submit" className="qg-ok">{ok}<Check size={16} strokeWidth={2.6} aria-hidden="true" /></button><span>or press Enter</span></div>
    </form>
  );
  const q = qs[step]?.id;
  const rows: [string, string, QuestionId][] = [
    ["Applying as", draft.party ? PARTY_WORDS[draft.party][0] : "", "party"], [solo ? "Full legal name" : "Registered name", draft.legal_name ?? "", "name"],
    ...(solo ? [] : [["CAC number", draft.reg_number ?? "", "number"] as [string, string, QuestionId]]), ["What you do", draft.about ?? "", "about"],
    [solo ? "Home address" : "Based at", [draft.address_line, draft.city, draft.state].filter(Boolean).join(", "), "place"],
    [solo ? "Phone" : "Run by", (solo ? [draft.phone] : [draft.director_name, draft.phone]).filter(Boolean).join(", "), "person"],
    ["Customers expected", draft.customers && draft.customers in BAND_WORDS ? BAND_WORDS[draft.customers as CustomerBand] : "", "customers"], ["Website", draft.website || "None", "website"],
    ...(solo ? [] : [["Company documents", docs.length ? `${docs.length} added` : "", "documents"] as [string, string, QuestionId]]),
  ];

  return (
    <div className="qg" role="dialog" aria-modal="true" aria-label="Go live">
      <div className="qg-bar" aria-hidden="true"><i style={{ width: `${Math.round((Math.min(shown, REVIEW + 1) / (REVIEW + 1)) * 100)}%` }} /></div>
      <header className="qg-top">
        <span className="qg-mark" aria-hidden="true">Qtr</span>
        <p>Go live <span>· {business}</span></p>
        <Link to="/dashboard" search={scope} className="qg-close" aria-label="Close and finish later"><X size={20} aria-hidden="true" /></Link>
      </header>
      <div className="qg-stage" ref={stage}>
        {app.isPending ? <p role="status" className="qg-wait">One moment…</p>
        : !data ? <div className="qg-q"><h1>This isn't available right now.</h1><p className="qg-hint">{app.data && !app.data.ok ? app.data.message : "Refresh to try again."}</p><Link to="/dashboard" search={scope} className="qg-ok">Back to your dashboard</Link></div>
        : late ? (
          <div className="qg-q" data-testid="golive-documents">
            <p className="qg-n">In review</p>
            <h1>{owed > 0 ? "Add your company documents." : "That's everything. Thank you."}</h1>
            <p className="qg-hint">{owed > 0 ? "We need these to finish your review. A PDF or a clear photo, up to 10 MB each." : "We have your documents and will carry on with your review."}</p>
            <GoLiveDocuments scope={scope} reg={draft.reg_number} docs={docs} onDocs={(next) => { setDocs(next); void queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }} />
            <Link to="/dashboard" search={scope} className="qg-ok">Back to your dashboard</Link>
          </div>
        ) : status === "submitted" ? (
          <div className="qg-q qg-done" data-testid="golive-sent">
            <span className="qg-tick" aria-hidden="true"><Check size={30} strokeWidth={2.6} /></span>
            <h1>Sent. We're on it.</h1>
            <p className="qg-hint">We'll email you within {REVIEW_HOURS} hours. Nothing to pay now, so keep testing your product.</p>
            <Link to="/dashboard" search={scope} className="qg-ok" data-first>Back to your dashboard</Link>
          </div>
        ) : status === "approved" ? (
          <div className="qg-q qg-done">
            <span className="qg-tick" aria-hidden="true"><Check size={30} strokeWidth={2.6} /></span>
            <h1>You're approved.</h1>
            <p className="qg-hint">Your dashboard has the next step.</p>
            <Link to="/dashboard" search={scope} className="qg-ok" data-first>Open your dashboard</Link>
          </div>
        ) : status === "declined" ? (
          <div className="qg-q">
            <h1>We can't approve this yet.</h1>
            <p className="qg-hint">{data.note ?? "Reply to our email and we'll talk it through."}</p>
            <Link to="/dashboard" search={scope} className="qg-ok" data-first>Back to your dashboard</Link>
          </div>
        ) : step >= REVIEW ? (
          <form key="review" className="qg-q" onSubmit={(e) => { void send(e); }} noValidate>
            <p className="qg-n">Last step</p>
            <h1>Ready to send?</h1>
            <dl className="qg-review">
              {rows.map(([label, value, id]) => <div key={label}><dt>{label}</dt><dd>{value || "Not answered"}</dd><button type="button" onClick={() => go(at(id))} aria-label={`Change ${label.toLowerCase()}`}>Change</button></div>)}
            </dl>
            <label className="qg-confirm"><input type="checkbox" checked={draft.confirmed === true} onChange={(e) => { setDraft((d) => ({ ...d, confirmed: e.target.checked })); setError(null); }} /><span>Everything here is true, and I can act for {business}.</span></label>
            {error ? <p role="alert" className="qg-error">{error}</p> : null}
            <div className="qg-go"><button type="submit" className="qg-ok" disabled={busy} data-first>{busy ? "Sending…" : "Send application"}</button><span>Nothing to pay now</span></div>
          </form>
        ) : (
          <>
            {status === "changes" && data.note ? <p className="qg-note" role="status"><b>One more thing from Quarter</b>{data.note}</p> : null}
            {q === "party" ? frame("party", "Are you applying as a company or as yourself?", "Both are welcome. You don't need a company to go live.", (
              <div className="qg-picks" role="radiogroup" aria-label="Applying as">
                {(["company", "individual"] as const).map((kind, i) => (
                  <button key={kind} type="button" role="radio" aria-checked={draft.party === kind} {...(i === 0 ? { "data-first": true } : {})}
                    onClick={() => { const with_ = { ...draft, party: kind }; setDraft(with_); setError(null); window.setTimeout(() => next(undefined, with_), 220); }}>
                    <kbd aria-hidden="true">{"AB"[i]}</kbd><span>{PARTY_WORDS[kind][0]}<small>{PARTY_WORDS[kind][1]}</small></span>{draft.party === kind ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : null}
                  </button>
                ))}
              </div>
            ))
            : q === "name" ? (solo ? frame("name", "What's your full legal name?", "Just as it is on your ID.", input("legal_name", "Full legal name", { placeholder: "Ada Ngozi Okafor", auto: "name", solo: true }))
              : frame("name", "What's your business's registered name?", "Just as it is on your CAC certificate.", input("legal_name", "Registered name", { placeholder: "Acme Technologies Limited", auto: "organization", solo: true })))
            : q === "number" ? frame("number", "What's your CAC number?", "It starts with RC or BN.", input("reg_number", "CAC number", { placeholder: "RC 1234567", solo: true }))
            : q === "documents" ? frame("documents", "Add your company documents.", "A PDF or a clear photo, up to 10 MB each.", <GoLiveDocuments scope={scope} reg={draft.reg_number} docs={docs} onDocs={(next) => { setDocs(next); setError(null); }} />)
            : q === "about" ? frame("about", `What does ${business} do?`, "A sentence or two is plenty.", (
              <label className="qg-field"><span className="sr-only">What you do</span>
                <textarea rows={3} maxLength={600} value={draft.about ?? ""} onChange={(e) => set("about", e.target.value)} enterKeyHint="next"
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
              </label>
            ))
            : q === "place" ? frame("place", solo ? "Where do you live?" : "Where are you based?", null, <>{input("address_line", "Street address", { placeholder: "12 Allen Avenue", auto: "street-address" })}<div className="qg-two">{input("city", "City", { placeholder: "Ikeja", auto: "address-level2" })}{input("state", "State", { placeholder: "Lagos", auto: "address-level1" })}</div></>)
            : q === "person" && solo ? frame("person", "What number can we reach you on?", "We may call it during the review.", input("phone", "Phone number", { placeholder: "0803 000 0000", type: "tel", mode: "tel", auto: "tel", solo: true }))
            : q === "person" ? frame("person", `Who runs ${business}?`, "A director or the owner. We may call this number.", <>{input("director_name", "Full name", { placeholder: "Ada Okafor", auto: "name" })}{input("phone", "Phone number", { placeholder: "0803 000 0000", type: "tel", mode: "tel", auto: "tel" })}</>)
            : q === "customers" ? frame("customers", "How many customers do you expect in your first three months?", "A rough guess is fine.", (
              <div className="qg-picks" role="radiogroup" aria-label="Customers expected">
                {CUSTOMER_BANDS.map((band, i) => (
                  <button key={band} type="button" role="radio" aria-checked={draft.customers === band} {...(i === 0 ? { "data-first": true } : {})}
                    onClick={() => { const with_ = { ...draft, customers: band }; setDraft(with_); setError(null); window.setTimeout(() => next(undefined, with_), 220); }}>
                    <kbd aria-hidden="true">{"ABCD"[i]}</kbd>{BAND_WORDS[band]}{draft.customers === band ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : null}
                  </button>
                ))}
              </div>
            ))
            : frame("website", "Got a website or a social page?", "Optional. Skip it if you don't.", input("website", "Link", { placeholder: "instagram.com/yourbusiness", mode: "url", auto: "url", solo: true }), draft.website ? "OK" : "Skip")}
          </>
        )}
      </div>
      {editing && data ? (
        <footer className="qg-foot">
          <p>{step < REVIEW ? "Saved as you go" : "Check it over"}</p>
          <div>
            <button type="button" aria-label="Previous question" disabled={step === 0} onClick={() => go(step - 1)}><ArrowUp size={18} aria-hidden="true" /></button>
            <button type="button" aria-label="Next question" disabled={step >= REVIEW} onClick={() => next()}><ArrowDown size={18} aria-hidden="true" /></button>
          </div>
        </footer>
      ) : null}
    </div>
  );
}
