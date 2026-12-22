import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Smartphone } from "lucide-react";
import { quarterStore, quarterStoreSave } from "@/lib/quarter-console.functions";
import { StoreDetails, storeNext, type StoreInput } from "@/lib/quarter-store";
import { field, label, primaryBtn, quietBtn, hint } from "./use-console";

const steps = ["Your store account", "Your app details", "Your app package", "Your store images", "Privacy and testing", "Send for review"];
const APPLE = "https://developer.apple.com/programs/enroll/";
const GOOGLE = "https://play.google.com/console/signup";
const ext = "inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4";
/** One calm step at a time. Account confirmation is the owner's word, never a claimed store connection. */
export function StoreGuide({ name, scope }: { name: string; scope: { partner?: string } }) {
  const load = useServerFn(quarterStore), save = useServerFn(quarterStoreSave);
  const query = useQuery({ queryKey: ["quarter-store", scope.partner ?? null], queryFn: () => load({ data: scope }) });
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState<StoreInput>({ platform: "ios", app_name: name.slice(0, 30), description: "", support_email: "", privacy_url: "", account_ready: false });
  const [message, setMessage] = useState("");
  useEffect(() => { if (query.data?.details) setDetails(query.data.details); }, [query.data]);
  const mutation = useMutation({ mutationFn: (d: StoreInput) => save({ data: { ...scope, ...d } }), onSuccess: (r) => { setMessage(r.ok ? "Saved. You can come back anytime." : r.message); }, onError: () => setMessage("That could not be saved. Try again.") });
  const ios = details.platform === "ios";
  const patch = (v: Partial<StoreInput>) => { setDetails((d) => ({ ...d, ...v })); setMessage(""); };
  function keep() { const p = StoreDetails.safeParse(details); if (!p.success) { setMessage(p.error.issues[0]?.message ?? "Check your details."); return; } mutation.mutate(p.data); }
  if (query.isPending) return <p role="status" className={hint}>Loading your store journey…</p>;
  if (query.isError || !query.data?.ok) return <p role="alert" className={hint}>Your store details could not be loaded. Close and reopen this guide.</p>;
  return <div className="space-y-5" data-testid="store-guide">
    <div className="flex items-center gap-3"><Smartphone size={22} aria-hidden="true" /><div><h3 className="font-semibold">From your product to the app stores</h3><p className={hint}>Your progress is saved here. Store passwords and codes stay with you.</p></div></div>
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
        <p className={hint}>This is your confirmation, not a connected or verified store account. Store charges are separate from Quarter’s build price.</p>
      </> : null}
      {step === 1 ? <>
        <h4 className="text-xl font-semibold tracking-tight">Tell the store what your app does.</h4>
        <label className={label}>App name<input className={field} maxLength={30} value={details.app_name} onChange={(e) => patch({ app_name: e.target.value })} /></label>
        <label className={label}>Store description<textarea className={`${field} h-auto min-h-32 py-3`} rows={4} maxLength={4000} value={details.description} onChange={(e) => patch({ description: e.target.value })} /></label>
        <label className={label}>Support email<input className={field} type="email" value={details.support_email} onChange={(e) => patch({ support_email: e.target.value })} /></label>
        <label className={label}>Your app’s privacy policy<input className={field} type="url" placeholder="https://" value={details.privacy_url} onChange={(e) => patch({ privacy_url: e.target.value })} /></label>
      </> : null}
      {step === 2 ? <>
        <h4 className="text-xl font-semibold tracking-tight">One product, web and phone.</h4>
        <p className={hint}>Your installed app uses the same live product. Content and supported web changes can update without replacing the app; changes to phone features still need a new store build and review.</p>
        <div className="rounded-lg border border-border p-4"><p className="text-sm font-semibold">Phone package · Not connected yet</p><p className={hint}>Quarter’s studio does not yet start or retrieve your signed phone package. There is no download to submit yet.</p></div>
        <p className={hint}>You can prepare your store details now. This guide does not claim your app is built or submitted.</p>
      </> : null}
      {step === 3 ? <>
        <h4 className="text-xl font-semibold tracking-tight">A recognisable app, inside and out.</h4>
        <p className={hint}>Your delivery package should include the app icon from your logo, matching launch screen, screenshots of real app screens and store artwork.</p>
        <div className="rounded-lg border border-border p-4"><p className="text-sm font-semibold">Store artwork · Awaiting delivery</p><p className={hint}>No generated store artwork is attached here yet. Your saved details are preparation, not completed assets.</p></div>
      </> : null}
      {step === 4 ? <>
        <h4 className="text-xl font-semibold tracking-tight">Review the real app.</h4>
        <p className={hint}>Use a privacy policy that matches your product. Complete the store’s data, permissions and financial-services declarations truthfully, and give reviewers a safe way to sign in.</p>
        <p className={hint}>{ios ? "Check Apple’s review rules, including minimum functionality. A website in an app shell is not automatically approved." : "New personal Play accounts need at least 12 opted-in testers for 14 continuous days before applying for production access. This is separate from Quarter’s ten-customer preview and 14-day trial; do the store test after launch payment."}</p>
        <a className={ext} href={ios ? "https://developer.apple.com/app-store/review/guidelines/" : "https://support.google.com/googleplay/android-developer/answer/14151465?hl=en"} target="_blank" rel="noreferrer">Read the store’s requirements<ArrowUpRight size={14} /></a>
      </> : null}
      {step === 5 ? <>
        <h4 className="text-xl font-semibold tracking-tight">Submit when everything is ready.</h4>
        <p className={hint}>Upload the signed package and artwork to your own store account, complete its checks, then send for review. The store decides approval and timing.</p>
        <p className="rounded-lg border border-border p-4 text-sm">Submission is not available from Quarter yet. Your next task: {storeNext(details, false) === "account" ? "finish your store account." : storeNext(details, false) === "details" ? "complete your app details." : "wait for the phone package and artwork connection."}</p>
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
