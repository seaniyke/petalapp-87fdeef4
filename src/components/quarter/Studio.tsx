import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, ArrowUpRight, Check, ChevronDown, ChevronUp, Landmark, Mic, Rocket } from "lucide-react";
import { quarterProductBrief, quarterBuildProduct, quarterChangeProduct, quarterInvoiceOpen, quarterKeys, quarterProduct, quarterRewardsDo, quarterStudioSave, quarterUndoChange } from "@/lib/quarter-console.functions";
import { clearFiles, keepFiles, readFiles } from "@/lib/quarter-files";
import { IDEA_MIN, clearIdea, readIdea } from "@/lib/quarter-idea";
import { useAuth } from "@/lib/auth";
import { cleanText, textUntouched, type TextProgress } from "@/lib/saved-progress";
import { useSavedProgress } from "@/lib/use-saved-progress";
import { LaunchPriceLine } from "./LaunchPrice";
import { BRIEF_MAX, PARTS, PART_WORDS, PATH_WORDS, PROGRAM_WORDS, connectionOf, ownProduct, programGuide, programOf, serviceAddress, standaloneOf, servicesLine, shows, type Part, type StartPath } from "@/lib/quarter-plan";
import { toast } from "@/lib/notify";
import { DESK_PART_NAME } from "@/lib/quarter-product-desk";
import { readPractice } from "@/lib/bank-practice";
import { BrandStep } from "./BrandStep";
import { WorkspaceEntry } from "./WorkspaceEntry";
import { IdeaComposer } from "./IdeaComposer";
import { ProductChange } from "./ProductChange";
import { useDeskTalk, useProposal, type Proposal } from "./desk-guide";

type Business = { id: string; name: string; status: string; site_slug: string | null; brief: string | null; parts: Part[] | null; assistant_enabled: boolean; asked_live_at: string | null; launch_paid_at: string | null; card_float?: boolean; path: StartPath; logo_url: string | null; brand_color: string | null; venture?: boolean; webhook_url: string | null; embed_origins: string[]; support_agent_id: string | null };
/** What going live costs and how far a preview bank may still go, as the server worked it out. */
type Launch = { fee_usd: string | null; available: boolean; paid: boolean; paid_at: string | null; customers: number; slots_left: number | null };
/** Where the go-live application stands, and the invoice that follows approval of a built product. */
export type GoLiveFacts = { documents_missing?: number; agreement: { number: string; signed_at: string } | null; status: string; note: string | null; submitted_at: string | null; invoice: { id: string; number: string; status: string } | null };
const FOLD_KEY = "quarter-talk-small";
const NO_TEXT: TextProgress = { text: "" };

/**
 * A business still setting up sees the steps of the path it chose (launch the ready-made app, build a new
 * product, or add Quarter to a product it has), with its own bank beside it to try where Quarter runs the app.
 * The path is chosen once, when the business is created. Building is two steps with one main button each: save the idea, then build it. Once it is live there is nothing left to set up: the same card is only its assistant and a way
 * into its bank. What customers get is switched in Set up, and a price is shown only when the owner taps to launch.
 */
