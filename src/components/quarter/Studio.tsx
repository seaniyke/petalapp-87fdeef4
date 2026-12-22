import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, ArrowUpRight, ChevronDown, ChevronUp, Mic } from "lucide-react";
import { quarterAskLive, quarterBuildProduct, quarterPayLaunch, quarterProduct, quarterStudioSave } from "@/lib/quarter-console.functions";
import { clearFiles, readFiles } from "@/lib/quarter-files";
import { clearIdea, readIdea } from "@/lib/quarter-idea";
import { BRIEF_MAX, PARTS, PART_WORDS, planFromBrief, shows, type Part } from "@/lib/quarter-plan";
import { toast } from "@/lib/notify";
import { useDeskTalk, useProposal, type Proposal } from "./desk-guide";
import { when } from "./use-console";

type Business = { id: string; name: string; status: string; site_slug: string | null; brief: string | null; parts: Part[] | null; assistant_enabled: boolean; asked_live_at: string | null; launch_paid_at: string | null; cofounder_connecting?: boolean };
/** What going live costs and how far a preview bank may still go, as the server worked it out. */
type Launch = { fee_usd: string | null; available: boolean; paid: boolean; paid_at: string | null; customers: number; slots_left: number | null };
const FOLD_KEY = "quarter-talk-small";
const PART_SHORT: Record<Part, string> = { cards: "Pay by card", crypto: "Buy, hold and send", dollars: "Receive and hold" };

/**
 * The first thing a business sees: say what you are building, and your own bank is beside it. The parts your
 * customers see switch on and off here, and the bank beside it shows the change. It folds down to one row.
 */
