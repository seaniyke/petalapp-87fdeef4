/**
 * A business's phone app package, with I/O: reserving a request, keeping the Android upload key, starting the
 * builder and reading back what it really made.
 *
 * The upload key is made once per business and never leaves the server: Google Play ties every later update to
 * it, so it is sealed with its own secret, never regenerated when it cannot be read, and never returned to a page.
 */
import { PACKAGE_CAPS, linkStale, packageRefusal, packageRequest, packageView, phoneAddress, suggestBundleId, versionEnv, type PackageKind, type PackageRow } from "./app-package";
import { goLink, quarterBankGoUrl, testflightLink } from "@/server/custard-go";
import { brandColor, onColor } from "./hosted";
import { cleanParts, shows } from "@/lib/quarter-plan";
import { bankAddress } from "./product";
import { trialOf } from "./trial";

const enc = new TextEncoder();
/** The builder recipe that signs with the business's own Apple key instead of Quarter's. */
export const IPHONE_WORKFLOW = "petal-ios-owner";
const ROW = "id, kind, platform, status, marked, failure, download_url, download_expires_at, created_at, runner_id";
const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const LATER = fail("not_started", "Your package could not be started just now. Nothing was changed. Try again in a moment.");

const toB64 = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** The key that seals upload keys. Null when Quarter has none set: a key is never sealed with a stand-in. */
async function sealer(): Promise<CryptoKey | null> {
  const secret = process.env["QUARTER_APP_KEY_SECRET"];
  if (!secret || secret.length < 32) return null;
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(secret)), "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(text: string): Promise<string | null> {
  const key = await sealer();
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `q1:${toB64(iv)}:${toB64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text))))}`;
}
export async function unseal(sealed: string): Promise<string | null> {
  const [v, iv, ct] = sealed.split(":");
  const key = await sealer();
  if (v !== "q1" || !iv || !ct || !key) return null;
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(ct))); } catch { return null; }
}

type UploadKey = { keystoreBase64: string; password: string; alias: string };

/** A new Android upload key: an RSA key and its own certificate in the keystore shape Android's tools read. */
export async function makeUploadKey(name: string): Promise<UploadKey & { fingerprint: string }> {
  const mod = await import("node-forge");
  const forge = ((mod as any).default ?? mod) as typeof import("node-forge");
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  let bin = "";
  for (const b of new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))) bin += String.fromCharCode(b);
  const key = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(bin)) as import("node-forge").pki.rsa.PrivateKey;
  const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.setRsaPublicKey(key.n, key.e);
  cert.serialNumber = `01${hex(8)}`;
  cert.validity.notBefore = new Date();
  // Google asks for an upload key that outlives the app; thirty years is the usual life.
  cert.validity.notAfter = new Date(Date.now() + 30 * 365 * 86_400_000);
  const who = name.replace(/[^\w .-]/g, "").trim().slice(0, 60) || "App";
  const subject = [{ name: "commonName", value: who }, { name: "organizationName", value: who }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(key, forge.md.sha256.create());
  const password = hex(16), alias = "upload";
  const p12 = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(key, [cert], password, { algorithm: "3des", friendlyName: alias })).getBytes();
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const print = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(der, (c) => c.charCodeAt(0))));
  return { keystoreBase64: btoa(p12), password, alias, fingerprint: Array.from(print, (b) => b.toString(16).padStart(2, "0")).join("") };
}

