import { useState, type ChangeEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Link2, Send } from "lucide-react";
import { quarterStoreCheck, quarterStoreConnect, quarterStoreDisconnect, quarterStoreSend } from "@/lib/quarter-console.functions";
import { field, hint, label, primaryBtn, quietBtn } from "./use-console";

export type StoreAccount = { label: string; app_found: boolean; checked_at: string } | null;
export type PlaySent = { state: "sent" | "sending"; version: number | null; build_id: string | null; at: string } | null;
type Scope = { partner?: string };
const card = "rounded-lg border border-border p-4";
const accountsKey = (scope: Scope) => ["quarter-store-accounts", scope.partner ?? null];

/** Reads a small key file on this device into the box, so nothing has to be copied by hand. */
function readFile(e: ChangeEvent<HTMLInputElement>, set: (text: string) => void) {
  const f = e.target.files?.[0];
  if (!f || f.size > 20_000) return;
  void f.text().then(set, () => undefined);
}

/** Connecting the business's own store account, once. The key is checked with the store before it is kept. */
export function StoreConnection({ store, account, ready, bundle, scope }: { store: "apple" | "google"; account: StoreAccount; ready: boolean; bundle: string; scope: Scope }) {
  const connect = useServerFn(quarterStoreConnect), check = useServerFn(quarterStoreCheck), remove = useServerFn(quarterStoreDisconnect);
  const client = useQueryClient();
  const [key, setKey] = useState(""), [issuer, setIssuer] = useState(""), [keyId, setKeyId] = useState("");
  const [note, setNote] = useState("");
  const ios = store === "apple", who = ios ? "Apple" : "Google Play";
  const again = () => client.invalidateQueries({ queryKey: accountsKey(scope) });
  const missing = (found: boolean) => found ? `Connected. ${who} has your app, so Quarter can send to it.`
    : !bundle ? "Connected. Save your store ID in step 2, then check again here."
    : ios ? `Connected. Now create the app once: in App Store Connect choose New App and pick ${bundle}, then check again.`
    : `Connected. Now create the app once in Play Console with the ID ${bundle}, and invite the key's email under Users and permissions, then check again.`;
  const saving = useMutation({
    mutationFn: () => connect({ data: { ...scope, store, ...(ios ? { issuer_id: issuer, key_id: keyId, key } : { google_key: key }) } }),
    onSuccess: (r) => { setNote(r.ok ? missing(r.app_found) : r.message); if (r.ok) { setKey(""); setIssuer(""); setKeyId(""); void again(); } },
    onError: () => setNote("That could not be connected. Try again."),
  });
  const checking = useMutation({
    mutationFn: () => check({ data: { ...scope, store } }),
    onSuccess: (r) => { setNote(r.ok ? missing(r.app_found) : r.message); void again(); },
    onError: () => setNote("That could not be checked. Try again."),
  });
  const removing = useMutation({
    mutationFn: () => remove({ data: { ...scope, store } }),
    onSuccess: (r) => { setNote(r.ok ? "Disconnected. Quarter no longer holds this key." : r.message); void again(); },
    onError: () => setNote("That could not be disconnected. Try again."),
  });
  const busy = saving.isPending || checking.isPending || removing.isPending;

  if (account) return <div className={card} data-testid={`store-connection-${store}`}>
    <p className="flex items-center gap-2 text-sm font-semibold"><Check size={16} aria-hidden="true" />{who} · Connected</p>
    <p className={hint}>{account.label}. {account.app_found ? "Your app is there, so Quarter sends your packages straight to it." : "Your app is not there yet. Create it in your store account once, then check again."}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={quietBtn} disabled={busy} onClick={() => { setNote(""); checking.mutate(); }}>{checking.isPending ? "Checking…" : "Check again"}</button>
      <button type="button" className={quietBtn} disabled={busy} onClick={() => { setNote(""); removing.mutate(); }}>{removing.isPending ? "Disconnecting…" : "Disconnect"}</button>
    </div>
    {note ? <p role="status" className={hint}>{note}</p> : null}
  </div>;

  return <div className={card} data-testid={`store-connection-${store}`}>
    <p className="flex items-center gap-2 text-sm font-semibold"><Link2 size={16} aria-hidden="true" />Let Quarter send for you</p>
    <p className={hint}>Give Quarter a key from your {who} account once. Quarter then sends your packages{ios ? "" : " and pictures"} there, and you only press release. Quarter checks the key with {ios ? "Apple" : "Google"}, keeps it sealed, and never shows it again.</p>
    {!ready ? <p role="status" className={hint}>Connecting is not switched on yet. Ask Quarter for help.</p> : <>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-medium underline underline-offset-4">Where to get the key</summary>
        {ios ? <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>In App Store Connect open Users and Access, then Integrations, then App Store Connect API.</li>
          <li>Make a Team key with the App Manager role.</li>
          <li>Copy the Issuer ID and the Key ID, and download the .p8 file. Apple lets you download it once.</li>
        </ol> : <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>In Google Cloud, make a service account, switch on the Google Play Android Developer API, and download a JSON key for it.</li>
          <li>In Play Console open Users and permissions, invite the service account’s email, and allow it to release your app to testing.</li>
          <li>Paste or choose that JSON file here.</li>
        </ol>}
      </details>
      <div className="mt-3 space-y-3">
        {ios ? <>
          <label className={label}>Issuer ID<input className={field} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="00000000-0000-0000-0000-000000000000" value={issuer} onChange={(e) => setIssuer(e.target.value.trim())} /></label>
          <label className={label}>Key ID<input className={field} autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={14} value={keyId} onChange={(e) => setKeyId(e.target.value.trim())} /></label>
        </> : null}
        <label className={label}>{ios ? "Your .p8 key file" : "Your JSON key file"}
          <input type="file" accept={ios ? ".p8,text/plain" : ".json,application/json"} className="mt-1 block w-full text-sm" onChange={(e) => readFile(e, setKey)} />
        </label>
        <label className={label}>Or paste its text<textarea className={`${field} h-auto min-h-24 py-3 font-mono text-xs`} rows={4} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <button type="button" className={`${primaryBtn} gap-2`} disabled={busy || !key.trim() || (ios && (!issuer || !keyId))} onClick={() => { setNote(""); saving.mutate(); }}>{saving.isPending ? `Checking with ${ios ? "Apple" : "Google"}…` : `Connect ${who}`}</button>
      </div>
    </>}
    {note ? <p role="status" className={hint}>{note}</p> : null}
  </div>;
}

