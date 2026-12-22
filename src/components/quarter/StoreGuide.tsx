import { Suspense, lazy, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Download, Globe, Smartphone } from "lucide-react";
import { quarterAppPackage, quarterAppPackageStart, quarterStore, quarterStoreAccounts, quarterStorePictures, quarterStoreSave } from "@/lib/quarter-console.functions";
import { StoreDetails, storeNext, type StoreInput } from "@/lib/quarter-store";
import { CopyButton } from "./console-ui";
import { StoreArt } from "./StoreArt";
import { PlaySend, StoreConnection } from "./StoreConnect";

// The bank's own screens are only loaded when the pictures step is opened.
const StoreShots = lazy(() => import("./StoreShots"));
import { field, label, primaryBtn, quietBtn, hint } from "./use-console";
import { Choices } from "./Shell";

const steps = ["Account", "Details", "Package", "Images", "Checks", "Submit"];
const APPLE = "https://developer.apple.com/programs/enroll/";
const GOOGLE = "https://play.google.com/console/signup";
const ext = "inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4";

type Pack = { id: string; state: "ready" | "failed" | "making"; waiting: boolean; marked: boolean; download_url: string | null; message: string | null } | null;

/** Says first that the web product does not wait for any store, and where it is. */
function WebFirst({ web, url }: { web: "live" | "preview" | "paused"; url: string | null }) {
  return <section aria-labelledby="web-first-h" className="qd-web-first" data-testid="web-first">
    <Globe size={21} className="mt-0.5 shrink-0" aria-hidden="true" />
    <div className="min-w-0">
      <h4 id="web-first-h">{!url ? "Your web product comes first." : web === "live" ? "Already live on the web." : web === "paused" ? "Your web preview is paused." : "Already working on the web."}</h4>
      <p>{!url ? "Add your bank's short name above. The stores are optional."
        : web === "live" ? "Customers can join today while the stores review your app."
        : web === "paused" ? "Pay for launch in the studio to switch it back on. Your store work is saved."
        : "Store review never holds up your web product."}</p>
      {url ? <div className="qd-web-address">
        <span data-testid="web-address">{url.replace(/^https:\/\//, "")}</span>
        <span className="flex shrink-0 items-center gap-3">
          <CopyButton text={url} label="Copy" className="text-sm font-semibold underline underline-offset-4" />
          <a href={url} target="_blank" rel="noreferrer" className={ext}>Open<ArrowUpRight size={14} aria-hidden="true" /></a>
        </span>
      </div> : null}
      <p>Same account, balance and cards on web and phone.</p>
    </div>
  </section>;
}

/** A code a phone camera can read, drawn on this device. */
function Code({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode").then((m) => m.toDataURL(text, { margin: 1, width: 360 })).then((url) => { if (live) setSrc(url); }, () => undefined);
    return () => { live = false; };
  }, [text]);
  return src ? <img src={src} alt="Code to open your app on an iPhone" width={132} height={132} className="h-[132px] w-[132px] shrink-0 rounded-xl border border-border bg-card p-1.5" /> : null;
}

/** Trying the app on an iPhone today, without Apple's review: the product opens inside Quarter's own test app. */
function IphoneTest({ test }: { test: { join_url: string | null; open_link: string | null } }) {
  if (!test.join_url) return <div className="qd-store-card" data-testid="iphone-test">
    <p className="qd-store-card-title">Try on iPhone <span>Waiting for Apple</span></p>
    <p className={hint}>Custard Go's public link appears here after Apple releases it. Until then, use Add to Home Screen in Safari.</p>
  </div>;
  if (!test.open_link) return <div className="qd-store-card" data-testid="iphone-test">
    <p className="qd-store-card-title">Try on iPhone <span>Add your short name</span></p>
    <p className={hint}>Your bank's short name under Connect opens it in Custard Go.</p>
  </div>;
  return <div className="qd-store-card" data-testid="iphone-test">
    <p className="qd-store-card-title">Try on iPhone <span>Ready</span></p>
    <p className={hint}>Your real product inside Custard Go. For testing, not the App Store.</p>
    <ol className="mt-3 space-y-3 text-sm">
      <li><span className="font-medium">1. Install Custard Go.</span> Apple asks for TestFlight first.
        <div className="mt-2"><a href={test.join_url} target="_blank" rel="noreferrer" className={`${primaryBtn} gap-2`}>Get Custard Go<ArrowUpRight size={14} aria-hidden="true" /></a></div></li>
      <li><span className="font-medium">2. Open your product.</span> Tap the button or scan with your iPhone.
        <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4"><Code text={test.open_link} /><a href={test.open_link} className={quietBtn}>Open my app</a></div></li>
    </ol>
  </div>;
}

/** One package: what it is, what the builder last said about it, and the one thing to do next. */
function PackageCard({ title, about, pack, ready, blocked, busy, start, file, sent = false }: { title: string; about: string; pack: Pack; ready: string; blocked: string | null; busy: boolean; start: () => void; file: string; sent?: boolean }) {
  const making = pack?.state === "making";
  const state = making ? (pack.waiting ? "Waiting" : "Making") : pack?.state === "ready" ? (sent ? "Sent" : "Ready") : pack?.state === "failed" ? "Try again" : "Not started";
  return <div className="qd-store-card" data-testid={`package-${file}`}>
    <p className="qd-store-card-title">{title}<span data-ready={pack?.state === "ready"}>{state}</span></p>
    <p className={hint}>{about}</p>
    {making ? <p className={hint} role="status">Usually 10 to 20 minutes. You can leave this page.</p> : null}
    {pack?.state === "failed" && pack.message ? <p className={hint} role="status">{pack.message}</p> : null}
    {pack?.state === "ready" ? <p className={hint}>{ready}{pack.marked ? " Preview marked until launch is paid." : ""}</p> : null}
    {blocked && !making ? <p className={hint}>{blocked}</p> : null}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {pack?.state === "ready" && pack.download_url ? <a href={pack.download_url} className={`${primaryBtn} gap-2`} rel="noreferrer"><Download size={14} aria-hidden="true" />Download {file}</a> : null}
      {pack?.state === "ready" && !pack.download_url && !sent ? <p className={hint}>Renewing your download link.</p> : null}
      {!making && !blocked ? <button type="button" className={`${pack?.state === "ready" ? quietBtn : primaryBtn}`} disabled={busy} onClick={start}>{busy ? "Starting…" : pack ? "Make again" : `Make ${title.toLowerCase()}`}</button> : null}
    </div>
  </div>;
}

/** One calm step at a time. Account confirmation is the owner's word, never a claimed store connection. */
export function StoreGuide({ name, scope }: { name: string; scope: { partner?: string } }) {
  const load = useServerFn(quarterStore), save = useServerFn(quarterStoreSave), facts = useServerFn(quarterAppPackage), begin = useServerFn(quarterAppPackageStart), linked = useServerFn(quarterStoreAccounts), pictures = useServerFn(quarterStorePictures);
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["quarter-store", scope.partner ?? null], queryFn: () => load({ data: scope }) });
  const packKey = ["quarter-app-package", scope.partner ?? null];
  const app = useQuery({
    queryKey: packKey, queryFn: () => facts({ data: scope }),
    // Only an unfinished package is worth asking about again.
    refetchInterval: (q) => { const d = q.state.data; return d?.ok && (d.packages.test?.state === "making" || d.packages.store?.state === "making") ? 20_000 : false; },
  });
  const accountsKey = ["quarter-store-accounts", scope.partner ?? null];
  const accounts = useQuery({ queryKey: accountsKey, queryFn: () => linked({ data: scope }) });
  const stores = accounts.data?.ok ? accounts.data : null;
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState<StoreInput>({ platform: "ios", app_name: name.slice(0, 30), description: "", support_email: "", privacy_url: "", account_ready: false, bundle_id: "" });
  const [message, setMessage] = useState("");
  const [packNote, setPackNote] = useState("");
  useEffect(() => { if (query.data?.details) setDetails(query.data.details); }, [query.data]);
  const info = app.data?.ok ? app.data : null;
  // Offer a store ID to start from; nothing is saved until the owner saves.
  const suggested = info?.suggested_bundle_id ?? "";
  useEffect(() => { if (suggested && query.isSuccess && !query.data?.details?.bundle_id) setDetails((d) => (d.bundle_id ? d : { ...d, bundle_id: suggested })); }, [suggested, query.isSuccess, query.data]);
  const mutation = useMutation({
    mutationFn: (d: StoreInput) => save({ data: { ...scope, ...d } }),
    onSuccess: (r) => { setMessage(r.ok ? "Saved." : r.message); if (r.ok) { void client.invalidateQueries({ queryKey: packKey }); void client.invalidateQueries({ queryKey: accountsKey }); } },
    onError: () => setMessage("That could not be saved. Try again."),
  });
  const starting = useMutation({
    mutationFn: (kind: "test" | "store" | "iphone") => begin({ data: { ...scope, kind } }),
    onSuccess: (r) => { setPackNote(r.ok ? "Started. It will appear here when ready." : r.message); void client.invalidateQueries({ queryKey: packKey }); },
    onError: () => setPackNote("That could not be started. Try again."),
  });
  const ios = details.platform === "ios";
  const patch = (v: Partial<StoreInput>) => { setDetails((d) => ({ ...d, ...v })); setMessage(""); };
  function keep() { const p = StoreDetails.safeParse(details); if (!p.success) { setMessage(p.error.issues[0]?.message ?? "Check your details."); return; } mutation.mutate(p.data); }
  if (query.isPending) return <p role="status" className={hint}>Loading your store journey…</p>;
  if (query.isError || !query.data?.ok) return <p role="alert" className={hint}>Your store details could not be loaded. Close and reopen this guide.</p>;
  const savedId = info?.bundle_id ?? "";
  const needsDetails = !savedId ? "Save your app name and store ID in Details first." : null;
  const storeReady = info?.packages.store?.state === "ready";
  const next = storeNext(details, storeReady);
  const linkedNow = ios ? stores?.apple ?? null : stores?.google ?? null;
  const iphoneBlocked = needsDetails ?? (!stores?.apple ? "Connect Apple in Account first." : !info?.paid ? "Pay for launch in the studio first." : !stores.apple.app_found ? "Create this app once in App Store Connect, then check again in Account." : null);
  const sendPictures = async (list: string[]) => {
    try { const r = await pictures({ data: { ...scope, pictures: list } }); void client.invalidateQueries({ queryKey: accountsKey }); return r.ok ? `Sent. ${r.count} pictures are on your Play store page.` : r.message; }
    catch { return "Those could not be sent. Nothing was changed. Try again."; }
  };
  return <div className="qd-store" data-testid="store-guide">
    {info ? <WebFirst web={info.web} url={info.live_url} /> : null}
    <div className="qd-store-head">
      <div className="min-w-0"><h3>Publish your phone app</h3><p>Optional. Save and come back anytime.</p></div>
      <Smartphone size={23} aria-hidden="true" className="shrink-0 text-muted-foreground" />
    </div>
    <Choices label="Choose your app store" value={details.platform} options={[{ id: "ios", label: "Apple" }, { id: "android", label: "Google Play" }]} onPick={(platform) => patch({ platform, account_ready: false })} />
    <nav className="qd-steps" aria-label="App store steps">
      {steps.map((name, i) => <button key={name} type="button" data-on={step === i} aria-current={step === i ? "step" : undefined} onClick={() => setStep(i)}><span>{i + 1}</span>{name}</button>)}
    </nav>
    <div className="qd-store-progress" aria-hidden="true"><div style={{ width: `${(step + 1) / steps.length * 100}%` }} /></div>
    <section className="qd-store-stage" key={`${details.platform}-${step}`} aria-label={`${steps[step]} step`}>
      {step === 0 ? <>
        <h4>Connect your store account.</h4>
        <p className={hint}>{ios ? "Apple verifies you or your business. Organisations also need a D‑U‑N‑S number." : "Google verifies you or your organisation and charges its own $25 registration fee."}</p>
        <a href={ios ? APPLE : GOOGLE} target="_blank" rel="noreferrer" className={ext}>Open {ios ? "Apple enrollment" : "Google Play signup"}<ArrowUpRight size={14} /></a>
        <label className="qd-check"><input type="checkbox" checked={details.account_ready} onChange={(e) => patch({ account_ready: e.target.checked })} /><span>My store account is ready.</span></label>
        <p className={hint}>Store charges are separate. Your web product keeps working.</p>
        {stores ? <StoreConnection key={details.platform} store={ios ? "apple" : "google"} account={linkedNow} ready={stores.ready} bundle={savedId} scope={scope} /> : <p role="status" className={hint}>{accounts.isPending ? "Checking your connection…" : "Your store connection could not be read. Reopen this guide."}</p>}
      </> : null}
      {step === 1 ? <>
        <h4>Your app details.</h4>
        <p className={hint}>What customers see, and where the store reaches you.</p>
        <div className="qd-form-grid">
          <label className={label}>App name<input className={field} maxLength={30} value={details.app_name} onChange={(e) => patch({ app_name: e.target.value })} /></label>
          <label className={label}>Store ID<input className={field} maxLength={100} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="com.yourbusiness.app" disabled={Boolean(info?.store_id_fixed)} value={details.bundle_id} onChange={(e) => patch({ bundle_id: e.target.value.toLowerCase().trim() })} /></label>
        </div>
        <p className={hint}>{info?.store_id_fixed ? "Fixed by your first package." : "Permanent once a store has it. Customers never see it."}</p>
        <label className={label}>Store description<textarea className={`${field} h-auto min-h-32 py-3`} rows={4} maxLength={4000} value={details.description} onChange={(e) => patch({ description: e.target.value })} /></label>
        <div className="qd-form-grid">
          <label className={label}>Support email<input className={field} type="email" value={details.support_email} onChange={(e) => patch({ support_email: e.target.value })} /></label>
          <label className={label}>Privacy policy<input className={field} type="url" placeholder="https://" value={details.privacy_url} onChange={(e) => patch({ privacy_url: e.target.value })} /></label>
        </div>
      </> : null}
      {step === 2 ? <>
        <h4>Your app package.</h4>
        <p className={hint}>Web changes reach your app automatically. Only new phone features need a new package.</p>
        {!info ? <p className={hint} role="status">{app.isPending ? "Checking your packages…" : "Your packages could not be read. Reopen this guide."}</p> : ios ? <>
          <IphoneTest test={info.iphone_test} />
          <PackageCard title="App Store package" file=".ipa" sent pack={info.packages.iphone} busy={starting.isPending} blocked={iphoneBlocked} start={() => { setPackNote(""); starting.mutate("iphone"); }}
            about="Quarter signs it with your Apple account and sends it to TestFlight."
            ready="In App Store Connect now. Add it to your app version after Apple finishes processing." />
          {packNote ? <p role="status" className={hint}>{packNote}</p> : null}
          <p className={hint}>Until Apple approves, customers can use your web product and add it to their home screen.</p>
        </> : <>
          <PackageCard title="Test app" file=".apk" pack={info.packages.test} busy={starting.isPending} blocked={needsDetails} start={() => { setPackNote(""); starting.mutate("test"); }}
            about="Try your app on an Android phone. Not for the store."
            ready="Open the file on an Android phone and allow the install." />
          <PackageCard title="Play Store package" file=".aab" pack={info.packages.store} busy={starting.isPending} blocked={needsDetails ?? (info.paid ? null : "Pay for launch in the studio first.")} start={() => { setPackNote(""); starting.mutate("store"); }}
            about="The signed file for Google Play. Quarter keeps its signing key safe for every update."
            ready="Ready for Testing or Production in Play Console." />
          {packNote ? <p role="status" className={hint}>{packNote}</p> : null}
          <PlaySend connected={Boolean(stores?.google)} packageId={info.packages.store?.state === "ready" ? info.packages.store.id : null} sent={stores?.play.package ?? null} scope={scope} />
        </>}
      </> : null}
      {step === 3 ? <>
        <h4>Your store images.</h4>
        <p className={hint}>Made here from your brand and real app screens.</p>
        {info ? <StoreArt brand={{ name: details.app_name || info.name, color: info.brand_color, logo: info.logo_url }} /> : null}
        {info ? <Suspense fallback={<p role="status" className={hint}>Getting your screens ready…</p>}>
          <StoreShots platform={details.platform} brand={{ name: details.app_name || info.name, color: info.brand_color, onColor: info.on_color, logo: info.logo_url, parts: info.parts }} {...(!ios && stores?.google ? { send: sendPictures } : {})} />
        </Suspense> : null}
        <p className={hint}>{ios ? "Apple needs at least one screenshot. Save them and add them in App Store Connect." : stores?.google ? "Send them to Play from here, or save them." : "Connect Google Play in Account to send them for you, or save them."}</p>
      </> : null}
      {step === 4 ? <>
        <h4>Final checks.</h4>
        <p className={hint}>Give reviewers a safe way to sign in and answer their data and permission questions truthfully.</p>
        <div className="qd-store-note">{ios ? "Apple checks that the app is useful beyond a website. Review its rules before submitting." : "New personal Play accounts need 12 opted-in testers for 14 continuous days before production. Do this after launch payment; it is separate from Quarter's preview."}</div>
        <a className={ext} href={ios ? "https://developer.apple.com/app-store/review/guidelines/" : "https://support.google.com/googleplay/android-developer/answer/14151465?hl=en"} target="_blank" rel="noreferrer">Read the store requirements<ArrowUpRight size={14} /></a>
      </> : null}
      {step === 5 ? <>
        <h4>Ready for review.</h4>
        <p className={hint}>{ios ? "Add your TestFlight build to your app version in App Store Connect, answer Apple's questions, then submit." : "Quarter leaves your package and pictures as a Play Console draft. Complete Google's checks, then press release."}</p>
        <div className="qd-next-task"><span>Your next step</span><p>{next === "account" ? "Finish your store account." : next === "details" ? "Complete and save your app details." : !linkedNow ? `Connect your ${ios ? "Apple" : "Google Play"} account.` : ios ? (info?.packages.iphone?.state === "ready" ? "Submit your build in App Store Connect." : "Make your App Store package.") : next === "review" ? (stores?.play.package?.state === "sent" ? "Press release in Play Console." : "Send your package to Google Play.") : "Make your Play Store package."}</p></div>
        <p className={hint}>You always make the final release. Your web product keeps working throughout.</p>
        <a className={ext} href={ios ? "https://appstoreconnect.apple.com" : "https://play.google.com/console"} target="_blank" rel="noreferrer">Open your store console<ArrowUpRight size={14} /></a>
      </> : null}
    </section>
    <div className="qd-store-actions">
      <button type="button" className={`${quietBtn} gap-2`} disabled={step === 0} onClick={() => setStep((n) => n - 1)}><ChevronLeft size={14} />Back</button>
      <button type="button" className={quietBtn} disabled={mutation.isPending} onClick={keep}><Check size={14} />{mutation.isPending ? "Saving…" : "Save"}</button>
      <button type="button" className={`${primaryBtn} gap-2`} disabled={step === steps.length - 1} onClick={() => setStep((n) => n + 1)}>Next<ChevronRight size={14} /></button>
    </div>
    {message ? <p role="status" className={hint}>{message}</p> : null}
  </div>;
}