export function Studio({ partner, scope, launch, golive }: { partner: Business; scope: { partner?: string }; launch: Launch | null; golive: GoLiveFacts | null }) {
  const queryClient = useQueryClient();
  const { talk, chat, ask, cofounder, opening, dock } = useDeskTalk();
  // What the co-founder suggested switching, waiting for the owner's yes or no.
  const [suggested, setSuggested] = useState<Proposal | null>(null);
  const saveFn = useServerFn(quarterStudioSave), openFn = useServerFn(quarterInvoiceOpen);
  const navigate = useNavigate();
  // This screen is only drawn in the browser, after sign-in, so the saved choice can be read straight away.
  const [small, setSmall] = useState(() => { try { return typeof window !== "undefined" && window.localStorage.getItem(FOLD_KEY) === "1"; } catch { return false; } });
  const fold = (on: boolean) => { setSmall(on); try { if (on) window.localStorage.setItem(FOLD_KEY, "1"); else window.localStorage.removeItem(FOLD_KEY); } catch { /* private browsing: not remembered */ } };
  // Words typed and not sent yet are kept for this business, so a reload or another device does not lose them.
  const { user } = useAuth();
  const typing = useSavedProgress({ place: `studio-idea:${partner.id}`, user: user?.id, start: NO_TEXT, clean: cleanText, untouched: textUntouched });
  const text = typing.value.text;
  const setTyping = typing.set;
  const setText = useCallback((next: string) => setTyping({ text: next }), [setTyping]);
  const [rewrite, setRewrite] = useState(false);
  const [busy, setBusy] = useState(false);
  // The launch price stays out of sight until the owner asks for it.
  const [pricing, setPricing] = useState(false);
  const live = partner.status === "active";
  // What it built is what it is: a thrift app with cards switched on is never "Cards only".
  const own = ownProduct(partner);
  const program = own ? null : programOf(partner.parts);
  const view = standaloneOf(partner.parts, own) ?? undefined;
  const standalone = view !== undefined;
  const nameOfProgram = program ? PROGRAM_WORDS[program].name : "Your services";
  // The bank beside the box is drawn again after each change, so it always shows what was just saved.
  const [stamp, setStamp] = useState(0);

  // Pictures and files attached on the front page before signing in. They are kept in this browser only.
  const [kept, setKept] = useState<File[]>([]);
  useEffect(() => { let here = true; void readFiles().then((f) => { if (here) setKept(f); }); return () => { here = false; }; }, []);

  async function save(change: { brief?: string; parts?: Part[]; helper?: boolean; savings?: boolean; akawo?: boolean; path?: StartPath }): Promise<boolean> {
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
    // The first words, or a change of mind, are kept as what this business is building; nothing is built until the
    // owner says so. The services stay as they are: they are chosen in Set up, never guessed from the words here.
    if (!live) { await saveIdea(); return; }
    if (ask(said)) setText(""); else toast.error("One moment. The last answer is still on its way.");
  }
  async function saveIdea() {
    const said = text.trim();
    if (said.length < IDEA_MIN || busy) return;
    if (await save({ brief: said, parts: PARTS.filter((p) => shows(partner.parts, p)) })) { setText(""); setRewrite(false); }
  }
  // Launching opens the product's invoice and goes straight to its bank transfer; the product is launched when it is paid.
  async function pay() {
    setBusy(true);
    try {
      const r = await openFn({ data: { ...scope, kind: "launch" } });
      if (r.ok) { await navigate({ to: "/dashboard/pay", search: { ...scope, invoice: r.invoice } }); return; }
      toast.error(r.message);
    } catch { toast.error("That could not be sent. Try again."); }
    setBusy(false);
  }

  // The business's own built product. While it is being built this asks again by itself, which also moves it on.
  const productFn = useServerFn(quarterProduct), buildFn = useServerFn(quarterBuildProduct);
  const built = useQuery({
    queryKey: ["quarter-product", partner.id], queryFn: () => productFn({ data: scope }),
    refetchInterval: (q) => (q.state.data?.product?.state === "building" || q.state.data?.change?.latest?.state === "working" ? 20_000 : false),
  });
  const product = built.data?.product ?? null;
  const briefFn = useServerFn(quarterProductBrief);
  const briefs = useQuery({ queryKey: ["quarter-venture", partner.id], queryFn: () => briefFn({ data: scope }), enabled: partner.path === "build" && !live, refetchInterval: 15_000 });
  const ventureFacts = briefs.data?.ok ? briefs.data : null;
  const approved = ventureFacts?.approved ?? null;
  const venture = partner.venture || ventureFacts?.venture === true;
  const shaping = venture && !approved && Boolean(partner.brief || ventureFacts?.status === "drafting");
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

  // The co-founder may suggest switching a service, building the product, changing the finished one or undoing its
  // last change. Nothing happens until the owner says yes here, and the server checks every rule again then.
  const answer = useProposal(["set_part", "build_product", "change_product", "undo_change"], (p) => { fold(false); setSuggested(p); });
  const part = suggested?.part ?? null, partName = part ? DESK_PART_NAME[part] : "";
  const changeFn = useServerFn(quarterChangeProduct), undoFn = useServerFn(quarterUndoChange), rewardsDo = useServerFn(quarterRewardsDo);
  async function agree() {
    if (suggested?.change === "build_product") {
      if (await build()) { answer("completed", {}, { value: "Your product is being built" }); setSuggested(null); }
      return;
    }
    if (suggested?.change === "change_product" || suggested?.change === "undo_change") {
      if (busy) return;
      const undoing = suggested.change === "undo_change";
      setBusy(true);
      try {
        const r = undoing ? await undoFn({ data: scope }) : await changeFn({ data: { ...scope, words: suggested.words ?? "" } });
        await queryClient.invalidateQueries({ queryKey: ["quarter-product", partner.id] });
        if (!r.ok) { toast.error(r.message); answer("rejected", { reason: "refused" }, { note: r.message.slice(0, 120) }); setSuggested(null); return; }
        // A change is only accepted here: it is being made, and the version online stays until it passes.
        answer("completed", undoing ? {} : { outcome: "pending" }, { value: undoing ? "The last change was undone" : "The change is being made; the version online stays until it passes" });
        setSuggested(null);
      } catch { toast.error("That could not be sent. Try again."); }
      finally { setBusy(false); }
      return;
    }
    if (!suggested || !part) return;
    const on = suggested.on === true;
    let ok: boolean;
    if (part === "cashback" || part === "referrals") {
      // Rewards keep their own two switches; the amounts and the pool stay under Money.
      setBusy(true);
      try {
        const r = await rewardsDo({ data: { ...scope, action: "switch", body: part === "cashback" ? { cashback: on } : { referral: on } } });
        if (!r.ok) toast.error(r.message);
        ok = r.ok;
        await queryClient.invalidateQueries({ queryKey: ["quarter-rewards"] });
      } catch { toast.error("That could not be saved. Try again."); ok = false; }
      finally { setBusy(false); }
    } else ok = await save(part === "helper" ? { helper: on } : part === "savings" ? { savings: on } : part === "akawo" ? { akawo: on } : { parts: PARTS.filter((p) => (p === part ? on : shows(partner.parts, p))) });
    if (ok) { answer("completed", {}, { value: `${partName} switched ${on ? "on" : "off"}` }); setSuggested(null); }
  }
  function decline() { answer("cancelled"); setSuggested(null); }

  // Whether the owner has opened a practice account in this browser, read again when they come back to this tab.
  const [tried, setTried] = useState(false);
  useEffect(() => {
    const read = () => { try { setTried(readPractice(window.localStorage.getItem(`qb:practice:${partner.id}`)).account !== null); } catch { /* storage is off */ } };
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [partner.id]);
  const [branding, setBranding] = useState(false);
  const keysFn = useServerFn(quarterKeys);
  const keys = useQuery({ queryKey: ["quarter-keys", scope.partner ?? null], queryFn: () => keysFn({ data: scope }), enabled: partner.path === "embed" && partner.status !== "active" });

  // Until the saved product and brief have been read, nothing about the next step is drawn: a guessed heading or
  // action shows one screen and then swaps to another. The card holds its place quietly instead.
  if (partner.status !== "active" && partner.path === "build" && (built.isPending || briefs.isPending)) {
    return (
      <section aria-label="Your studio" aria-busy="true" className="qs qs-settling" data-path="build" data-preview="false" data-testid="talk-settling">
        <div className="qs-sky" aria-hidden="true" />
        <div className="qs-desk" role="status" aria-label="Opening your product">
          <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
        </div>
      </section>
    );
  }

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

  const path = partner.path;
  // Each step is ticked only by what really happened: a look saved, a practice account opened in this browser,
  // a key used. Nothing is ticked for having looked at a screen.
  const branded = Boolean(partner.logo_url || partner.brand_color);
  const link = connectionOf({ keys: keys.data?.keys ?? [] });
  // Only a business building something new describes it here; the other paths have their steps instead.
  const building = !live && path === "build";
  // Launch and Embed while testing: only the steps, one quiet way to ask, and Go live.
  const stepping = !live && path !== "build";
  // The business intelligence could not be reached and no brief was ever begun with it: the owner's own words
  // are enough to build from, so saving them moves on instead of returning to the same box.
  const unreached = venture && !cofounder && !opening && !briefs.isLoading && ventureFacts?.status !== "drafting";
  const writing = building && (!product && (rewrite || (!approved && (!partner.brief || (venture && !unreached)))));
  // The conversation itself is on this screen the moment it is connected; until then, or when it cannot be, the
  // owner's own words are enough to build from.
  const conversing = writing && cofounder !== null;
  const connecting = writing && !cofounder && opening;
  const ready = product?.state === "ready" && product.url ? product : null;
  const paused = ready?.trial.state === "expired";
  // Building goes one step at a time: say it, save it, build it, try it.
  const title = live ? "What do you need?" : standalone ? nameOfProgram : path === "launch" ? "Launch your app." : path === "embed" ? "Add Quarter to your product."
    : shaping && conversing ? "Shaping your product." : approved && !product ? "Ready to build." : writing ? "What are you building?" : ready ? "Your web app is ready." : product ? "Building your product." : "Ready to build?";
  const intro = live ? "Ask about your customers, money or setup." : path === "launch" ? "Three steps, then go live." : path === "embed" ? "Keep your app. Connect only what you came for."
    : shaping && conversing ? "Carry on below, then read and approve your brief." : approved && !product ? "Your brief is approved. One tap builds it." : conversing ? "Type or talk below. Your product takes shape as you go." : connecting ? "One moment." : writing ? "Say it in a sentence or two, then build it." : ready ? "Open your product, try it out, then go live when you're happy." : product ? "We'll email you the moment it's ready to view." : "Check your idea, then build it.";
  const stage = golive?.status ?? "none", owes = golive?.invoice && golive.invoice.status === "open" ? golive.invoice : null;
  const mayLaunch = live && ready !== null && !ready.paid && launch?.available === true && !launch.paid;
  const goLabel = stage === "changes" ? "One more thing needed" : stage === "draft" ? "Finish going live" : "Go live";
  const slots = !live && launch && launch.slots_left !== null ? { used: launch.customers, of: launch.customers + launch.slots_left } : null;
  const bank = partner.site_slug
    ? { to: "/bank/$slug" as const, params: { slug: partner.site_slug }, search: { ...(view ? { view } : {}) }, target: "_blank", rel: "noreferrer" }
    : null;
  // Build has no product to view until the build finishes; Launch shows its ready-made app preview immediately.
  const showPreview = !live && (path === "launch" || (path === "build" && ready !== null));
  // The one thing to do next. With an approved brief it leads the card, above the brief itself.
  const offer = building && (approved || ((!venture || unreached) && partner.brief)) && !writing && !product && built.isSuccess ? (
    <div data-testid="product-offer">
      <button type="button" className="qs-live qs-wide" disabled={busy} onClick={() => { void build(); }}>Build my product</button>
      <p className="qs-slots">Free to build and try. We’ll email you when it’s ready.</p>
    </div>
  ) : null;
  // Before there is a product to launch, going live is not offered: building is the only thing to do.
  const early = building && !ready && stage === "none";
  const productCard = ready?.url ? (
    <div className="qs-launch" data-testid="product-ready">
      <p><b>{paused ? "Preview paused" : "Your web app is ready"}</b><small>{ready.paid ? "Launched." : paused ? "Launch it to bring it back." : `${ready.trial.days_left ?? 14} days left to try it.`}</small></p>
      <a className="qs-live" href={ready.url} target="_blank" rel="noreferrer">{ready.paid || paused ? "Open" : "View your product"}</a>
    </div>
  ) : null;
  // Asking for a change sits right under the finished product. The website online stays until the change passes.
  const changeBox = ready?.url && !paused && built.data?.change ? (
    <ProductChange partnerId={partner.id} user={user?.id} scope={scope} change={built.data.change} refresh={() => queryClient.invalidateQueries({ queryKey: ["quarter-product", partner.id] })} />
  ) : null;
  // The phone app is a step after going live, not part of "your product is ready": it is offered once the owner has applied.
  const phoneApp = ready?.url && !paused && (ready.paid || (stage !== "none" && stage !== "draft")) ? (
    <div className="qs-tracks" data-testid="launch-tracks">
      <p><b>Your phone app</b><small>Optional. Same customer accounts. <Link to="/dashboard/install" hash="phone-app">Prepare app</Link></small></p>
    </div>
  ) : null;
  // Where going live stands, and the one way on. Once a product is built it sits right under "View your product".
  const goLiveState = (
    stage === "submitted" && (golive?.documents_missing ?? 0) > 0 ? (
              <div className="qs-approved" data-testid="golive-state">
                <p className="qs-asked" role="status">In review. We need your company documents.</p>
                <Link to="/dashboard/go-live" search={scope} className="qs-live">Add your documents</Link>
              </div>
            ) : stage === "submitted" ? <p className="qs-asked" role="status" data-testid="golive-state">In review. We'll email you within 48 hours.</p>
              : stage === "approved" && !golive?.agreement ? (
                <div className="qs-approved" data-testid="golive-state">
                  <p className="qs-asked" role="status">You're approved.</p>
                  <Link to="/dashboard/agreement" search={scope} className="qs-live">Sign your agreement</Link>
                </div>
              ) : stage === "approved" && owes ? (
                <div className="qs-approved" data-testid="golive-state">
                  <p className="qs-asked" role="status">You're approved.</p>
                  <Link to="/dashboard/pay" search={{ ...scope, invoice: owes.id }} className="qs-live">Pay and go live</Link>
                </div>
              ) : stage === "declined" ? <p className="qs-asked" role="status" data-testid="golive-state">We couldn't approve this yet. Check your email.</p>
              : building ? (
                // While something is being built, building it is the one main action; going live waits quietly below.
                <Link to="/dashboard/go-live" search={scope} className={ready ? "qs-chief" : "qs-chief qs-soft"} data-testid="golive-state">
                  <i aria-hidden="true"><Rocket size={18} /></i>
                  <span><b>{goLabel}</b><small>Apply when you're ready for real customers</small></span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </Link>
              ) : <Link to="/dashboard/go-live" search={scope} className="qs-live" data-testid="golive-state">{goLabel}</Link>
  );
  const builtReady = building && ready !== null && !live && !writing;
  return (
    <section aria-label={live ? "Your assistant" : "Your studio"} className="qs" data-live={live} data-path={path} data-talking={conversing} data-preview={showPreview} data-testid="talk-card">
      <div className="qs-sky" aria-hidden="true" />
      {live ? <div className="qs-top">
        <span className="qs-label">{live ? "Assistant" : "Studio"}</span>
        <div className="qs-top-actions">
          <p className="qs-pill" data-live={live} data-testid="mode">
            <i aria-hidden="true" />
            <span>{live ? "Live" : "Test mode"}{slots ? <> · <span aria-label={`${slots.used} of ${slots.of} accounts used`}>{slots.used}/{slots.of}<em> accounts</em></span></> : null}</span>
          </p>
          <button type="button" className="qs-fold" onClick={() => fold(true)} aria-expanded aria-label={live ? "Make your assistant smaller" : "Make your studio smaller"}><ChevronUp size={19} aria-hidden="true" /></button>
        </div>
      </div> : null}
      <div className="qs-desk">
        <h2>{title}</h2>
        <p className="qs-intro">{intro}</p>
        {building ? <>{productCard}{changeBox}</> : null}
        {builtReady ? <div className="qs-go-live" data-testid="go-live-first">{goLiveState}{!live ? <LaunchPriceLine scope={scope} /> : null}</div> : null}
        {building ? phoneApp : null}
        {!live && standalone ? <p className="qs-said" data-testid="program-guide"><span>How it works</span>{programGuide(partner.parts, partner.card_float, own)}</p> : null}
        {building && partner.brief && !approved && !writing && !product ? (
          <p className="qs-said" data-testid="kept-idea"><span>Your idea</span>{partner.brief} <button type="button" onClick={() => { setRewrite(true); setText(partner.brief ?? ""); }}>Change</button></p>
        ) : null}
        {building && !product && (!writing || conversing) && kept.length > 0 ? (
          <div className="qs-files" data-testid="kept-files">
            <span>Your attachments</span>
            <ul>{kept.map((f) => <li key={`${f.name}-${f.size}`}>{f.name}</li>)}</ul>
            <button type="button" onClick={() => { setKept([]); void clearFiles(); }}>Remove</button>
          </div>
        ) : null}
        {writing ? <>
          {conversing ? <div className="qs-talkbox" ref={dock} data-testid="live-conversation" />
            : connecting ? <p className="qs-asked" role="status" data-testid="connecting">Getting your studio ready.</p>
            : <IdeaComposer value={text} onChange={setText} onSubmit={() => { void saveIdea(); }} files={kept} onFiles={(files) => { setKept(files); void keepFiles(files); }} busy={busy} submitLabel="Save and continue" minLength={IDEA_MIN} short="Add a little more so we know what to build." />}
          {rewrite && partner.brief ? <button type="button" className="qs-quiet" onClick={() => { setRewrite(false); setText(""); }}>Keep my idea</button> : null}
        </> : null}
        {approved && !product ? <>
          {offer}
          <details className="qs-brief" data-testid="approved-brief">
            <summary><span><b>Your brief</b><small>{approved.brief.product_name}</small></span><ChevronDown size={18} aria-hidden="true" /></summary>
            <p>{approved.brief.summary}</p>
            <dl><dt>For</dt><dd>{approved.brief.audience}</dd><dt>Features</dt><dd>{approved.brief.features.map((f) => f.name).join(", ")}</dd><dt>Money in</dt><dd>{approved.brief.money_in}</dd><dt>Money out</dt><dd>{approved.brief.money_out}</dd><dt>Launch scope</dt><dd>{approved.brief.launch_scope}</dd></dl>
            {approved.brief.open_questions.length ? <details><summary>Open questions</summary><ul>{approved.brief.open_questions.map((q) => <li key={q}>{q}</li>)}</ul></details> : null}
            <button type="button" className="qs-quiet" onClick={() => cofounder?.open()}>Change something</button>
          </details>
          {ventureFacts?.revising ? <p className="qs-slots" role="status">A new version is being shaped. This approved version still stands.</p> : null}
        </> : null}
        {/* A business with its own conversation asks there, typed or spoken; this box is only for one without it. */}
        {live && !cofounder ? <form className="qs-box" onSubmit={(e) => { void send(e); }}>
          <label className="sr-only" htmlFor="qs-say">{writing ? "Describe what you want to build" : "Ask Quarter"}</label>
          <textarea id="qs-say" rows={writing ? 3 : 2} value={text} maxLength={BRIEF_MAX} autoComplete="off" enterKeyHint={writing ? "done" : "send"} placeholder={writing ? "A savings app for market traders, with cards and bill payments" : "Ask Quarter anything"}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          {writing ? (
            <div className="qs-box-row">
              {partner.brief ? <button type="button" className="qs-quiet" onClick={() => { setRewrite(false); setText(""); }}>Keep my idea</button> : null}
              <button type="submit" className="qs-live" disabled={busy || text.trim().length < IDEA_MIN} data-testid="save-idea">Save idea</button>
            </div>
          ) : (
            <div className="qs-box-row">
              <button type="button" className="qs-round" onClick={talk} aria-label="Start talking"><Mic size={19} aria-hidden="true" /></button>
              <button type="submit" className="qs-round qs-go" disabled={busy || text.trim().length < 2} aria-label="Send"><ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" /></button>
            </div>
          )}
        </form> : null}
        {approved ? null : offer}
        {building && product && !ready ? (
          <p className="qs-asked" role="status" data-testid="product-building">
            {product.state === "delayed" ? "Taking longer than usual. We'll email you when it's ready." : "Building now. We'll email you when it's ready."}
          </p>
        ) : null}
        {!live && path === "launch" ? (
          <div data-testid="path-steps">
            <button type="button" className="qs-chief" aria-expanded={branding} onClick={() => setBranding((v) => !v)} data-done={branded} data-testid="step-brand">
              <i aria-hidden="true">{branded ? <Check size={18} strokeWidth={2.6} /> : 1}</i>
              <span><b>Make it yours</b><small>{branded ? "Your look is set" : "Your logo and colour"}</small></span>
              {branding ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
            </button>
            {branding ? <BrandStep partner={partner} scope={scope} onSaved={() => setStamp((n) => n + 1)} /> : null}
            <Link to="/dashboard/settings" search={{ ...scope, tab: "services" as const }} className="qs-chief" data-done={partner.parts !== null} data-testid="step-services">
              <i aria-hidden="true">{partner.parts !== null ? <Check size={18} strokeWidth={2.6} /> : 1}</i>
              <span><b>Choose what customers get</b><small>{servicesLine(partner.parts)}</small></span>
              <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
            {bank ? (
              <Link {...bank} className="qs-chief" data-done={tried} data-testid="step-try">
                <i aria-hidden="true">{tried ? <Check size={18} strokeWidth={2.6} /> : 3}</i>
                <span><b>Try your app</b><small>{tried ? "Tried on this device" : "As a customer, with practice money"}</small></span>
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        ) : null}
        {!live && path === "embed" ? (
          <div data-testid="path-steps">
            <Link to="/dashboard/settings" search={{ ...scope, tab: "services" as const }} className="qs-chief" data-done data-testid="step-services">
              <i aria-hidden="true"><Check size={18} strokeWidth={2.6} /></i>
              <span><b>Choose your services</b><small>{servicesLine(partner.parts)}</small></span>
              <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
            <Link to="/dashboard/install" search={scope} className="qs-chief" data-done={link === "connected"} data-testid="step-connect">
              <i aria-hidden="true">{link === "connected" ? <Check size={18} strokeWidth={2.6} /> : 2}</i>
              <span><b>Connect it to your product</b><small>{link === "connected" ? "Your product reached Quarter" : link === "key" ? "Key made. Make your first call" : "One prompt to paste"}</small></span>
              <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
          </div>
        ) : null}

        {suggested?.change === "build_product" && !product && !building ? (
          <div className="qs-suggest" role="group" aria-label="A suggestion from your business intelligence" data-testid="suggestion">
            <p><small>{cofounder?.name ?? "Your business intelligence"} suggests</small><b>Build your product now</b></p>
            <div>
              <button type="button" className="qs-quiet" disabled={busy} onClick={decline}>Not now</button>
              <button type="button" className="qs-live" disabled={busy} onClick={() => { void agree(); }}>Build it</button>
            </div>
          </div>
        ) : null}
        {(suggested?.change === "change_product" && suggested.words) || suggested?.change === "undo_change" ? (
          <div className="qs-suggest" role="group" aria-label="A suggestion from your business intelligence" data-testid="suggestion">
            <p>
              <small>{cofounder?.name ?? "Your business intelligence"} suggests</small>
              <b>{suggested.change === "undo_change" ? "Undo your last change" : "Change your product"}</b>
              {suggested.change === "change_product" ? <span className="qs-suggest-words">{suggested.words}</span> : null}
              <span className="qs-suggest-note">{suggested.change === "undo_change" ? "Your product goes back to the version before." : "Your product stays as it is until the change is ready."}</span>
            </p>
            <div>
              <button type="button" className="qs-quiet" disabled={busy} onClick={decline}>Not now</button>
              <button type="button" className="qs-live" disabled={busy} onClick={() => { void agree(); }}>{suggested.change === "undo_change" ? "Undo" : "Make this change"}</button>
            </div>
          </div>
        ) : null}
        {suggested && part ? (
          <div className="qs-suggest" role="group" aria-label="A suggestion from your business intelligence" data-testid="suggestion">
            <p><small>{cofounder?.name ?? "Your business intelligence"} suggests</small><b>Turn {partName} {suggested.on ? "on" : "off"}</b></p>
            <div>
              <button type="button" className="qs-quiet" disabled={busy} onClick={decline}>Not now</button>
              <button type="button" className="qs-live" disabled={busy} onClick={() => { void agree(); }}>Turn {suggested.on ? "on" : "off"}</button>
            </div>
          </div>
        ) : null}

        {/* Questions never share the idea box. A business with its own business intelligence asks there; one
            without it yet gets Quarter's helper to type or talk to. Neither shows while the idea is being written. */}
        {building && partner.brief && !writing && !cofounder ? (
          <div className="qs-ask" data-testid="ask-quarter">
            <p><b>Ask Quarter</b><small>Questions, services and going live</small></p>
            <button type="button" className="qs-ask-chat" onClick={() => chat()}>Chat</button>
            <button type="button" className="qs-round" onClick={talk} aria-label="Start talking"><Mic size={19} aria-hidden="true" /></button>
          </div>
        ) : null}
        {cofounder && !writing ? (
          <WorkspaceEntry name={cofounder.name} compact={stepping} open={cofounder.open} workspace={cofounder.workspace} />
        ) : null}
        {live && path !== "embed" && bank ? (
          <Link {...bank} className="qs-chief" data-testid="open-bank">
            <i aria-hidden="true"><Landmark size={18} /></i>
            <span><b>{standalone ? nameOfProgram : "Your financial app"}</b><small>See it as your customers do</small></span>
            <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
        ) : null}

        {building ? null : <>{productCard}{changeBox}</>}
        {mayLaunch ? pricing ? (
          <div className="qs-suggest" role="group" aria-label="Launch your product" data-testid="launch-price">
            <p><small>One payment, by bank transfer</small><b>Launch for ${launch.fee_usd}</b></p>
            <div>
              <button type="button" className="qs-quiet" disabled={busy} onClick={() => setPricing(false)}>Not now</button>
              <button type="button" className="qs-live" disabled={busy} onClick={() => { void pay(); }}>Pay ${launch.fee_usd}</button>
            </div>
          </div>
        ) : <button type="button" className="qs-live qs-wide" onClick={() => setPricing(true)}>Launch</button> : null}
        {!building && product && !ready ? (
          <p className="qs-asked" role="status" data-testid="product-building">
            {product.state === "delayed" ? "Taking longer than usual. We'll email you when it's ready." : "Building now. We'll email you when it's ready."}
          </p>
        ) : null}

        {live || writing || early || builtReady ? null : (
          <div className="qs-go-live">
            {goLiveState}
            <LaunchPriceLine scope={scope} />
          </div>
        )}
        {live && launch && launch.slots_left !== null ? <p className="qs-slots">{launch.customers} of {launch.customers + launch.slots_left} preview accounts used.</p> : null}
      </div>

      {showPreview ? (
        <aside className="qs-view" aria-label={standalone ? "Your service preview" : "Your financial app preview"}>
          <div className="qs-preview-head"><span>{standalone ? "Preview your service" : "Try your financial app"}</span>{bank ? <Link {...bank} className="qs-open">Open <ArrowUpRight size={15} aria-hidden="true" /></Link> : null}</div>
          <div className="qs-phone">
            <div className="qs-screen">
              {partner.site_slug ? <iframe key={stamp} title={`${partner.name} as your customers see it`} src={serviceAddress(`http://localhost/bank/${partner.site_slug}`, partner.parts, own).replace("http://localhost", "")} loading="lazy" />
                : <p role="status">Getting your preview ready</p>}
            </div>
          </div>
        </aside>
      ) : null}
    </section>
  );
}
