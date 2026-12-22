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

const steps = ["Your store account", "Your app details", "Your app package", "Your store images", "Privacy and testing", "Send for review"];
const APPLE = "https://developer.apple.com/programs/enroll/";
const GOOGLE = "https://play.google.com/console/signup";
const ext = "inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4";
const card = "rounded-lg border border-border p-4";

type Pack = { id: string; state: "ready" | "failed" | "making"; waiting: boolean; marked: boolean; download_url: string | null; message: string | null } | null;

/** Says first that the web product does not wait for any store, and where it is. */
function WebFirst({ web, url }: { web: "live" | "preview" | "paused"; url: string | null }) {
  return <section aria-labelledby="web-first-h" className="rounded-lg bg-muted p-4" data-testid="web-first">
    <div className="flex items-start gap-3">
      <Globe size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <h4 id="web-first-h" className="font-semibold">{!url ? "Your web product comes first." : web === "live" ? "Your product is already live on the web." : web === "paused" ? "Your web preview is paused." : "Your product already works on the web."}</h4>
        <p className={hint}>{!url ? "Give your bank a short name above and it is on the web at once. The stores are an extra way in, never a reason to wait."
          : web === "live" ? "Customers can join and pay there today. The stores are an extra way in, so carry on with your business while they review your app."
          : web === "paused" ? "Pay for your launch in the studio to switch it back on. Everything you prepare here is kept."
          : "Customers can use it at this address as soon as Quarter approves your business. Store review never holds that up."}</p>
        {url ? <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex">
          <span className="truncate text-sm font-medium" data-testid="web-address">{url.replace(/^https:\/\//, "")}</span>
          <span className="flex shrink-0 items-center gap-3">
            <CopyButton text={url} label="Copy address" className="text-sm font-semibold underline underline-offset-4" />
            <a href={url} target="_blank" rel="noreferrer" className={ext}>Open<ArrowUpRight size={14} aria-hidden="true" /></a>
          </span>
        </div> : null}
        <p className={hint}>One product, one set of accounts: a customer who joins on the web keeps the same account, balance and cards when they install your app later.</p>
      </div>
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
  return src ? <img src={src} alt="Code to open your app on an iPhone" width={132} height={132} className="h-[132px] w-[132px] shrink-0 rounded-lg border border-border bg-white p-1.5" /> : null;
}

/** Trying the app on an iPhone today, without Apple's review: the product opens inside Quarter's own test app. */
function IphoneTest({ test }: { test: { join_url: string | null; open_link: string | null } }) {
  if (!test.join_url) return <div className={card} data-testid="iphone-test">
    <p className="text-sm font-semibold">Try it on an iPhone · Waiting for Apple</p>
    <p className={hint}>Quarter’s iPhone test app is with Apple. Its link will appear here as soon as Apple releases it, and your product will open inside it with Face ID and the feel of a real app.</p>
    <p className={hint}>Until then, open your product in Safari on an iPhone and choose Add to Home Screen from the share menu.</p>
  </div>;
  if (!test.open_link) return <div className={card} data-testid="iphone-test">
    <p className="text-sm font-semibold">Try it on an iPhone · Needs your short name</p>
    <p className={hint}>Give your bank a short name under Connect first. The test app opens your product at that address.</p>
  </div>;
  return <div className={card} data-testid="iphone-test">
    <p className="text-sm font-semibold">Try it on an iPhone · Ready</p>
    <p className={hint}>Your real product in a real iPhone app, today. It is for trying and showing people, not for the App Store.</p>
    <ol className="mt-3 space-y-3 text-sm">
      <li><span className="font-medium">1. Get the test app.</span> On your iPhone, install Custard Go, Quarter’s free test app. Apple asks you to install TestFlight first.
        <div className="mt-2"><a href={test.join_url} target="_blank" rel="noreferrer" className={`${primaryBtn} gap-2`}>Get Custard Go<ArrowUpRight size={14} aria-hidden="true" /></a></div></li>
      <li><span className="font-medium">2. Open your app in it.</span> On that iPhone, tap the button. On a computer, point the iPhone’s camera at the code.
        <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4"><Code text={test.open_link} /><a href={test.open_link} className={quietBtn}>Open my app</a></div></li>
    </ol>
  </div>;
}

/** One package: what it is, what the builder last said about it, and the one thing to do next. */
function PackageCard({ title, about, pack, ready, blocked, busy, start, file, sent = false }: { title: string; about: string; pack: Pack; ready: string; blocked: string | null; busy: boolean; start: () => void; file: string; sent?: boolean }) {
  const making = pack?.state === "making";
  return <div className={card} data-testid={`package-${file}`}>
    <p className="text-sm font-semibold">{title} · {making ? (pack.waiting ? "Waiting its turn" : "Being made") : pack?.state === "ready" ? (sent ? "Sent" : "Ready") : pack?.state === "failed" ? "Not made" : "Not started"}</p>
    <p className={hint}>{about}</p>
    {making ? <p className={hint} role="status">This usually takes 10 to 20 minutes. You can close this page; it will be here when you come back.</p> : null}
    {pack?.state === "failed" && pack.message ? <p className={hint} role="status">{pack.message}</p> : null}
    {pack?.state === "ready" ? <p className={hint}>{ready}{pack.marked ? " It carries a Preview mark until your launch is paid." : ""}</p> : null}
    {blocked && !making ? <p className={hint}>{blocked}</p> : null}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {pack?.state === "ready" && pack.download_url ? <a href={pack.download_url} className={`${primaryBtn} gap-2`} rel="noreferrer"><Download size={14} aria-hidden="true" />Download {file}</a> : null}
      {pack?.state === "ready" && !pack.download_url && !sent ? <p className={hint}>Its download link is being renewed. Check again in a moment.</p> : null}
      {!making && !blocked ? <button type="button" className={`${pack?.state === "ready" ? quietBtn : primaryBtn}`} disabled={busy} onClick={start}>{busy ? "Starting…" : pack ? "Make it again" : `Make my ${title.toLowerCase()}`}</button> : null}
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
    onSuccess: (r) => { setMessage(r.ok ? "Saved. You can come back anytime." : r.message); if (r.ok) { void client.invalidateQueries({ queryKey: packKey }); void client.invalidateQueries({ queryKey: accountsKey }); } },
    onError: () => setMessage("That could not be saved. Try again."),
  });
  const starting = useMutation({
    mutationFn: (kind: "test" | "store" | "iphone") => begin({ data: { ...scope, kind } }),
    onSuccess: (r) => { setPackNote(r.ok ? "Started. It will show here when it is ready." : r.message); void client.invalidateQueries({ queryKey: packKey }); },
    onError: () => setPackNote("That could not be started. Try again."),
  });
  const ios = details.platform === "ios";
  const patch = (v: Partial<StoreInput>) => { setDetails((d) => ({ ...d, ...v })); setMessage(""); };
  function keep() { const p = StoreDetails.safeParse(details); if (!p.success) { setMessage(p.error.issues[0]?.message ?? "Check your details."); return; } mutation.mutate(p.data); }
  if (query.isPending) return <p role="status" className={hint}>Loading your store journey…</p>;
  if (query.isError || !query.data?.ok) return <p role="alert" className={hint}>Your store details could not be loaded. Close and reopen this guide.</p>;
  const savedId = info?.bundle_id ?? "";
  const needsDetails = !savedId ? "Save your app name and store ID in step 2 first." : null;
  const storeReady = info?.packages.store?.state === "ready";
  const next = storeNext(details, storeReady);
  const linkedNow = ios ? stores?.apple ?? null : stores?.google ?? null;
  const iphoneBlocked = needsDetails ?? (!stores?.apple ? "Connect your Apple account in step 1 first. Apple only takes an app from your own account." : !info?.paid ? "This comes with going live. Pay for your launch in the studio, then make it here." : !stores.apple.app_found ? "Apple has no app with your store ID yet. In App Store Connect choose New App and pick your store ID, then check again in step 1." : null);
  const sendPictures = async (list: string[]) => {
    try { const r = await pictures({ data: { ...scope, pictures: list } }); void client.invalidateQueries({ queryKey: accountsKey }); return r.ok ? `Sent. ${r.count} pictures are on your Play store page.` : r.message; }
    catch { return "Those could not be sent. Nothing was changed. Try again."; }
  };
  return <div className="space-y-5" data-testid="store-guide">
    {info ? <WebFirst web={info.web} url={info.live_url} /> : null}
    <div className="flex items-center gap-3"><Smartphone size={22} aria-hidden="true" /><div><h3 className="font-semibold">From your product to the app stores</h3><p className={hint}>Optional, and at your own pace. Your progress is saved here. Store passwords and codes stay with you.</p></div></div>
    <div className="flex gap-2" role="group" aria-label="Choose your app store">
      {(["ios", "android"] as const).map((platform) => <button key={platform} type="button" aria-pressed={details.platform === platform} className={details.platform === platform ? primaryBtn : quietBtn} onClick={() => patch({ platform, account_ready: false })}>{platform === "ios" ? "Apple" : "Google Play"}</button>)}
    </div>
    <div className="h-1 overflow-hidden rounded-sm bg-muted" aria-hidden="true"><div className="h-full bg-foreground transition-all" style={{ width: `${(step + 1) / steps.length * 100}%` }} /></div>
    <p className={hint}>Step {step + 1} of {steps.length} · {steps[step]}</p>
    <div className="min-h-48 space-y-4">
      {step === 0 ? <>
        <h4 className="text-xl font-semibold tracking-tight">The account belongs to you.</h4>
        <p className={hint}>{ios ? "Enroll as yourself or your legal business. Apple verifies your identity; organisations also need a D‑U‑N‑S number." : "Register as yourself or your organisation. Google asks you to verify your identity and pay its $25 registration fee."}</p>
        <a href={ios ? APPLE : GOOGLE} target="_blank" rel="noreferrer" className={ext}>Open {ios ? "Apple enrollment" : "Google Play signup"}<ArrowUpRight size={14} /></a>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={details.account_ready} onChange={(e) => patch({ account_ready: e.target.checked })} />I have completed my store account setup.</label>
        <p className={hint}>Store charges are separate from Quarter’s build price. While the store checks you, your web product keeps working.</p>
        {stores ? <StoreConnection key={details.platform} store={ios ? "apple" : "google"} account={linkedNow} ready={stores.ready} bundle={savedId} scope={scope} /> : <p role="status" className={hint}>{accounts.isPending ? "Checking your store connection…" : "Your store connection could not be read just now. Close and reopen this guide."}</p>}
      </> : null}
      {step === 1 ? <>
        <h4 className="text-xl font-semibold tracking-tight">Tell the store what your app does.</h4>
        <label className={label}>App name<input className={field} maxLength={30} value={details.app_name} onChange={(e) => patch({ app_name: e.target.value })} /></label>
        <label className={label}>Store ID<input className={field} maxLength={100} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="com.yourbusiness.app" disabled={Boolean(info?.store_id_fixed)} value={details.bundle_id} onChange={(e) => patch({ bundle_id: e.target.value.toLowerCase().trim() })} /></label>
        <p className={hint}>{info?.store_id_fixed ? "Fixed by your first store package. The stores tie your app to this ID for good." : "The stores know your app by this ID, and it can never change once a store has it. Customers do not see it."}</p>
        <label className={label}>Store description<textarea className={`${field} h-auto min-h-32 py-3`} rows={4} maxLength={4000} value={details.description} onChange={(e) => patch({ description: e.target.value })} /></label>
        <label className={label}>Support email<input className={field} type="email" value={details.support_email} onChange={(e) => patch({ support_email: e.target.value })} /></label>
        <label className={label}>Your app’s privacy policy<input className={field} type="url" placeholder="https://" value={details.privacy_url} onChange={(e) => patch({ privacy_url: e.target.value })} /></label>
      </> : null}
      {step === 2 ? <>
        <h4 className="text-xl font-semibold tracking-tight">One product, web and phone.</h4>
        <p className={hint}>Your installed app opens the same live product. What you change on the web shows in the app without a new package or a new review; only new phone features need one.</p>
        {!info ? <p className={hint} role="status">{app.isPending ? "Checking your packages…" : "Your packages could not be read just now. Close and reopen this guide."}</p> : ios ? <>
          <IphoneTest test={info.iphone_test} />
          <PackageCard title="App Store package" file=".ipa" sent pack={info.packages.iphone} busy={starting.isPending} blocked={iphoneBlocked} start={() => { setPackNote(""); starting.mutate("iphone"); }}
            about="Quarter signs your app as you, with your own Apple account, and sends it straight to your TestFlight. There is no file to download or upload."
            ready="It is in your App Store Connect, under TestFlight. Apple takes a few minutes to finish processing it; then add it to your app’s version and submit for review." />
          {packNote ? <p role="status" className={hint}>{packNote}</p> : null}
          <p className={hint}>Until Apple approves it, iPhone customers use your web product, and they can add it to their home screen from Safari’s share menu.</p>
        </> : <>
          <PackageCard title="Test app" file=".apk" pack={info.packages.test} busy={starting.isPending} blocked={needsDetails} start={() => { setPackNote(""); starting.mutate("test"); }}
            about="Install it on an Android phone to see your app exactly as customers will. It is for trying, not for the store."
            ready="Open the file on an Android phone and allow the install." />
          <PackageCard title="Play Store package" file=".aab" pack={info.packages.store} busy={starting.isPending} blocked={needsDetails ?? (info.paid ? null : "This comes with going live. Pay for your launch in the studio, then make it here.")} start={() => { setPackNote(""); starting.mutate("store"); }}
            about="The signed file Google Play asks for. Quarter makes your app’s signing key once and keeps it safe, so every later update matches."
            ready="Upload this file in your Play Console, under Testing or Production." />
          {packNote ? <p role="status" className={hint}>{packNote}</p> : null}
          <PlaySend connected={Boolean(stores?.google)} packageId={info.packages.store?.state === "ready" ? info.packages.store.id : null} sent={stores?.play.package ?? null} scope={scope} />
        </>}
      </> : null}
      {step === 3 ? <>
        <h4 className="text-xl font-semibold tracking-tight">A recognisable app, inside and out.</h4>
        <p className={hint}>Your phone package already carries your icon and opening screen. These are the same look for your store page, made here from your own brand and screens.</p>
        {info ? <StoreArt brand={{ name: details.app_name || info.name, color: info.brand_color, logo: info.logo_url }} /> : null}
        {info ? <Suspense fallback={<p role="status" className={hint}>Getting your screens ready…</p>}>
          <StoreShots platform={details.platform} brand={{ name: details.app_name || info.name, color: info.brand_color, onColor: info.on_color, logo: info.logo_url, parts: info.parts }} {...(!ios && stores?.google ? { send: sendPictures } : {})} />
        </Suspense> : null}
        <p className={hint}>{ios ? "Apple takes up to ten screenshots and needs at least one." : "Google Play takes up to eight and needs at least two."} {ios ? "Save them here and add them to your app’s page in App Store Connect." : stores?.google ? "Send them to your Play store page from here, or save them." : "Connect Google Play in step 1 and Quarter puts them on your store page for you."} If you would rather show other screens, take your own on a phone and upload those instead.</p>
      </> : null}
      {step === 4 ? <>
        <h4 className="text-xl font-semibold tracking-tight">Review the real app.</h4>
        <p className={hint}>Use a privacy policy that matches your product. Complete the store’s data, permissions and financial-services declarations truthfully, and give reviewers a safe way to sign in.</p>
        <p className={hint}>{ios ? "Check Apple’s review rules, including minimum functionality. A website in an app shell is not automatically approved." : "New personal Play accounts need at least 12 opted-in testers for 14 continuous days before applying for production access. This is separate from Quarter’s ten-customer preview and 14-day trial; do the store test after launch payment."}</p>
        <a className={ext} href={ios ? "https://developer.apple.com/app-store/review/guidelines/" : "https://support.google.com/googleplay/android-developer/answer/14151465?hl=en"} target="_blank" rel="noreferrer">Read the store’s requirements<ArrowUpRight size={14} /></a>
      </> : null}
      {step === 5 ? <>
        <h4 className="text-xl font-semibold tracking-tight">Submit when everything is ready.</h4>
        <p className={hint}>{ios ? "Quarter sends your app to your TestFlight. In App Store Connect, add that build to your app’s version, answer Apple’s questions, and submit for review." : "Quarter puts your package and pictures in your Play Console as a draft. Complete Google’s checks there, then press release."} The store decides approval and timing. Your web product keeps taking customers the whole time.</p>
        <p className={`${card} text-sm`}>The last press is yours: Quarter never publishes to customers by itself. Your next task: {next === "account" ? "finish your store account." : next === "details" ? "complete and save your app details." : !linkedNow ? `connect your ${ios ? "Apple" : "Google Play"} account in step 1, so Quarter can send for you.` : ios ? (info?.packages.iphone?.state === "ready" ? "submit your build for review in App Store Connect." : "make your App Store package in step 3.") : next === "review" ? (stores?.play.package?.state === "sent" ? "press release in your Play Console." : "send your package to Google Play in step 3.") : "make your Play Store package in step 3."}</p>
        <a className={ext} href={ios ? "https://appstoreconnect.apple.com" : "https://play.google.com/console"} target="_blank" rel="noreferrer">Open your store console<ArrowUpRight size={14} /></a>
      </> : null}
    </div>
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
      <button type="button" className={`${quietBtn} gap-2`} disabled={step === 0} onClick={() => setStep((n) => n - 1)}><ChevronLeft size={14} />Back</button>
      <button type="button" className={`${quietBtn} gap-2`} disabled={step === steps.length - 1} onClick={() => setStep((n) => n + 1)}>Next step<ChevronRight size={14} /></button>
      <button type="button" className={`${primaryBtn} gap-2`} disabled={mutation.isPending} onClick={keep}><Check size={14} />{mutation.isPending ? "Saving…" : "Save progress"}</button>
    </div>
    {message ? <p role="status" className={hint}>{message}</p> : null}
  </div>;
}
