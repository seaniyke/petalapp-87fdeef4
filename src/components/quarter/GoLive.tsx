import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, X } from "lucide-react";
import { quarterApplication, quarterApplicationSave, quarterApplicationSubmit, quarterDomainSearch } from "@/lib/quarter-console.functions";
import { missingDocs, type PublicDoc } from "@/lib/quarter-documents";
import { cleanName, type DomainWay } from "@/lib/quarter-domain";
import { GoLiveDocuments } from "./GoLiveDocuments";
import { BAND_WORDS, CUSTOMER_BANDS, REVIEW_HOURS, answered, firstOpen, openKey, questionsFor, stepOf, type ApplicantKind, type Draft, type QuestionId, type Step } from "@/lib/quarter-golive";

type Scope = { partner?: string };
type TextKey = Exclude<keyof Draft, "confirmed" | "customers" | "party" | "domain_way">;
type Found = { host: string; available: boolean; price: string | null };
const MISSING: Record<QuestionId, string> = {
  party: "Choose whether you're applying as a company or as yourself.", name: "Add the full name.", number: "That doesn't look like a CAC number. Try RC 1234567.", about: "Say what you do, in at least a short sentence.",
  place: "Add your street, city and state.", person: "Add a phone number we can reach.", customers: "Pick how many customers you expect.", website: "That link is too long.", documents: "Add each document that isn't marked optional.",
  domain: "Choose a domain name, or decide later.",
};
const PARTY_WORDS: Record<ApplicantKind, [string, string]> = { company: ["A registered company", "You have a CAC number"], individual: ["Just me", "No company yet"] };
const WAY_WORDS: Record<DomainWay, [string, string]> = { own: ["I have one", "We connect it for you"], buy: ["I need one", "Find it and buy it here"], later: ["Decide later", "Go live on your Quarter link first"] };
const WAYS: DomainWay[] = ["own", "buy", "later"];

/**
 * Going live in two steps: the business itself, then its domain name (one it has, one to buy here, or none yet).
 * A business adding Quarter to its own product keeps its own address, so it has the first step only.
 * Everything is saved as it is typed and nothing is paid here. Once sent, Quarter reviews it within REVIEW_HOURS
 * while the business keeps testing; its domain name is connected once it is live.
 */