export function Studio({ partner, scope, launch }: { partner: Business; scope: { partner?: string }; launch: Launch | null }) {
  const queryClient = useQueryClient();
  const { talk, chat, ask, cofounder } = useDeskTalk();
  // What the co-founder suggested switching, waiting for the owner's yes or no.
  const [suggested, setSuggested] = useState<Proposal | null>(null);
  const saveFn = useServerFn(quarterStudioSave), askFn = useServerFn(quarterAskLive), payFn = useServerFn(quarterPayLaunch);
  // This screen is only drawn in the browser, after sign-in, so the saved choice can be read straight away.
  const [small, setSmall] = useState(() => { try { return typeof window !== "undefined" && window.localStorage.getItem(FOLD_KEY) === "1"; } catch { return false; } });
  const fold = (on: boolean) => { setSmall(on); try { if (on) window.localStorage.setItem(FOLD_KEY, "1"); else window.localStorage.removeItem(FOLD_KEY); } catch { /* private browsing: not remembered */ } };
  const [text, setText] = useState("");
  const [rewrite, setRewrite] = useState(false);
  const [busy, setBusy] = useState(false);
  // The bank beside the box is drawn again after each change, so it always shows what was just saved.
  const [stamp, setStamp] = useState(0);

  // Pictures and files attached on the front page before signing in. They are kept in this browser only.
  const [kept, setKept] = useState<File[]>([]);
  useEffect(() => { let here = true; void readFiles().then((f) => { if (here) setKept(f); }); return () => { here = false; }; }, []);

  async function save(change: { brief?: string; parts?: Part[]; helper?: boolean }): Promise<boolean> {
    setBusy(true);
    try {
      const r = await saveFn({ data: { ...scope, ...change } });
      if (!r.ok) { toast.error(r.message); return false; }
      await queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
      setStamp((n) => n + 1);
      return true;
    } catch { toast.error("That could not be saved. Try again."); return false; }
    finally { setBusy(false); }
  }

  // Once for each business: what they typed on the front page becomes what they are building, and a bank with
  // no short name is given one so there is something to look at.
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (started.current === partner.id) return;
    started.current = partner.id;
    const idea = readIdea();
    if (idea && !partner.brief) void save({ brief: idea }).then((ok) => { if (ok) clearIdea(); });
    else {
      if (idea) { setText(idea); clearIdea(); }
      if (!partner.site_slug) void save({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partner.id]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const said = text.trim();
    if (said.length < 2 || busy) return;
    // The first words, or a change of mind, are kept as what this business is building. Anything after goes to the helper.
    if (!partner.brief || rewrite) { if (await save({ brief: said })) { setText(""); setRewrite(false); } return; }
    if (ask(said)) setText(""); else toast.error("One moment. The last answer is still on its way.");
  }
  const flip = (part: Part) => { void save({ parts: PARTS.filter((p) => (p === part ? !shows(partner.parts, p) : shows(partner.parts, p))) }); };
  async function goLive() {
    setBusy(true);
    try { const r = await askFn({ data: scope }); if (r.ok) await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); else toast.error(r.message); }
    catch { toast.error("That could not be sent. Try again."); }
    setBusy(false);
  }
  // The database settles each launch once, including a product built after the bank address was paid.
  async function pay() {
    setBusy(true);
    try { const r = await payFn({ data: scope }); if (r.ok) await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); else toast.error(r.message); }
    catch { toast.error("That could not be sent. Try again."); }
    setBusy(false);
  }

  // The business's own built product. While it is being built this asks again by itself, which also moves it on.
  const productFn = useServerFn(quarterProduct), buildFn = useServerFn(quarterBuildProduct);
  const built = useQuery({
    queryKey: ["quarter-product", partner.id], queryFn: () => productFn({ data: scope }),
    refetchInterval: (q) => (q.state.data?.product?.state === "building" ? 20_000 : false),
  });
  const product = built.data?.product ?? null;
  useEffect(() => {
    if (built.isSuccess) void queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
  }, [built.isSuccess, product?.state, queryClient]);
  async function build(): Promise<boolean> {
    setBusy(true);
    try {
      const r = await buildFn({ data: scope });
      if (!r.ok) { toast.error(r.message); return false; }
      await queryClient.invalidateQueries({ queryKey: ["quarter-product", partner.id] });
      return true;
    } catch { toast.error("That could not be started. Try again."); return false; }
    finally { setBusy(false); }
  }

  // The co-founder may suggest switching a part, or building the product. Nothing changes until the owner says yes here.
  const answer = useProposal(["set_part", "build_product"], (p) => { fold(false); setSuggested(p); });
  const part = suggested?.part ?? null, partName = part === "helper" ? "Customer helper" : part ? PART_WORDS[part].name : "";
  async function agree() {
    if (suggested?.change === "build_product") {
      if (await build()) { answer("completed", {}, { value: "Your product is being built" }); setSuggested(null); }
      return;
    }
    if (!suggested || !part) return;
    const on = suggested.on === true;
    const ok = await save(part === "helper" ? { helper: on } : { parts: PARTS.filter((p) => (p === part ? on : shows(partner.parts, p))) });
    if (ok) { answer("completed", {}, { value: `${partName} switched ${on ? "on" : "off"}` }); setSuggested(null); }
  }
  function decline() { answer("cancelled"); setSuggested(null); }
  const helped = cofounder?.activity ?? null;

  if (small) {
    return (
      <section aria-label="Talk to Quarter" className="qd-talk qd-talk-small" data-testid="talk-card">
        <button type="button" className="qd-talk-mic" onClick={talk} aria-label="Start talking"><Mic size={20} strokeWidth={1.7} aria-hidden="true" /></button>
        <p className="qd-talk-say">Talk to Quarter</p>
        <button type="button" className="qd-talk-chat" onClick={() => chat()}>Chat</button>
        <button type="button" className="qd-talk-fold" onClick={() => fold(false)} aria-expanded={false} aria-label="Open your studio"><ChevronDown size={20} aria-hidden="true" /></button>
      </section>
    );
  }

  const live = partner.status === "active";
  const existing = partner.brief ? planFromBrief(partner.brief).kind === "existing" : false;
  return (
    <section aria-label="Your studio" className="qs" data-testid="talk-card">
      <div className="qs-sky" aria-hidden="true" />
      <div className="qs-top">
        <span className="qs-label">Studio</span>
        <div className="qs-top-actions">
          <p className="qs-pill" data-live={live}><i aria-hidden="true" />{live ? "Live" : "Test mode"}</p>
          <button type="button" className="qs-fold" onClick={() => fold(true)} aria-expanded aria-label="Make your studio smaller"><ChevronUp size={19} aria-hidden="true" /></button>
        </div>
      </div>
      <div className="qs-desk">
        <h2>{partner.brief ? "Shape your product." : "Start with an idea."}</h2>
        <p className="qs-intro">{partner.brief ? "Tell Quarter what to change." : "Describe it. Your bank is already here."}</p>
        {partner.brief ? (
          <p className="qs-said" data-testid="kept-idea"><span>Your idea</span>{partner.brief} <button type="button" onClick={() => { setRewrite(true); setText(partner.brief ?? ""); document.getElementById("qs-say")?.focus(); }}>Change</button></p>
        ) : null}
        {kept.length > 0 ? (
          <div className="qs-files" data-testid="kept-files">
            <span>Your attachments</span>
            <ul>{kept.map((f) => <li key={`${f.name}-${f.size}`}>{f.name}</li>)}</ul>
            <button type="button" onClick={() => { setKept([]); void clearFiles(); }}>Remove</button>
          </div>
        ) : null}
        <form className="qs-box" onSubmit={(e) => { void send(e); }}>
          <label className="sr-only" htmlFor="qs-say">{!partner.brief || rewrite ? "Describe what you want to build" : "Say what you want done"}</label>
          <textarea id="qs-say" rows={2} value={text} maxLength={BRIEF_MAX} autoComplete="off" enterKeyHint="send" placeholder={!partner.brief || rewrite ? "Describe what you want to build" : "What should Quarter change?"}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <div className="qs-box-row">
            {rewrite ? <button type="button" className="qs-quiet" onClick={() => { setRewrite(false); setText(""); }}>Keep my idea</button> : null}
            <button type="button" className="qs-round" onClick={talk} aria-label="Start talking"><Mic size={19} aria-hidden="true" /></button>
            <button type="submit" className="qs-round qs-go" disabled={busy || text.trim().length < 2} aria-label={!partner.brief || rewrite ? "Save what I am building" : "Send"}><ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" /></button>
          </div>
        </form>

        {cofounder ? (
          <button type="button" className="qs-chief" onClick={cofounder.open} data-testid="open-cofounder">
            <i aria-hidden="true">{cofounder.name.slice(0, 1)}</i>
            <span><b>Talk to {cofounder.name}</b><small>Your co-founder</small></span>
            <ArrowUpRight size={18} aria-hidden="true" />
          </button>
        ) : partner.cofounder_connecting ? (
          <p className="qs-said" data-testid="cofounder-connecting"><span>Your co-founder</span>We're connecting your Custard AI account.</p>
        ) : null}
        {suggested?.change === "build_product" && !product ? (
          <div className="qs-suggest" role="group" aria-label="A suggestion from your co-founder" data-testid="suggestion">
            <p><small>{cofounder?.name ?? "Your co-founder"} suggests</small><b>Build your product now</b></p>
            <div>
              <button type="button" className="qs-quiet" disabled={busy} onClick={decline}>Not now</button>
              <button type="button" className="qs-live" disabled={busy} onClick={() => { void agree(); }}>Build it</button>
            </div>
          </div>
        ) : null}
        {suggested && part ? (
          <div className="qs-suggest" role="group" aria-label="A suggestion from your co-founder" data-testid="suggestion">
            <p><small>{cofounder?.name ?? "Your co-founder"} suggests</small><b>Turn {partName} {suggested.on ? "on" : "off"}</b></p>
            <div>
              <button type="button" className="qs-quiet" disabled={busy} onClick={decline}>Not now</button>
              <button type="button" className="qs-live" disabled={busy} onClick={() => { void agree(); }}>Turn {suggested.on ? "on" : "off"}</button>
            </div>
          </div>
        ) : null}

        {product?.state === "ready" && product.url ? (
          <div className="qs-launch" data-testid="product-ready">
            <p><b>{product.trial.state === "expired" ? "Preview paused" : "Your product is ready"}</b><small>{product.paid ? "Launched and paid for." : product.trial.state === "expired" ? `Pay $${product.price_usd} to bring it back.` : `${product.trial.days_left ?? 14} days left · $${product.price_usd} to launch.`}</small></p>
            <a className="qs-live" href={product.url} target="_blank" rel="noreferrer">Open</a>
          </div>
        ) : null}
        {product?.state === "ready" && product.url && product.trial.state !== "expired" ? (
          <div className="qs-tracks" data-testid="launch-tracks">
            <p><b>Ready on the web</b><small>No store approval needed. Share it today.</small></p>
            <p><b>Your phone app</b><small>Optional. Same customer accounts. <Link to="/dashboard/install" hash="phone-app">Prepare app</Link></small></p>
          </div>
        ) : null}
        {product?.state === "ready" && product.url ? null : product ? (
          <p className="qs-asked" role="status" data-testid="product-building">
            {product.state === "delayed" ? "Taking longer than usual. We'll email you when it's ready." : "Building now. We'll email you when it's ready."}
          </p>
        ) : partner.brief && !existing && built.isSuccess ? (
          <div className="qs-launch" data-testid="product-offer">
            <p><b>Your own website</b><small>Built around your bank. Pay only when you launch.</small></p>
            <button type="button" className="qs-live" disabled={busy} onClick={() => { void build(); }}>Build it</button>
          </div>
        ) : null}

        <div className="qs-parts" role="group" aria-labelledby="qs-parts-h">
          <div className="qs-parts-head"><h3 id="qs-parts-h">Customer features</h3><p>Accounts, transfers, bills and identity included.</p></div>
          <div className="qs-switch-grid">
            {PARTS.map((p) => <Switch key={p} name={PART_WORDS[p].name} does={PART_SHORT[p]} on={shows(partner.parts, p)} busy={busy} onFlip={() => flip(p)} />)}
            <Switch name="Customer helper" does="Answers questions" on={partner.assistant_enabled} busy={busy} onFlip={() => { void save({ helper: !partner.assistant_enabled }); }} />
          </div>
          {helped && helped.conversations_month > 0 ? (
            <p className="qs-helped" data-testid="helper-activity">
              {helped.conversations_month} {helped.conversations_month === 1 ? "conversation" : "conversations"} in 30 days
              {helped.follow_ups > 0 ? ` · ${helped.follow_ups} to follow up` : ""}{helped.open_cases > 0 ? ` · ${helped.open_cases} open` : ""}
            </p>
          ) : null}
        </div>

        {existing ? <Link to="/dashboard/install" search={scope} className="qs-next">Add Quarter to your product <ArrowUpRight size={17} aria-hidden="true" /></Link> : null}
        <div className="qs-go-live">
          {live
            ? product && product.state !== "ready"
              ? <p className="qs-asked" role="status">Your launch price appears when your product is ready.</p>
              : !launch?.available
                ? <p className="qs-asked" role="status">Getting your launch price. Nothing charged.</p>
                : launch.paid
                  ? <p className="qs-asked" role="status">Your own address is paid for.</p>
                  : <div className="qs-launch">
                    <p><b>{product?.state === "ready" ? "Launch your product" : "Use your own address"}</b><small>${launch.fee_usd} in credit + your domain</small></p>
                    <button type="button" className="qs-live" disabled={busy} onClick={() => { void pay(); }}>Launch</button>
                  </div>
            : partner.asked_live_at
              ? <p className="qs-asked" role="status">Go-live requested {when(partner.asked_live_at)}. We're reviewing it.</p>
              : <button type="button" className="qs-live" disabled={busy} onClick={() => { void goLive(); }}>Ask to go live</button>}
          {launch?.slots_left !== null && launch !== null ? <p className="qs-slots">{launch.customers} of {launch.customers + launch.slots_left} preview accounts used.</p> : null}
        </div>
      </div>

      <aside className="qs-view" aria-label="Your bank preview">
        <div className="qs-preview-head"><span>Your bank</span>{partner.site_slug ? <Link to="/bank/$slug" params={{ slug: partner.site_slug }} target="_blank" rel="noreferrer" className="qs-open">Open <ArrowUpRight size={15} aria-hidden="true" /></Link> : null}</div>
        <div className="qs-phone">
          <div className="qs-screen">
            {partner.site_slug ? <iframe key={stamp} title={`${partner.name} as your customers see it`} src={`/bank/${partner.site_slug}`} loading="lazy" />
              : <p role="status">Getting your bank ready</p>}
          </div>
        </div>
      </aside>
    </section>
  );
}

function Switch({ name, does, on, busy, onFlip }: { name: string; does: string; on: boolean; busy: boolean; onFlip: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={busy} className="qs-switch" onClick={onFlip}>
      <span><b>{name}</b><small>{does}</small></span><i aria-hidden="true" />
    </button>
  );
}