/** Sending the finished Play Store package to the owner's own Play Console. It arrives as a draft; nothing goes public. */
export function PlaySend({ connected, packageId, sent, scope }: { connected: boolean; packageId: string | null; sent: PlaySent; scope: Scope }) {
  const send = useServerFn(quarterStoreSend);
  const client = useQueryClient();
  const [note, setNote] = useState("");
  const sending = useMutation({
    mutationFn: () => send({ data: scope }),
    onSuccess: (r) => { setNote(r.ok ? `Sent. Version ${r.version} is in your Play Console as a draft internal test.${r.listed ? " Your app name and description were filled in too." : ""} Open Play Console and press release when you are ready.` : r.message); void client.invalidateQueries({ queryKey: accountsKey(scope) }); },
    onError: () => setNote("That could not be sent. Nothing was published. Try again."),
  });
  const thisOne = Boolean(sent && packageId && sent.build_id === packageId);
  return <div className={card} data-testid="play-send">
    <p className="text-sm font-semibold">Send to Google Play · {!connected ? "Not connected" : !packageId ? "Waiting for your package" : thisOne ? (sent?.state === "sent" ? "Sent" : "On its way") : "Ready to send"}</p>
    <p className={hint}>{!connected ? "Connect your Google Play account in step 1 and Quarter uploads the package for you. Until then, download it above and upload it in Play Console."
      : !packageId ? "Make your Play Store package above. When it is ready, send it from here."
      : thisOne && sent?.state === "sent" ? "This package is in your Play Console as a draft internal test. Press release there when you are ready. To send an update, make a new package above."
      : "Quarter puts this package in your Play Console as a draft internal test, with your app name and description. Nothing reaches testers or customers until you press release there."}</p>
    {connected && packageId && !(thisOne && sent) ? <div className="mt-3"><button type="button" className={`${primaryBtn} gap-2`} disabled={sending.isPending} onClick={() => { setNote(""); sending.mutate(); }}><Send size={14} aria-hidden="true" />{sending.isPending ? "Sending to Google…" : "Send to Google Play"}</button></div> : null}
    {note ? <p role="status" className={hint}>{note}</p> : null}
  </div>;
}