export function GoLive({ scope, business }: { scope: Scope; business: string }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterApplication), saveFn = useServerFn(quarterApplicationSave), sendFn = useServerFn(quarterApplicationSubmit), searchFn = useServerFn(quarterDomainSearch);
  const app = useQuery({ queryKey: ["quarter-application", scope.partner ?? null], queryFn: () => load({ data: scope }), staleTime: 0 });
  const [draft, setDraft] = useState<Draft>({});
  const [docs, setDocs] = useState<PublicDoc[]>([]);
  const [step, setStep] = useState<Step>("business");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [bad, setBad] = useState<{ at: string; n: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const solo = draft.party === "individual";

  // What was typed before is put back once, and the application opens on the step still to finish.
  const filled = useRef(false);
  const data = app.data && app.data.ok ? app.data : null;
  useEffect(() => {
    if (!data || filled.current) return;
    filled.current = true;
    setDraft(data.answers); setDocs(data.documents);
    if (data.answers.domain_way === "buy" && data.answers.domain) setQuery(data.answers.domain);
    const open = firstOpen(data.answers, data.documents.map((d) => d.kind));
    setStep(open && data.domain_step ? stepOf(open) : data.domain_step ? "domain" : "business");
  }, [data]);
  // Only a business whose app Quarter runs is asked where customers will find it.
  const asks = data?.domain_step !== false;

  const kinds = docs.map((d) => d.kind);
  const status = sent ? "submitted" : data?.status ?? "none";
  const editing = status === "none" || status === "draft" || status === "changes";

  // Saved as it is typed: a short pause after the last change, and never once it is with Quarter.
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current || !editing) return;
    const timer = window.setTimeout(() => { dirty.current = false; void saveFn({ data: { ...scope, answers: draft } }).catch(() => undefined); }, 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, editing]);
  const change = (next: Draft) => { dirty.current = true; setDraft(next); setError(null); setBad(null); };
  // The answer that stopped the form is brought into view with the reason beside it, never left to be hunted for.
  const lead = (at: string) => setBad((was) => ({ at, n: (was?.n ?? 0) + 1 }));
  const note = (at: string) => (bad?.at === at && error ? <em role="alert" className="qg-error qg-error-in">{error}</em> : null);
  const set = (key: TextKey, value: string) => change({ ...draft, [key]: value });

  useEffect(() => { stage.current?.scrollTo({ top: 0 }); }, [step, status]);
  useEffect(() => {
    if (!bad) return;
    const at = stage.current?.querySelector<HTMLElement>(`[data-q="${bad.at}"]`);
    if (!at) return;
    at.scrollIntoView({ block: "center", behavior: "smooth" });
    at.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
  }, [bad, step]);

  function toDomain(e: FormEvent) {
    e.preventDefault();
    const open = questionsFor(draft.party).find((q) => q.id !== "domain" && !answered(q.id, draft, kinds));
    if (open) { setError(MISSING[open.id]); lead(openKey(open.id, draft) ?? open.id); return; }
    if (!asks) { void send(e); return; }
    setError(null); setStep("domain");
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    if (query.trim().length < 2 || searching) return;
    setSearching(true); setError(null);
    try {
      const r = await searchFn({ data: { ...scope, q: query.trim() } });
      if (r.ok) setFound(r.names); else { setFound(null); setError(r.message); }
    } catch { setError("We couldn't search just now. Try again in a moment."); }
    setSearching(false);
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    // A name typed but not yet tidied is sent as it will be used.
    const { domain: _unasked, ...business } = draft;
    const ready: Draft = !asks ? { ...business, domain_way: "later" } : draft.domain_way === "own" ? { ...draft, domain: cleanName(draft.domain) ?? draft.domain ?? "" } : draft;
    const open = firstOpen(ready, kinds);
    if (open) { if (stepOf(open) === "business") setStep("business"); setError(open === "domain" && ready.domain_way === "own" ? "Enter a domain name you own, such as yourbusiness.com." : open === "domain" && ready.domain_way === "buy" ? "Search, then pick a name." : MISSING[open]); lead(open === "domain" ? (ready.domain_way ? "domain" : "domain_way") : openKey(open, ready) ?? open); return; }
    if (ready.confirmed !== true) { setError("Tick the box to confirm."); return; }
    setBusy(true); setError(null);
    try {
      const r = await sendFn({ data: { ...scope, answers: ready } });
      if (r.ok) { setDraft(ready); setSent(true); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("That could not be sent. Check your connection and try again."); }
    setBusy(false);
  }

  // A company whose application went in before documents were asked for adds them here, without sending again.
  const owed = status === "submitted" && draft.party === "company" ? missingDocs("company", draft.reg_number, kinds).length : 0;
  const late = status === "submitted" && draft.party === "company" && (owed > 0 || (data?.status === "submitted" && data.documents.length < docs.length));
  const input = (key: TextKey, label: string, o: { placeholder?: string; type?: string; mode?: "tel" | "url" | "text"; auto?: string } = {}) => (
    <label className="qg-field" data-q={key}><span>{label}</span>
      <input aria-invalid={bad?.at === key ? true : undefined} value={draft[key] ?? ""} onChange={(e) => set(key, e.target.value)} placeholder={o.placeholder} type={o.type ?? "text"} inputMode={o.mode ?? "text"} autoComplete={o.auto ?? "off"} autoCapitalize={o.mode === "url" ? "none" : undefined} spellCheck={o.mode === "url" ? false : undefined} maxLength={key === "domain" ? 253 : 200} />
      {note(key)}
    </label>
  );
  const way = draft.domain_way, name = cleanName(draft.domain);
  // What the name costs to use is said only once the owner has chosen to use one.
  const feeLine = !data ? null : data.built ? "Using your own domain name is included in your launch." : `Using your own domain name is ${data.domain_fee} once, paid after you're approved.`;
  const after = way === "own" && name ? `We'll connect ${name} as soon as you're live, and email you when it's ready.`
    : way === "buy" && name ? `${name} is paid for once you're live. Then we register it, connect it and email you when it's ready.`
    : "You'll go live on your Quarter link. You can add a domain name any time.";

  return (
    <div className="qg" role="dialog" aria-modal="true" aria-label="Go live">
      {/* One page to fill has no steps to count, so it shows no progress bar. */}
      {editing && !asks ? null : <div className="qg-bar" aria-hidden="true"><i style={{ width: `${!editing ? 100 : step === "business" ? 34 : 67}%` }} /></div>}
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
            {asks ? <p className="qg-hint" data-testid="golive-domain-next">{after}</p> : null}
            <Link to="/dashboard" search={scope} className="qg-ok">Back to your dashboard</Link>
          </div>
        ) : status === "approved" ? (
          <div className="qg-q qg-done">
            <span className="qg-tick" aria-hidden="true"><Check size={30} strokeWidth={2.6} /></span>
            <h1>You're approved.</h1>
            <p className="qg-hint">Your dashboard has the next step.</p>
            <Link to="/dashboard" search={scope} className="qg-ok">Open your dashboard</Link>
          </div>
        ) : status === "declined" ? (
          <div className="qg-q">
            <h1>We can't approve this yet.</h1>
            <p className="qg-hint">{data.note ?? "Reply to our email and we'll talk it through."}</p>
            <Link to="/dashboard" search={scope} className="qg-ok">Back to your dashboard</Link>
          </div>
        ) : step === "business" ? (
          <form key="business" className="qg-q" onSubmit={toDomain} noValidate data-testid="golive-business">
            {status === "changes" && data.note ? <p className="qg-note" role="status"><b>One more thing from Quarter</b>{data.note}</p> : null}
            {asks ? <p className="qg-n">Step 1 of 2</p> : null}
            <h1>Tell us about {business}.</h1>
            <p className="qg-hint">Saved as you go. Nothing to pay now.</p>
            <div className="qg-picks qg-picks-row" role="radiogroup" aria-label="Applying as" data-q="party">
              {(["company", "individual"] as const).map((kind, i) => (
                <button key={kind} type="button" role="radio" aria-checked={draft.party === kind} onClick={() => change({ ...draft, party: kind })}>
                  <kbd aria-hidden="true">{"AB"[i]}</kbd><span>{PARTY_WORDS[kind][0]}<small>{PARTY_WORDS[kind][1]}</small></span>{draft.party === kind ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
            {note("party")}
            {draft.party ? <>
              {input("legal_name", solo ? "Your full legal name" : "Registered business name", { placeholder: solo ? "Ada Ngozi Okafor" : "Acme Technologies Limited", auto: solo ? "name" : "organization" })}
              {solo ? null : input("reg_number", "CAC number", { placeholder: "RC 1234567" })}
              <label className="qg-field" data-q="about"><span>What {business} does</span>
                <textarea rows={2} maxLength={600} aria-invalid={bad?.at === "about" ? true : undefined} value={draft.about ?? ""} onChange={(e) => set("about", e.target.value)} />
                {note("about")}
              </label>
              {input("address_line", solo ? "Home address" : "Business address", { placeholder: "12 Allen Avenue", auto: "street-address" })}
              <div className="qg-two">{input("city", "City", { placeholder: "Ikeja", auto: "address-level2" })}{input("state", "State", { placeholder: "Lagos", auto: "address-level1" })}</div>
              {solo ? input("phone", "Phone number", { placeholder: "0803 000 0000", type: "tel", mode: "tel", auto: "tel" })
                : <div className="qg-two">{input("director_name", "Director or owner", { placeholder: "Ada Okafor", auto: "name" })}{input("phone", "Their phone number", { placeholder: "0803 000 0000", type: "tel", mode: "tel", auto: "tel" })}</div>}
              <p className="qg-sub">Customers you expect in your first three months</p>
              <div className="qg-picks qg-picks-row" role="radiogroup" aria-label="Customers expected" data-q="customers">
                {CUSTOMER_BANDS.map((band, i) => (
                  <button key={band} type="button" role="radio" aria-checked={draft.customers === band} onClick={() => change({ ...draft, customers: band })}>
                    <kbd aria-hidden="true">{"ABCD"[i]}</kbd>{BAND_WORDS[band]}{draft.customers === band ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : null}
                  </button>
                ))}
              </div>
              {note("customers")}
              {input("website", "Website or social page (optional)", { placeholder: "instagram.com/yourbusiness", mode: "url", auto: "url" })}
              {solo ? null : <>
                <p className="qg-sub" data-q="documents">Company documents</p>
                <GoLiveDocuments scope={scope} reg={draft.reg_number} docs={docs} onDocs={(next) => { setDocs(next); setError(null); setBad(null); }} />
                {note("documents")}
              </>}
            </> : null}
            {error && !bad ? <p role="alert" className="qg-error">{error}</p> : null}
            {!asks && draft.party ? <label className="qg-confirm"><input type="checkbox" checked={draft.confirmed === true} onChange={(e) => change({ ...draft, confirmed: e.target.checked })} /><span>Everything I've told Quarter is true, and I can act for {business}.</span></label> : null}
            {asks ? <div className="qg-go"><button type="submit" className="qg-ok">Continue<Check size={16} strokeWidth={2.6} aria-hidden="true" /></button><span>Next: your domain name</span></div>
              : <div className="qg-go"><button type="submit" className="qg-ok" disabled={busy || !draft.party}>{busy ? "Sending…" : "Send application"}</button><span>Nothing to pay now</span></div>}
          </form>
        ) : (
          <form key="domain" className="qg-q" onSubmit={(e) => { void send(e); }} noValidate data-testid="golive-domain">
            <p className="qg-n">Step 2 of 2</p>
            <h1>Your domain name.</h1>
            <p className="qg-hint">Where customers find {business}. We connect it once you're live.</p>
            <div className="qg-picks" role="radiogroup" aria-label="Your domain name" data-q="domain_way">
              {WAYS.filter((w) => w !== "buy" || data.can_buy || way === "buy").map((w, i) => (
                <button key={w} type="button" role="radio" aria-checked={way === w} data-testid={`domain-${w}`}
                  onClick={() => { const { domain: _typed, ...rest } = draft; change({ ...rest, domain_way: w }); setFound(null); }}>
                  <kbd aria-hidden="true">{"ABC"[i]}</kbd><span>{WAY_WORDS[w][0]}<small>{WAY_WORDS[w][1]}</small></span>{way === w ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
            {note("domain_way")}
            {!data.can_buy && !way ? <p className="qg-fine" data-testid="domain-buy-off">Buying a name here isn't available right now. If you don't have one, choose Decide later and add it once you're live.</p> : null}
            {way === "own" ? <>
              {input("domain", "Your domain name", { placeholder: "yourbusiness.com", mode: "url", auto: "off" })}
              <p className="qg-fine">{data.built ? "Your website opens on this name and your app on app. in front of it. " : ""}{feeLine}</p>
            </> : null}
            {way === "buy" ? <>
              <div className="qg-search">
                <label className="qg-field" data-q="domain"><span>Name you'd like</span>
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="yourbusiness" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" maxLength={80} enterKeyHint="search"
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(e); } }} />
                </label>
                <button type="button" className="qg-doc-add" disabled={searching || query.trim().length < 2} onClick={(e) => { void search(e); }}>{searching ? "Searching…" : "Search"}</button>
              </div>
              {found ? (found.some((n) => n.available) ? (
                <ul className="qg-names" aria-label="Names you can buy" data-testid="domain-results">
                  {found.map((n) => (
                    <li key={n.host}>
                      <button type="button" disabled={!n.available} aria-pressed={name === n.host} onClick={() => change({ ...draft, domain: n.host })}>
                        <span>{n.host}<small>{n.available ? `${n.price} for the first year` : "Taken"}</small></span>
                        {name === n.host ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="qg-fine" role="status">Nothing free under that name. Try another.</p>) : name ? <p className="qg-fine" role="status">You picked {name}.</p> : null}
              {note("domain")}
              <p className="qg-fine">You pay for the name once you're live, by bank transfer. We register it and connect it for you. {feeLine}</p>
            </> : null}
            {way === "later" ? <p className="qg-fine">You'll go live on your Quarter link and can add a domain name any time.</p> : null}
            {way ? <label className="qg-confirm"><input type="checkbox" checked={draft.confirmed === true} onChange={(e) => change({ ...draft, confirmed: e.target.checked })} /><span>Everything I've told Quarter is true, and I can act for {business}.</span></label> : null}
            {error && !bad ? <p role="alert" className="qg-error">{error}</p> : null}
            <div className="qg-go">
              <button type="submit" className="qg-ok" disabled={busy || !way}>{busy ? "Sending…" : "Send application"}</button>
              <span>Nothing to pay now</span>
            </div>
            <button type="button" className="qg-back" onClick={() => { setError(null); setStep("business"); }}><ArrowLeft size={15} aria-hidden="true" />Back to your business</button>
          </form>
        )}
      </div>
    </div>
  );
}