/** This business's upload key, made on first use. A key that exists but cannot be read is never replaced. */
async function uploadKey(sb: any, partnerId: string, bundleId: string, name: string): Promise<UploadKey | null> {
  const read = async () => (await sb.from("quarter_app_keys").select("bundle_id, sealed").eq("partner_id", partnerId).maybeSingle()) as { data: { bundle_id: string; sealed: string } | null; error: unknown };
  let found = await read();
  if (found.error) return null;
  if (!found.data) {
    const made = await makeUploadKey(name);
    const sealed = await seal(JSON.stringify({ keystoreBase64: made.keystoreBase64, password: made.password, alias: made.alias }));
    if (!sealed) return null;
    // Two requests at once: the first row wins and both read it back.
    await sb.from("quarter_app_keys").upsert({ partner_id: partnerId, bundle_id: bundleId, sealed, fingerprint: made.fingerprint }, { onConflict: "partner_id", ignoreDuplicates: true });
    found = await read();
    if (found.error || !found.data) return null;
  }
  if (found.data.bundle_id !== bundleId) return null;
  const text = await unseal(found.data.sealed);
  if (!text) return null;
  try {
    const k = JSON.parse(text) as Partial<UploadKey>;
    return typeof k.keystoreBase64 === "string" && typeof k.password === "string" && typeof k.alias === "string" ? { keystoreBase64: k.keystoreBase64, password: k.password, alias: k.alias } : null;
  } catch { return null; }
}

type Business = { id: string; name: string; status?: string | null; site_slug: string | null; site_host: string | null; site_host_status?: string | null; brand_color?: string | null; logo_url?: string | null; launch_paid_at?: string | null; parts?: unknown };

async function storeRow(sb: any, partnerId: string) {
  const { data } = await sb.from("quarter_store_submissions").select("app_name, bundle_id").eq("partner_id", partnerId).maybeSingle();
  return (data ?? null) as { app_name: string | null; bundle_id: string | null } | null;
}

/** The address this business's phone app opens, and what else it may show inside itself. When it cannot be read, the standard app's address stands. */
async function addressOf(sb: any, partner: Business): Promise<{ url: string | null; allowedHosts: string[] }> {
  const bank = bankAddress(partner);
  const [own, product] = await Promise.all([
    sb.from("rails_partners").select("web_host, web_host_status").eq("id", partner.id).maybeSingle(),
    sb.from("quarter_products").select("app, state, live_project_id").eq("partner_id", partner.id).maybeSingle(),
  ]);
  if (own.error || product.error) return { url: bank, allowedHosts: [] };
  return phoneAddress({ bank, webHost: own.data?.web_host, webHostStatus: own.data?.web_host_status, product: product.data });
}

