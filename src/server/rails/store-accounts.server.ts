/**
 * A business's own store accounts, with I/O: checking a key with the store, keeping it sealed, and sending
 * packages and pictures to the business's own Play Console or App Store Connect.
 *
 * Nothing is ever published to customers from here: Google receives a draft the owner releases, and Apple
 * receives a build in TestFlight the owner submits. A key is sealed with the same secret as the app's signing
 * key, never logged, and never returned to a page.
 */
import { seal, unseal } from "./app-package.server";
import { linkStale } from "./app-package";
import { accountView, appleClaims, appleRefusal, googleClaims, iphoneRefusal, keyLabel, playListing, playRefusal, readAppleKey, readGoogleKey, readPictures, type AccountRow, type AppleKey, type GoogleKey, type Refusal, type Store } from "./store-accounts";

const enc = new TextEncoder();
const PLAY = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const PLAY_UPLOAD = "https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications";
const APPLE = "https://api.appstoreconnect.apple.com/v1";
const MAX_PACKAGE = 200 * 1024 * 1024;
const no = (code: string, message: string): Refusal => ({ ok: false, code, message });
const LATER = no("later", "That could not be done just now. Nothing was changed. Try again in a moment.");
const NOT_CONNECTED = (store: Store) => no("not_connected", `Connect your ${store === "apple" ? "Apple" : "Google Play"} account in step 1 first.`);

const b64u = (b: Uint8Array | string) => { const bytes = typeof b === "string" ? enc.encode(b) : b; let s = ""; for (const x of bytes) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const der = (pem: string) => Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));

/** A signed pass in the shape both stores ask for. Null when the key cannot be read. */
export async function signedPass(header: Record<string, string>, claims: Record<string, unknown>, pem: string, alg: "RS256" | "ES256"): Promise<string | null> {
  try {
    const key = await crypto.subtle.importKey("pkcs8", der(pem), alg === "RS256" ? { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } : { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const body = `${b64u(JSON.stringify({ ...header, alg, typ: "JWT" }))}.${b64u(JSON.stringify(claims))}`;
    const sig = await crypto.subtle.sign(alg === "RS256" ? "RSASSA-PKCS1-v1_5" : { name: "ECDSA", hash: "SHA-256" }, key, enc.encode(body));
    return `${body}.${b64u(new Uint8Array(sig))}`;
  } catch { return null; }
}

const ask = (url: string, init: RequestInit & { ms?: number } = {}) => fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(init.ms ?? 20_000) });

