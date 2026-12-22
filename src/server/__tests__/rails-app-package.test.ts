import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PACKAGE_CAPS, linkStale, packageRefusal, packageRequest, packageView, suggestBundleId, versionEnv } from "@/server/rails/app-package";
import { makeUploadKey, seal, unseal } from "@/server/rails/app-package.server";
import { WrapperBuildSchema } from "@/server/mobile-wrapper.server";
import { StoreDetails, storeNext } from "@/lib/quarter-store";

const ok = { kind: "store" as const, paid: true, url: "https://usequarter.com/bank/monex", bundleId: "com.monex.app", appName: "Monex" };

describe("when a phone package may be started", () => {
  it("needs a bank address, an app name and a valid store ID", () => {
    expect(packageRefusal(ok)).toBeNull();
    expect(packageRefusal({ ...ok, url: null })?.code).toBe("no_address");
    expect(packageRefusal({ ...ok, url: "http://usequarter.com/bank/monex" })?.code).toBe("no_address");
    expect(packageRefusal({ ...ok, appName: null })?.code).toBe("no_details");
    expect(packageRefusal({ ...ok, bundleId: null })?.code).toBe("no_store_id");
    expect(packageRefusal({ ...ok, bundleId: "Monex App" })?.code).toBe("no_store_id");
  });
  it("gives the store package only once the launch is paid, and the test app before", () => {
    expect(packageRefusal({ ...ok, paid: false })?.code).toBe("not_paid");
    expect(packageRefusal({ ...ok, kind: "test", paid: false })).toBeNull();
  });
  it("marks only an unpaid test app as a preview", () => {
    const base = { appName: "Monex", url: ok.url, bundleId: ok.bundleId, color: "#0A7F5A", logo: "https://cdn.example/logo.png" };
    expect(packageRequest({ ...base, kind: "test", paid: false })).toMatchObject({ watermark: true, delivery: "preview", platform: "android", iconUrl: base.logo, backgroundColor: "#0A7F5A" });
    expect(packageRequest({ ...base, kind: "test", paid: true }).watermark).toBe(false);
    expect(packageRequest({ ...base, kind: "store", paid: true })).toMatchObject({ watermark: false, delivery: "signed" });
  });
  it("drops a colour or logo the builder would refuse, and still passes the builder's own check", () => {
    const want = packageRequest({ kind: "test", paid: false, appName: "Monex", url: ok.url, bundleId: ok.bundleId, color: "green", logo: "http://insecure/logo.png" });
    expect(want.backgroundColor).toBe("#FFFFFF");
    expect("iconUrl" in want).toBe(false);
    expect(WrapperBuildSchema.safeParse(want).success).toBe(true);
  });
  it("suggests a store ID from the bank's short name", () => {
    expect(suggestBundleId("mama-kay", "Mama Kay")).toBe("com.mamakay.app");
    expect(suggestBundleId(null, "9ja Pay!")).toBe("com.app9japay.app");
    expect(suggestBundleId(null, "")).toBeNull();
    expect(PACKAGE_CAPS).toEqual({ test: 2, store: 3 });
  });
});

describe("what the owner is shown about a package", () => {
  const row = { id: "1", kind: "store", status: "succeeded", marked: false, failure: null, download_url: "https://dl/x.aab", download_expires_at: "2027-01-10T00:00:00Z", created_at: "2026-12-22T00:00:00Z" };
  const now = Date.parse("2026-12-22T00:00:00Z");
  it("offers a download only when the builder finished and the link is still good", () => {
    expect(packageView(row, now)).toMatchObject({ state: "ready", download_url: "https://dl/x.aab" });
    expect(packageView({ ...row, download_expires_at: "2026-12-21T00:00:00Z" }, now)?.download_url).toBeNull();
    expect(packageView({ ...row, status: "running" }, now)).toMatchObject({ state: "making", download_url: null, waiting: false });
    expect(packageView({ ...row, status: "queued", download_url: null }, now)).toMatchObject({ state: "making", waiting: true });
    expect(packageView(null)).toBeNull();
  });
  it("never shows the builder's own failure words", () => {
    const view = packageView({ ...row, status: "failed", failure: "keystore password rejected", download_url: null }, now);
    expect(view?.state).toBe("failed");
    expect(view?.message).not.toContain("keystore");
  });
  it("asks for a new link when one is missing or about to end", () => {
    expect(linkStale(row, now)).toBe(false);
    expect(linkStale({ download_url: null, download_expires_at: null }, now)).toBe(true);
    expect(linkStale({ ...row, download_expires_at: "2026-12-22T12:00:00Z" }, now)).toBe(true);
  });
});

describe("store details", () => {
  const d = { platform: "android" as const, app_name: "Monex", description: "Bank", support_email: "a@b.co", privacy_url: "https://m.co/p", account_ready: true, bundle_id: "com.monex.app" };
  it("accepts a proper store ID and refuses a malformed one", () => {
    expect(StoreDetails.safeParse(d).success).toBe(true);
    expect(StoreDetails.safeParse({ ...d, bundle_id: "" }).success).toBe(true);
    expect(StoreDetails.safeParse({ ...d, bundle_id: "monex" }).success).toBe(false);
  });
  it("is not ready for review until the store ID is settled and the package exists", () => {
    expect(storeNext({ ...d, bundle_id: "" }, true)).toBe("details");
    expect(storeNext(d, false)).toBe("package");
    expect(storeNext(d, true)).toBe("review");
  });
});