const closed = async (sb: any, id: string, failure: string) => {
  await sb.from("quarter_app_builds").update({ status: "failed", failure, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id).in("status", ["reserved", "queued", "running"]);
};

/** Starts one package. Reserved in the database first, so a double tap or two people never start two. */
export async function startPackage(sb: any, partner: Business, kind: PackageKind, userId: string) {
  const { launchPaid } = await import("./launch.server");
  const [store, paid, address] = await Promise.all([storeRow(sb, partner.id), launchPaid(sb, partner), addressOf(sb, partner)]);
  if (paid === null) return LATER;
  const url = address.url;
  const refusal = packageRefusal({ kind, paid, url, bundleId: store?.bundle_id ?? null, appName: store?.app_name ?? null });
  if (refusal) return refusal;
  const secret = process.env["MOBILE_CODEMAGIC_WEBHOOK_SECRET"];
  const runner = process.env["MOBILE_WRAPPER_CODEMAGIC_APP_ID"] || process.env["CODEMAGIC_APP_ID"];
  const base = process.env["PETAL_PUBLIC_BASE_URL"];
  if (!secret || !runner || !base || !process.env["CODEMAGIC_API_TOKEN"]) return LATER;
  const want = packageRequest({ kind, paid, appName: store!.app_name!, url: url!, bundleId: store!.bundle_id!, color: partner.brand_color, logo: partner.logo_url, allowedHosts: address.allowedHosts });

  const { data: held, error } = await sb.rpc("quarter_reserve_app_build", { p_partner: partner.id, p_kind: kind, p_bundle: want.bundleId, p_url: want.url, p_marked: want.watermark, p_by: userId, p_cap: PACKAGE_CAPS[kind] });
  const status = held && typeof held === "object" ? (held as { status?: unknown }).status : null;
  if (error || !status) return LATER;
  if (status === "busy") return fail("busy", "A package is already being made. It will show here when it is ready.");
  if (status === "capped") return fail("capped", "You have made today's packages. One package keeps working as your product changes, so you rarely need another.");
  if (status === "bundle_locked") return fail("store_id_fixed", "Your app's store ID is already fixed by your first store package and cannot change.");
  if (status !== "reserved") return LATER;
  const id = String((held as { id?: unknown }).id);
  // A store package without its own version would be refused by Google Play as a repeat, so none is sent.
  const version = kind === "store" ? versionEnv((held as { version?: unknown }).version) : null;
  if (kind === "store" && !version) { await closed(sb, id, "no_version"); return LATER; }

  try {
    const { WrapperBuildSchema, signWrapperSourceLink, signingEnvFor, workflowFor } = await import("@/server/mobile-wrapper.server");
    let signing: { android: { keystoreBase64: string; keystorePassword: string; keyAlias: string; keyPassword: string } } | undefined;
    if (kind === "store") {
      const key = await uploadKey(sb, partner.id, want.bundleId, partner.name);
      if (!key) { await closed(sb, id, "no_key"); return fail("no_key", "Your app's signing key could not be read, so no package was made. Nothing was changed. Ask Quarter for help."); }
      signing = { android: { keystoreBase64: key.keystoreBase64, keystorePassword: key.password, keyAlias: key.alias, keyPassword: key.password } };
    }
    const parsed = WrapperBuildSchema.safeParse({ ...want, ...(signing ? { signing } : {}) });
    if (!parsed.success) { await closed(sb, id, "invalid"); return fail("invalid", "Your app details were not accepted. Check your app name and store ID in step 2."); }
    const input = parsed.data;
    const sourceUrl = await signWrapperSourceLink({ baseUrl: base, secret, config: {
      appName: input.appName, url: input.url, bundleId: input.bundleId, backgroundColor: input.backgroundColor, features: input.features, allowedHosts: input.allowedHosts,
      watermark: input.watermark, delivery: input.delivery, associatedDomains: input.associatedDomains, statusBarTheme: input.statusBarTheme,
    } });
    const { codemagicProvider } = await import("@/server/mobile-service.server");
    const signingEnv = signingEnvFor(input);
    const started = await codemagicProvider.startBuild({
      projectId: input.bundleId, platform: "android", kind: kind === "store" ? "signed" : "unsigned", bundleId: input.bundleId, codemagicAppId: runner,
      workflowId: workflowFor(input), branch: process.env["CODEMAGIC_BRANCH"] || "main", sourceUrl,
      ...(signingEnv ? { signingEnv } : {}), ...(input.iconUrl || version ? { extraEnv: { ...(input.iconUrl ? { PETAL_ICON_URL: input.iconUrl } : {}), ...(version ?? {}) } } : {}),
    });
    if (!started.id) { await closed(sb, id, "not_started"); return LATER; }
    await sb.from("quarter_app_builds").update({ status: "queued", runner_id: started.id, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "reserved");
    return { ok: true as const, id };
  } catch {
    // The builder's own words can carry signing material, so nothing of them is logged or shown.
    console.error("[quarter-app] package start failed", id);
    await closed(sb, id, "not_started");
    return LATER;
  }
}

/** Starts the iPhone package: signed as the business with its own Apple key and sent to its own TestFlight. */
export async function startIphone(sb: any, partner: Business, userId: string) {
  const { launchPaid } = await import("./launch.server");
  const [store, paid, address] = await Promise.all([storeRow(sb, partner.id), launchPaid(sb, partner), addressOf(sb, partner)]);
  if (paid === null) return LATER;
  const url = address.url;
  const { iphoneGate, iphoneSigning } = await import("./store-accounts.server");
  const refusal = await iphoneGate(sb, partner, { paid, url, bundleId: store?.bundle_id ?? null, appName: store?.app_name ?? null });
  if (refusal) return refusal;
  const secret = process.env["MOBILE_CODEMAGIC_WEBHOOK_SECRET"];
  const runner = process.env["MOBILE_WRAPPER_CODEMAGIC_APP_ID"] || process.env["CODEMAGIC_APP_ID"];
  const base = process.env["PETAL_PUBLIC_BASE_URL"];
  if (!secret || !runner || !base || !process.env["CODEMAGIC_API_TOKEN"]) return LATER;
  const want = { ...packageRequest({ kind: "store", paid, appName: store!.app_name!, url: url!, bundleId: store!.bundle_id!, color: partner.brand_color, logo: partner.logo_url, allowedHosts: address.allowedHosts }), platform: "ios" as const, delivery: "testflight" as const };

  const { data: held, error } = await sb.rpc("quarter_reserve_app_build", { p_partner: partner.id, p_kind: "store", p_bundle: want.bundleId, p_url: want.url, p_marked: false, p_by: userId, p_cap: PACKAGE_CAPS.store });
  const status = held && typeof held === "object" ? (held as { status?: unknown }).status : null;
  if (error || !status) return LATER;
  if (status === "busy") return fail("busy", "A package is already being made. It will show here when it is ready.");
  if (status === "capped") return fail("capped", "You have made today's packages. One package keeps working as your product changes, so you rarely need another.");
  if (status === "bundle_locked") return fail("store_id_fixed", "Your app's store ID is already fixed by your first store package and cannot change.");
  if (status !== "reserved") return LATER;
  const id = String((held as { id?: unknown }).id);
  await sb.from("quarter_app_builds").update({ platform: "ios" }).eq("id", id);

  try {
    const signing = await iphoneSigning(sb, partner.id);
    if (!signing) { await closed(sb, id, "no_key"); return fail("no_key", "Your Apple key or your app's signing key could not be read, so no package was made. Connect your Apple account again in step 1."); }
    const { WrapperBuildSchema, signWrapperSourceLink } = await import("@/server/mobile-wrapper.server");
    const parsed = WrapperBuildSchema.safeParse(want);
    if (!parsed.success) { await closed(sb, id, "invalid"); return fail("invalid", "Your app details were not accepted. Check your app name and store ID in step 2."); }
    const input = parsed.data;
    const sourceUrl = await signWrapperSourceLink({ baseUrl: base, secret, config: {
      appName: input.appName, url: input.url, bundleId: input.bundleId, backgroundColor: input.backgroundColor, features: input.features, allowedHosts: input.allowedHosts,
      watermark: false, delivery: input.delivery, associatedDomains: input.associatedDomains, statusBarTheme: input.statusBarTheme,
    } });
    const { codemagicProvider } = await import("@/server/mobile-service.server");
    const started = await codemagicProvider.startBuild({
      projectId: input.bundleId, platform: "ios", kind: "signed", bundleId: input.bundleId, codemagicAppId: runner,
      workflowId: IPHONE_WORKFLOW, branch: process.env["CODEMAGIC_BRANCH"] || "main", sourceUrl, signingEnv: signing,
      ...(input.iconUrl ? { extraEnv: { PETAL_ICON_URL: input.iconUrl } } : {}),
    });
    if (!started.id) { await closed(sb, id, "not_started"); return LATER; }
    await sb.from("quarter_app_builds").update({ status: "queued", runner_id: started.id, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "reserved");
    return { ok: true as const, id };
  } catch {
    // The builder's own words can carry signing material, so nothing of them is logged or shown.
    console.error("[quarter-app] iphone package start failed", id);
    await closed(sb, id, "not_started");
    return LATER;
  }
}

/** Re-reads one unfinished or link-less package from the builder and saves what it found. */
async function refresh(sb: any, row: PackageRow & { runner_id: string | null }): Promise<PackageRow> {
  const live = row.status === "queued" || row.status === "running";
  // An iPhone package goes straight to the owner's TestFlight, so it has no download to renew.
  if (!row.runner_id || !(live || (row.platform !== "ios" && row.status === "succeeded" && linkStale(row)))) return row;
  try {
    const { codemagicProvider, publicArtifactUrl } = await import("@/server/mobile-service.server");
    const build = await codemagicProvider.getBuild(row.runner_id);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (live && build.status !== row.status) {
      patch["status"] = build.status;
      if (build.status === "failed") { patch["failure"] = build.error?.code ?? "build_failed"; patch["finished_at"] = new Date().toISOString(); }
      if (build.status === "succeeded") patch["finished_at"] = new Date().toISOString();
    }
    if (build.status === "succeeded" && build.artifactUrl && /\.(apk|aab)$/i.test(build.artifactUrl)) {
      const link = await publicArtifactUrl(build.artifactUrl).catch(() => null);
      if (link) { patch["download_url"] = link.url; patch["download_expires_at"] = link.expiresAt; }
    }
    if (Object.keys(patch).length === 1) return row;
    const { data } = await sb.from("quarter_app_builds").update(patch).eq("id", row.id).eq("status", row.status).select(ROW).maybeSingle();
    return (data as PackageRow | null) ?? row;
  } catch {
    // Not being able to ask is not a failed package: it stays as it was and is asked about again.
    return row;
  }
}

/** Everything the store guide shows: where the product is live, what the app will be called, and each package. */
export async function packageFacts(sb: any, partner: Business) {
  const { launchPaid } = await import("./launch.server");
  const [store, paid, address, builds, key, product] = await Promise.all([
    storeRow(sb, partner.id), launchPaid(sb, partner), addressOf(sb, partner),
    sb.from("quarter_app_builds").select(ROW).eq("partner_id", partner.id).order("created_at", { ascending: false }).limit(12),
    sb.from("quarter_app_keys").select("bundle_id").eq("partner_id", partner.id).maybeSingle(),
    sb.from("quarter_products").select("state, paid_at, trial_started_at").eq("partner_id", partner.id).maybeSingle(),
  ]);
  // An unpaid built product whose trial has ended is paused; a business not yet approved is a preview.
  const stopped = product.data?.state === "ready" && trialOf(product.data).state === "expired";
  const web = stopped ? ("paused" as const) : partner.status === "active" ? ("live" as const) : ("preview" as const);
  const rows = (builds.data ?? []) as Array<PackageRow & { runner_id: string | null }>;
  const latest = async (kind: PackageKind, platform: "android" | "ios" = "android") => { const row = rows.find((r) => r.kind === kind && (r.platform === "ios") === (platform === "ios")); return packageView(row ? await refresh(sb, row) : null); };
  const [test, shop, iphone] = await Promise.all([latest("test"), latest("store"), latest("store", "ios")]);
  const color = brandColor(partner.brand_color), parts = cleanParts(partner.parts), goUrl = quarterBankGoUrl(partner.site_slug);
  return {
    ok: true as const,
    live_url: address.url,
    web,
    paid: paid === true,
    name: partner.name,
    brand_color: typeof partner.brand_color === "string" ? partner.brand_color : null,
    // The readable writing colour on the brand colour, worked out here as the bank itself does.
    on_color: color ? onColor(color) : null,
    // The added screens this business's customers really have, so a store picture never shows one they lack.
    parts: { cards: shows(parts, "cards"), crypto: shows(parts, "crypto"), dollars: shows(parts, "dollars") },
    // Trying the app on an iPhone: Quarter's test app opens the bank on Quarter's own address only.
    iphone_test: { join_url: testflightLink(process.env["CUSTARD_GO_TESTFLIGHT_URL"]), open_link: goUrl ? goLink(goUrl) : null },
    logo_url: typeof partner.logo_url === "string" ? partner.logo_url : null,
    bundle_id: store?.bundle_id ?? null,
    suggested_bundle_id: suggestBundleId(partner.site_slug, partner.name),
    store_id_fixed: Boolean(key.data),
    packages: { test, store: shop, iphone },
  };
}

/** Whether a store ID may still be saved: once the first store package exists, it is fixed for good. */
export async function storeIdMayChange(sb: any, partnerId: string, bundleId: string | null): Promise<boolean> {
  const { data, error } = await sb.from("quarter_app_keys").select("bundle_id").eq("partner_id", partnerId).maybeSingle();
  if (error) return false;
  return !data || data.bundle_id === bundleId;
}