/** A short-lived pass to Google's publishing API. A number is Google's refusal. */
async function googlePass(k: GoogleKey): Promise<string | number> {
  const jwt = await signedPass({}, googleClaims(k.email), k.key, "RS256");
  if (!jwt) return 401;
  try {
    const r = await ask("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }).toString() });
    if (!r.ok) return r.status >= 500 ? r.status : 401;
    const j = (await r.json()) as { access_token?: unknown };
    return typeof j.access_token === "string" && j.access_token ? j.access_token : 401;
  } catch { return 503; }
}
const play = (pass: string, url: string, init: RequestInit & { ms?: number } = {}) => ask(url, { ...init, headers: { Authorization: `Bearer ${pass}`, ...(init.body && typeof init.body === "string" ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) } });
const applePass = (k: AppleKey) => signedPass({ kid: k.keyId }, appleClaims(k.issuer), k.key, "ES256");
const apple = (pass: string, path: string, init: RequestInit = {}) => ask(`${APPLE}${path}`, { ...init, headers: { Authorization: `Bearer ${pass}`, ...(init.body ? { "Content-Type": "application/json" } : {}) } });

/** Whether Google has this app where the key can reach it. Opens an empty change and throws it away. */
async function playHasApp(pass: string, bundle: string): Promise<boolean | null> {
  try {
    const r = await play(pass, `${PLAY}/${encodeURIComponent(bundle)}/edits`, { method: "POST", body: "{}" });
    if (r.status === 404 || r.status === 403) return false;
    if (!r.ok) return null;
    const id = ((await r.json()) as { id?: unknown }).id;
    if (typeof id === "string") await play(pass, `${PLAY}/${encodeURIComponent(bundle)}/edits/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
    return true;
  } catch { return null; }
}

/** Whether Apple has an app with this store ID. A number is Apple's refusal of the key itself. */
async function appleHasApp(pass: string, bundle: string | null): Promise<boolean | number> {
  try {
    const r = await apple(pass, `/apps?limit=5&fields[apps]=bundleId${bundle ? `&filter[bundleId]=${encodeURIComponent(bundle)}` : ""}`);
    if (!r.ok) return r.status;
    const j = (await r.json()) as { data?: Array<{ attributes?: { bundleId?: unknown } }> };
    return Boolean(bundle && j.data?.some((a) => a.attributes?.bundleId === bundle));
  } catch { return 503; }
}

/** Registers the store ID with Apple, so the owner can pick it when they create the app. Best effort. */
async function registerAppleId(pass: string, bundle: string, name: string): Promise<void> {
  try {
    const r = await apple(pass, `/bundleIds?limit=200&fields[bundleIds]=identifier&filter[identifier]=${encodeURIComponent(bundle)}`);
    if (!r.ok) return;
    const j = (await r.json()) as { data?: Array<{ attributes?: { identifier?: unknown } }> };
    if (j.data?.some((b) => b.attributes?.identifier === bundle)) return;
    const label = name.replace(/[^A-Za-z0-9 ]/g, "").trim().slice(0, 40) || "App";
    await apple(pass, "/bundleIds", { method: "POST", body: JSON.stringify({ data: { type: "bundleIds", attributes: { identifier: bundle, name: label, platform: "IOS" } } }) });
  } catch { /* the builder registers it too */ }
}

type Details = { app_name: string | null; bundle_id: string | null; description: string | null };
async function details(sb: any, partnerId: string): Promise<Details> {
  const { data } = await sb.from("quarter_store_submissions").select("app_name, bundle_id, description").eq("partner_id", partnerId).maybeSingle();
  return { app_name: data?.app_name ?? null, bundle_id: data?.bundle_id ?? null, description: data?.description ?? null };
}
async function account(sb: any, partnerId: string, store: Store) {
  const { data, error } = await sb.from("quarter_store_accounts").select("store, sealed, label, app_found, checked_at, signing_sealed").eq("partner_id", partnerId).eq("store", store).maybeSingle();
  return error ? null : ((data ?? null) as (AccountRow & { signing_sealed: string | null }) | null);
}
/** The saved key, opened. Null when none is connected or it cannot be read. */
async function savedKey<T>(sb: any, partnerId: string, store: Store, read: (v: unknown) => T | null): Promise<T | null> {
  const row = await account(sb, partnerId, store);
  if (!row?.sealed) return null;
  const text = await unseal(row.sealed);
  if (!text) return null;
  try { return read(store === "google" ? text : JSON.parse(text)); } catch { return null; }
}
const found = async (sb: any, partnerId: string, store: Store, app_found: boolean) => {
  await sb.from("quarter_store_accounts").update({ app_found, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("partner_id", partnerId).eq("store", store);
};

export type ConnectInput = { store: Store; google_key?: string | undefined; issuer_id?: string | undefined; key_id?: string | undefined; key?: string | undefined };

/** Checks a key with its store and keeps it only when the store accepts it. */
export async function connectStore(sb: any, partner: { id: string; name: string }, userId: string, input: ConnectInput) {
  const d = await details(sb, partner.id);
  let sealedText: string, label: string, appFound: boolean;
  if (input.store === "google") {
    const key = readGoogleKey(input.google_key);
    if (!key) return no("bad_key", "That is not a Google service account key. Paste the whole .json file you downloaded from Google Cloud.");
    const pass = await googlePass(key);
    if (typeof pass === "number") return pass >= 500 ? LATER : no("key_refused", "Google did not accept this key. Make a new key for the service account and paste that file.");
    appFound = d.bundle_id ? (await playHasApp(pass, d.bundle_id)) === true : false;
    sealedText = input.google_key!.trim(); label = keyLabel("google", key);
  } else {
    const key = readAppleKey(input);
    if (!key) return no("bad_key", "Check the three parts: the issuer ID, the key ID, and the whole text of the .p8 file.");
    const pass = await applePass(key);
    if (!pass) return no("bad_key", "That .p8 file could not be read. Paste its whole text, from BEGIN to END.");
    const has = await appleHasApp(pass, d.bundle_id);
    if (typeof has === "number") return appleRefusal(has);
    if (d.bundle_id && !has) await registerAppleId(pass, d.bundle_id, d.app_name || partner.name);
    appFound = has;
    sealedText = JSON.stringify({ issuer_id: key.issuer, key_id: key.keyId, key: key.key }); label = keyLabel("apple", key);
  }
  const sealed = await seal(sealedText);
  if (!sealed) return LATER;
  const now = new Date().toISOString();
  // The iPhone signing key on the same row is left as it is: Apple ties the app's certificate to it.
  const { error } = await sb.from("quarter_store_accounts").upsert({ partner_id: partner.id, store: input.store, sealed, label, app_found: appFound, connected_by: userId, checked_at: now, updated_at: now }, { onConflict: "partner_id,store" });
  if (error) return LATER;
  return { ok: true as const, label, app_found: appFound };
}

/** Asks the store again whether the key still works and whether the app is there yet. */
export async function checkStore(sb: any, partner: { id: string; name: string }, store: Store) {
  const d = await details(sb, partner.id);
  if (store === "google") {
    const key = await savedKey(sb, partner.id, "google", readGoogleKey);
    if (!key) return NOT_CONNECTED(store);
    const pass = await googlePass(key);
    if (typeof pass === "number") return pass >= 500 ? LATER : playRefusal(401, "");
    const has = d.bundle_id ? await playHasApp(pass, d.bundle_id) : false;
    if (has === null) return LATER;
    await found(sb, partner.id, store, has);
    return { ok: true as const, app_found: has };
  }
  const key = await savedKey(sb, partner.id, "apple", readAppleKey);
  if (!key) return NOT_CONNECTED(store);
  const pass = await applePass(key);
  if (!pass) return appleRefusal(401);
  const has = await appleHasApp(pass, d.bundle_id);
  if (typeof has === "number") return appleRefusal(has);
  if (d.bundle_id && !has) await registerAppleId(pass, d.bundle_id, d.app_name || partner.name);
  await found(sb, partner.id, store, has);
  return { ok: true as const, app_found: has };
}

/** Forgets a key. The iPhone signing key stays, so a later reconnection keeps the same app certificate. */
export async function disconnectStore(sb: any, partnerId: string, store: Store) {
  const { error } = await sb.from("quarter_store_accounts").update({ sealed: null, label: "", app_found: false, updated_at: new Date().toISOString() }).eq("partner_id", partnerId).eq("store", store);
  return error ? LATER : { ok: true as const };
}

/** What the guide shows about each store: connected or not, and what was last sent. Never a key. */
export async function storeFacts(sb: any, partnerId: string) {
  const [rows, sends] = await Promise.all([
    sb.from("quarter_store_accounts").select("store, sealed, label, app_found, checked_at").eq("partner_id", partnerId),
    sb.from("quarter_store_sends").select("store, what, status, version_code, build_id, created_at, finished_at").eq("partner_id", partnerId).order("created_at", { ascending: false }).limit(20),
  ]);
  const list = (rows.data ?? []) as AccountRow[];
  const sent = (sends.data ?? []) as Array<{ store: string; what: string; status: string; version_code: number | null; build_id: string | null; created_at: string; finished_at: string | null }>;
  const last = (what: string) => { const s = sent.find((x) => x.store === "google" && x.what === what && x.status !== "failed"); return s ? { state: s.status === "sent" ? ("sent" as const) : ("sending" as const), version: s.version_code, build_id: s.build_id, at: s.finished_at ?? s.created_at } : null; };
  return {
    ok: !rows.error,
    ready: Boolean(process.env["QUARTER_APP_KEY_SECRET"]),
    apple: accountView(list.find((r) => r.store === "apple")),
    google: accountView(list.find((r) => r.store === "google")),
    play: { package: last("package"), pictures: last("pictures") },
  };
}

/** Saves a change with Google. Google sometimes asks that a change not be sent for review by itself. */
async function commit(pass: string, bundle: string, edit: string): Promise<Response> {
  const url = `${PLAY}/${encodeURIComponent(bundle)}/edits/${encodeURIComponent(edit)}:commit`;
  const first = await play(pass, url, { method: "POST", ms: 60_000 });
  if (first.status !== 400) return first;
  const said = await first.text();
  if (!said.includes("changesNotSentForReview")) return new Response(said, { status: 400 });
  return play(pass, `${url}?changesNotSentForReview=true`, { method: "POST", ms: 60_000 });
}
async function refused(r: Response): Promise<Refusal> {
  const body = await r.text().catch(() => "");
  console.warn("[quarter-store] google refused", r.status, body.replace(/\s+/g, " ").slice(0, 200));
  return playRefusal(r.status, body);
}
async function openEdit(pass: string, bundle: string): Promise<{ id: string; lang: string } | Refusal> {
  const r = await play(pass, `${PLAY}/${encodeURIComponent(bundle)}/edits`, { method: "POST", body: "{}" });
  if (!r.ok) return refused(r);
  const id = ((await r.json()) as { id?: unknown }).id;
  if (typeof id !== "string" || !id) return LATER;
  const about = await play(pass, `${PLAY}/${encodeURIComponent(bundle)}/edits/${encodeURIComponent(id)}/details`).catch(() => null);
  const lang = about?.ok ? ((await about.json()) as { defaultLanguage?: unknown }).defaultLanguage : null;
  return { id, lang: typeof lang === "string" && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang) ? lang : "en-US" };
}

type Send = { id: string } | Refusal;
/** Holds the place for one send, so a second tap or a second person finds the first. */
async function reserveSend(sb: any, row: Record<string, unknown>, match: Record<string, unknown>, busy: Refusal, done: Refusal | null): Promise<Send> {
  // A send that never finished stops holding the place.
  let stale = sb.from("quarter_store_sends").update({ status: "failed", failure: "unfinished", finished_at: new Date().toISOString() }).eq("status", "sending").lt("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
  for (const [k, v] of Object.entries(match)) stale = stale.eq(k, v);
  await stale;
  const { data, error } = await sb.from("quarter_store_sends").insert(row).select("id").maybeSingle();
  if (data?.id) return { id: String(data.id) };
  if (!error) return LATER;
  let q = sb.from("quarter_store_sends").select("status").in("status", ["sending", "sent"]);
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
  const { data: held } = await q.limit(1).maybeSingle();
  return held?.status === "sent" && done ? done : held ? busy : LATER;
}
const closeSend = async (sb: any, id: string, failure: string | null) => {
  await sb.from("quarter_store_sends").update({ status: failure ? "failed" : "sent", failure, finished_at: new Date().toISOString() }).eq("id", id).eq("status", "sending");
};

/** Sends the newest Play Store package to the owner's Play Console as a draft test release, with the store page's words. */
export async function sendPackage(sb: any, partner: { id: string }, userId: string) {
  const key = await savedKey(sb, partner.id, "google", readGoogleKey);
  if (!key) return NOT_CONNECTED("google");
  const d = await details(sb, partner.id);
  if (!d.bundle_id) return no("no_details", "Save your app name and store ID in step 2 first.");
  const { data: build } = await sb.from("quarter_app_builds").select("id, version_code, download_url, download_expires_at, runner_id, bundle_id").eq("partner_id", partner.id).eq("kind", "store").eq("platform", "android").eq("status", "succeeded").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!build || build.bundle_id !== d.bundle_id) return no("no_package", "Make your Play Store package in step 3 first.");
  let link: string | null = build.download_url;
  if (linkStale(build) && build.runner_id) {
    try {
      const { codemagicProvider, publicArtifactUrl } = await import("@/server/mobile-service.server");
      const made = await codemagicProvider.getBuild(build.runner_id);
      link = made.artifactUrl && /\.aab$/i.test(made.artifactUrl) ? ((await publicArtifactUrl(made.artifactUrl, 2))?.url ?? null) : null;
    } catch { link = null; }
  }
  if (!link || !link.startsWith("https://")) return LATER;

  const held = await reserveSend(sb, { partner_id: partner.id, store: "google", what: "package", build_id: build.id, version_code: build.version_code, sent_by: userId }, { build_id: build.id, what: "package" },
    no("busy", "This package is on its way to Google. It will show here in a moment."), no("already_sent", "This package is already in your Play Console. Make a new one in step 3 to send an update."));
  if (!("id" in held)) return held;
  const stop = async (r: Refusal) => { await closeSend(sb, held.id, r.code); return r; };
  try {
    const pass = await googlePass(key);
    if (typeof pass === "number") return stop(pass >= 500 ? LATER : playRefusal(401, ""));
    const edit = await openEdit(pass, d.bundle_id);
    if (!("id" in edit)) return stop(edit);
    const file = await fetch(link, { signal: AbortSignal.timeout(120_000) });
    if (!file.ok || Number(file.headers.get("Content-Length") ?? 0) > MAX_PACKAGE) return stop(LATER);
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength < 1000 || bytes.byteLength > MAX_PACKAGE) return stop(LATER);
    const base = `${encodeURIComponent(d.bundle_id)}/edits/${encodeURIComponent(edit.id)}`;
    const up = await play(pass, `${PLAY_UPLOAD}/${base}/bundles?uploadType=media`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: bytes, ms: 240_000 });
    if (!up.ok) return stop(await refused(up));
    const version = ((await up.json()) as { versionCode?: unknown }).versionCode;
    if (typeof version !== "number") return stop(LATER);
    // The words on the store page are the owner's own. A page Google will not take does not hold the package back.
    const words = playListing(d);
    let listed = false;
    if (words) listed = (await play(pass, `${PLAY}/${base}/listings/${encodeURIComponent(edit.lang)}`, { method: "PATCH", body: JSON.stringify({ language: edit.lang, ...words }) }).catch(() => null))?.ok === true;
    // A draft: nothing reaches a tester or a customer until the owner releases it in Play Console.
    const track = await play(pass, `${PLAY}/${base}/tracks/internal`, { method: "PUT", body: JSON.stringify({ track: "internal", releases: [{ versionCodes: [String(version)], status: "draft" }] }) });
    if (!track.ok) return stop(await refused(track));
    const saved = await commit(pass, d.bundle_id, edit.id);
    if (!saved.ok) return stop(await refused(saved));
    await closeSend(sb, held.id, null);
    await found(sb, partner.id, "google", true);
    return { ok: true as const, version, listed };
  } catch {
    console.error("[quarter-store] package send failed", held.id);
    return stop(LATER);
  }
}

/** Replaces the phone screenshots on the owner's Play store page with the ones drawn in the guide. */
export async function sendPictures(sb: any, partner: { id: string }, userId: string, input: unknown) {
  const pictures = readPictures(input);
  if (!pictures) return no("bad_pictures", "Those pictures could not be read. Draw them again in step 4 and send them from there.");
  const key = await savedKey(sb, partner.id, "google", readGoogleKey);
  if (!key) return NOT_CONNECTED("google");
  const d = await details(sb, partner.id);
  if (!d.bundle_id) return no("no_details", "Save your app name and store ID in step 2 first.");
  const held = await reserveSend(sb, { partner_id: partner.id, store: "google", what: "pictures", sent_by: userId }, { partner_id: partner.id, store: "google", what: "pictures" }, no("busy", "Your pictures are on their way to Google."), null);
  if (!("id" in held)) return held;
  const stop = async (r: Refusal) => { await closeSend(sb, held.id, r.code); return r; };
  try {
    const pass = await googlePass(key);
    if (typeof pass === "number") return stop(pass >= 500 ? LATER : playRefusal(401, ""));
    const edit = await openEdit(pass, d.bundle_id);
    if (!("id" in edit)) return stop(edit);
    const shots = `${encodeURIComponent(d.bundle_id)}/edits/${encodeURIComponent(edit.id)}/listings/${encodeURIComponent(edit.lang)}/phoneScreenshots`;
    const cleared = await play(pass, `${PLAY}/${shots}`, { method: "DELETE" });
    if (!cleared.ok && cleared.status !== 404) return stop(await refused(cleared));
    for (const p of pictures) {
      const up = await play(pass, `${PLAY_UPLOAD}/${shots}?uploadType=media`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: Uint8Array.from(atob(p), (c) => c.charCodeAt(0)), ms: 60_000 });
      if (!up.ok) return stop(await refused(up));
    }
    const saved = await commit(pass, d.bundle_id, edit.id);
    if (!saved.ok) return stop(await refused(saved));
    await closeSend(sb, held.id, null);
    return { ok: true as const, count: pictures.length };
  } catch {
    console.error("[quarter-store] pictures send failed", held.id);
    return stop(LATER);
  }
}

/** A new private key for the app's Apple certificate, in the text form Apple's tools read. */
async function newSigningKey(): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  let bin = "";
  for (const b of new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))) bin += String.fromCharCode(b);
  return `-----BEGIN PRIVATE KEY-----\n${(btoa(bin).match(/.{1,64}/g) ?? []).join("\n")}\n-----END PRIVATE KEY-----\n`;
}

/**
 * What the builder needs to sign an iPhone app as the business and send it to the business's own TestFlight.
 * The certificate key is made once and never replaced when it cannot be read: Apple allows only a few certificates.
 */
export async function iphoneSigning(sb: any, partnerId: string): Promise<Record<string, string> | null> {
  const key = await savedKey(sb, partnerId, "apple", readAppleKey);
  let row = await account(sb, partnerId, "apple");
  if (!key || !row) return null;
  if (!row.signing_sealed) {
    const sealed = await seal(await newSigningKey());
    if (!sealed) return null;
    // Two requests at once: the first one wins and both read it back.
    await sb.from("quarter_store_accounts").update({ signing_sealed: sealed }).eq("partner_id", partnerId).eq("store", "apple").is("signing_sealed", null);
    row = await account(sb, partnerId, "apple");
    if (!row?.signing_sealed) return null;
  }
  const cert = await unseal(row.signing_sealed);
  if (!cert) return null;
  return { APP_STORE_CONNECT_ISSUER_ID: key.issuer, APP_STORE_CONNECT_KEY_IDENTIFIER: key.keyId, APP_STORE_CONNECT_PRIVATE_KEY: key.key, CERTIFICATE_PRIVATE_KEY: cert };
}

/** Whether an iPhone package may start, asking Apple afresh whether the app is there. */
export async function iphoneGate(sb: any, partner: { id: string; name: string }, a: { paid: boolean; url: string | null; bundleId: string | null; appName: string | null }): Promise<Refusal | null> {
  const row = await account(sb, partner.id, "apple");
  const connected = Boolean(row?.sealed);
  const early = iphoneRefusal({ ...a, connected, appFound: true });
  if (early) return early;
  const checked = await checkStore(sb, partner, "apple");
  if (!checked.ok) return checked;
  return iphoneRefusal({ ...a, connected, appFound: checked.app_found });
}