describe("the Android upload key", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("is a readable keystore with its own password, different every time", async () => {
    const [a, b] = await Promise.all([makeUploadKey("Monex"), makeUploadKey("Monex")]);
    expect(a.alias).toBe("upload");
    expect(a.password).toMatch(/^[0-9a-f]{32}$/);
    expect(a.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(a.fingerprint).not.toBe(b.fingerprint);
    const forge = (await import("node-forge")).default;
    const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(a.keystoreBase64)), a.password);
    expect(p12.getBags({ bagType: forge.pki.oids["pkcs8ShroudedKeyBag"]! })[forge.pki.oids["pkcs8ShroudedKeyBag"]!]).toHaveLength(1);
    expect(() => forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(a.keystoreBase64)), "wrong")).toThrow();
  });
  it("is sealed only with Quarter's own secret, never a stand-in", async () => {
    vi.stubEnv("QUARTER_APP_KEY_SECRET", "");
    expect(await seal("key")).toBeNull();
    vi.stubEnv("QUARTER_APP_KEY_SECRET", "a".repeat(64));
    const sealed = await seal("key");
    expect(sealed).toMatch(/^q1:/);
    expect(sealed).not.toContain("key");
    expect(await unseal(sealed!)).toBe("key");
    vi.stubEnv("QUARTER_APP_KEY_SECRET", "b".repeat(64));
    expect(await unseal(sealed!)).toBeNull();
  });
});

describe("the version a store package carries", () => {
  it("is sent to the builder only as a whole number above zero", () => {
    expect(versionEnv(2)).toEqual({ PETAL_VERSION_CODE: "2" });
    for (const bad of [0, -1, 1.5, "2", null, undefined, 3_000_000_000]) expect(versionEnv(bad)).toBeNull();
  });
  it("is written into the Play package by the builder's recipe", () => {
    const y = readFileSync("codemagic.yaml", "utf8");
    expect(y).toContain("VC=$(printenv PETAL_VERSION_CODE || true)");
    expect(y.indexOf("versionCode '\"$VC\"'")).toBeGreaterThan(-1);
    expect(y.indexOf("versionCode '\"$VC\"'")).toBeLessThan(y.indexOf("./gradlew bundleRelease"));
  });
});

describe("reserving a package in the database", () => {
  let db: PGlite;
  const P = "11111111-1111-1111-1111-111111111111";
  const reserve = async (kind: string, bundle = "com.monex.app", cap = 2) => (await db.query<{ r: { status: string; id?: string } }>("select quarter_reserve_app_build($1,$2,$3,$4,false,null,$5) as r", [P, kind, bundle, "https://usequarter.com/bank/monex", cap])).rows[0]!.r;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role service_role; create role anon; create role authenticated; create table rails_partners (id uuid primary key); create table quarter_store_submissions (partner_id uuid primary key);");
    await db.exec(readFileSync("drizzle/migrations/0073_quarter_app_packages.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0074_quarter_app_build_versions.sql", "utf8"));
    await db.query("insert into rails_partners values ($1)", [P]);
  });
  afterAll(async () => { await db.close(); });
  afterEach(async () => { await db.exec("delete from quarter_app_builds; delete from quarter_app_keys;"); });
  it("lets only one package be in progress for a business", async () => {
    expect((await reserve("test")).status).toBe("reserved");
    expect((await reserve("store")).status).toBe("busy");
  });
  it("frees the place when a request never reached the builder", async () => {
    await reserve("test");
    await db.exec("update quarter_app_builds set created_at = now() - interval '6 minutes'");
    expect((await reserve("test")).status).toBe("reserved");
    expect((await db.query<{ n: number }>("select count(*)::int n from quarter_app_builds where status='failed' and failure='not_started'")).rows[0]!.n).toBe(1);
  });
  it("holds the daily limit on packages that really started, and forgets them after a day", async () => {
    for (let i = 0; i < 2; i++) { const r = await reserve("test"); await db.query("update quarter_app_builds set status='succeeded', runner_id='r' where id=$1", [r.id]); }
    expect((await reserve("test")).status).toBe("capped");
    expect((await reserve("store", "com.monex.app", 3)).status).toBe("reserved");
    await db.exec("update quarter_app_builds set status='failed' where status='reserved'; update quarter_app_builds set created_at = now() - interval '25 hours'");
    expect((await reserve("test")).status).toBe("reserved");
  });
  it("refuses a different store ID once the signing key exists", async () => {
    await db.query("insert into quarter_app_keys (partner_id, bundle_id, sealed, fingerprint) values ($1,'com.monex.app','x','y')", [P]);
    expect((await reserve("store", "com.other.app")).status).toBe("bundle_locked");
    expect((await reserve("store", "com.monex.app")).status).toBe("reserved");
  });
  it("gives every store package a version above the last, so Google Play accepts a later upload", async () => {
    const version = async (kind: string) => { const r = (await reserve(kind, "com.monex.app", 9)) as { status: string; id?: string; version?: number | null }; await db.query("update quarter_app_builds set status='failed' where id=$1", [r.id]); return r.version ?? null; };
    expect(await version("store")).toBe(1);
    // A test app is never uploaded, so it takes no number and does not move the count.
    expect(await version("test")).toBeNull();
    // A store package that failed still used its number: the next one is above it.
    expect(await version("store")).toBe(2);
    expect(await version("store")).toBe(3);
  });
  it("refuses a business that does not exist", async () => {
    expect((await db.query<{ r: { status: string } }>("select quarter_reserve_app_build('22222222-2222-2222-2222-222222222222','test','com.a.b','https://x',false,null,2) as r")).rows[0]!.r.status).toBe("not_found");
  });
});
