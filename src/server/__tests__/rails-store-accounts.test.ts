import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountView, appleClaims, appleRefusal, googleClaims, iphoneRefusal, keyLabel, playListing, playRefusal, readAppleKey, readGoogleKey, readPictures } from "@/server/rails/store-accounts";
import { signedPass } from "@/server/rails/store-accounts.server";
import { CODEMAGIC_YAML } from "@/server/mobile-codemagic-template.server";

const PEM = "-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----";
const google = (over: Record<string, unknown> = {}) => JSON.stringify({ type: "service_account", client_email: "quarter-send@monex-app.iam.gserviceaccount.com", private_key: `${PEM}\n`, ...over });
const apple = { issuer_id: "57246542-96FE-1A63-E053-0824D011072A", key_id: "2x9r4hxf34", key: PEM };

describe("the key a business connects", () => {
  it("is a Google service account key, never a public app file or anything else", () => {
    expect(readGoogleKey(google())).toEqual({ email: "quarter-send@monex-app.iam.gserviceaccount.com", key: `${PEM}\n` });
    expect(readGoogleKey(google({ type: "authorized_user" }))).toBeNull();
    expect(readGoogleKey(google({ client_email: "someone@gmail.com" }))).toBeNull();
    expect(readGoogleKey(google({ private_key: "not a key" }))).toBeNull();
    expect(readGoogleKey(JSON.stringify({ project_info: {}, client: [] }))).toBeNull();
    expect(readGoogleKey("not json")).toBeNull();
    expect(readGoogleKey("x".repeat(20_001))).toBeNull();
  });
  it("is an Apple team key with its issuer ID, key ID and .p8 text", () => {
    expect(readAppleKey(apple)).toEqual({ issuer: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34", key: PEM });
    expect(readAppleKey({ ...apple, issuer_id: "not-an-id" })).toBeNull();
    expect(readAppleKey({ ...apple, key_id: "no" })).toBeNull();
    expect(readAppleKey({ ...apple, key: "-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----" })).toBeNull();
    expect(readAppleKey(null)).toBeNull();
  });
  it("is shown only as a short name that cannot be used", () => {
    const g = keyLabel("google", readGoogleKey(google())!), a = keyLabel("apple", readAppleKey(apple)!);
    expect(g).toBe("quar…@monex-app.iam.gserviceaccount.com");
    expect(a).toBe("Key ••••XF34");
    for (const shown of [g, a]) { expect(shown).not.toContain("MIIabc"); expect(shown).not.toContain("57246542"); }
    expect(accountView({ store: "google", sealed: "q1:a:b", label: g, app_found: true, checked_at: "2026-12-22T00:00:00Z" })).toEqual({ label: g, app_found: true, checked_at: "2026-12-22T00:00:00Z" });
    expect(accountView({ store: "google", sealed: null, label: "", app_found: false, checked_at: "2026-12-22T00:00:00Z" })).toBeNull();
  });
  it("asks each store for a pass that lives ten minutes and reaches only publishing", () => {
    expect(googleClaims("a@b.iam.gserviceaccount.com", 1000)).toEqual({ iss: "a@b.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: 1000, exp: 1600 });
    expect(appleClaims("issuer", 1000)).toEqual({ iss: "issuer", iat: 1000, exp: 1600, aud: "appstoreconnect-v1" });
  });
});

describe("a signed pass", () => {
  const pem = async (key: CryptoKey) => `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey("pkcs8", key)).toString("base64")}\n-----END PRIVATE KEY-----`;
  const parts = (jwt: string) => { const [h, c, s] = jwt.split("."); return { head: JSON.parse(Buffer.from(h!, "base64url").toString()), signed: new TextEncoder().encode(`${h}.${c}`), sig: Buffer.from(s!, "base64url") }; };
  it("is one Google's key checks out (RS256)", async () => {
    const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
    const p = parts((await signedPass({}, { iss: "x" }, await pem(pair.privateKey), "RS256"))!);
    expect(p.head).toEqual({ alg: "RS256", typ: "JWT" });
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, p.sig, p.signed)).toBe(true);
  });
  it("is one Apple's key checks out (ES256), naming the key", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const p = parts((await signedPass({ kid: "2X9R4HXF34" }, { iss: "x" }, await pem(pair.privateKey), "ES256"))!);
    expect(p.head).toEqual({ kid: "2X9R4HXF34", alg: "ES256", typ: "JWT" });
    expect(p.sig.length).toBe(64);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, p.sig, p.signed)).toBe(true);
  });
  it("is never made from a key that cannot be read", async () => { expect(await signedPass({}, {}, PEM, "RS256")).toBeNull(); });
});

describe("what the owner is told when a store says no", () => {
  it("names the one thing to do for Google", () => {
    expect(playRefusal(404, '{"error":{"message":"Package not found: com.monex.app."}}').code).toBe("no_app");
    expect(playRefusal(403, "The caller does not have permission").code).toBe("no_access");
    expect(playRefusal(401, "").code).toBe("key_refused");
    expect(playRefusal(400, "Version code 3 has already been used.").code).toBe("already_there");
    expect(playRefusal(503, "").code).toBe("later");
    expect(playRefusal(400, "something else").message).toContain("Nothing was published");
  });
  it("names the one thing to do for Apple", () => {
    expect(appleRefusal(401).code).toBe("key_refused");
    expect(appleRefusal(403).code).toBe("no_access");
    expect(appleRefusal(500).code).toBe("later");
  });
});

describe("what is sent to a store", () => {
  it("uses only the owner's own words for the store page", () => {
    expect(playListing({ app_name: " Monex ", description: "Send money home." })).toEqual({ title: "Monex", fullDescription: "Send money home." });
    expect(playListing({ app_name: "Monex", description: "" })).toEqual({ title: "Monex" });
    expect(playListing({ app_name: null, description: "x" })).toBeNull();
  });
  it("takes two to eight JPEG pictures and nothing else", () => {
    const p = "data:image/jpeg;base64,/9j/4AAQ";
    expect(readPictures([p, p])).toEqual(["/9j/4AAQ", "/9j/4AAQ"]);
    expect(readPictures([p])).toBeNull();
    expect(readPictures(Array(9).fill(p))).toBeNull();
    expect(readPictures([p, "data:image/png;base64,AAAA"])).toBeNull();
    expect(readPictures([p, "https://example.com/a.jpg"])).toBeNull();
    expect(readPictures("no")).toBeNull();
  });
});

describe("when an iPhone package may be started", () => {
  const ok = { paid: true, url: "https://usequarter.com/bank/monex", bundleId: "com.monex.app", appName: "Monex", connected: true, appFound: true };
  it("needs the address, the details, the owner's Apple account, a paid launch and the app at Apple, in that order", () => {
    expect(iphoneRefusal(ok)).toBeNull();
    expect(iphoneRefusal({ ...ok, url: null })?.code).toBe("no_address");
    expect(iphoneRefusal({ ...ok, bundleId: null })?.code).toBe("no_details");
    expect(iphoneRefusal({ ...ok, connected: false, paid: false })?.code).toBe("not_connected");
    expect(iphoneRefusal({ ...ok, paid: false })?.code).toBe("not_paid");
    expect(iphoneRefusal({ ...ok, appFound: false })?.code).toBe("no_app");
  });
});

describe("the builder's recipe for an owner's iPhone app", () => {
  const y = readFileSync("codemagic.yaml", "utf8");
  const owner = y.slice(y.indexOf("  petal-ios-owner:\n")), petal = y.slice(y.indexOf("  petal-ios-testflight:\n"), y.indexOf("  petal-ios-owner:\n"));
  it("is the committed recipe", () => { expect(y).toBe(CODEMAGIC_YAML); expect(y.match(/^  petal-ios-owner:$/gm)).toHaveLength(1); });
  it("signs and sends with the owner's key only, never Petal's Apple account", () => {
    expect(owner).not.toContain("integrations:");
    expect(owner).not.toContain("apple_signing");
    expect(owner).not.toContain("auth: integration");
    expect(owner).toContain('app-store-connect publish --path "$CM_BUILD_DIR/petal-release.ipa"');
    expect(owner.indexOf("app-store-connect publish")).toBeGreaterThan(owner.indexOf("xcode-project build-ipa"));
    expect(owner).toContain("app-store-connect fetch-signing-files \"$PETAL_BUNDLE_ID\" --type IOS_APP_STORE --create");
  });
  it("leaves Petal's own iPhone recipe as it was", () => {
    expect(petal).toContain("app_store_connect: Petal");
    expect(petal).toContain("auth: integration");
    expect(petal).not.toContain("app-store-connect publish");
  });
});

describe("sending to a store, in the database", () => {
  let db: PGlite;
  const P = "11111111-1111-1111-1111-111111111111";
  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role service_role; create role anon; create role authenticated; create table rails_partners (id uuid primary key); create table quarter_store_submissions (partner_id uuid primary key);");
    for (const f of ["0073_quarter_app_packages", "0074_quarter_app_build_versions", "0075_quarter_store_accounts"]) await db.exec(readFileSync(`drizzle/migrations/${f}.sql`, "utf8"));
    await db.query("insert into rails_partners values ($1)", [P]);
  });
  afterAll(async () => { await db.close(); });
  it("sends one package once, and lets a failed send be tried again", async () => {
    const b = (await db.query<{ id: string }>("insert into quarter_app_builds (partner_id, kind, bundle_id, app_url, marked) values ($1,'store','com.monex.app','https://usequarter.com/bank/monex',false) returning id", [P])).rows[0]!.id;
    const send = () => db.query("insert into quarter_store_sends (partner_id, store, what, build_id) values ($1,'google','package',$2)", [P, b]);
    await send();
    await expect(send()).rejects.toThrow();
    await db.exec("update quarter_store_sends set status='failed'");
    await send();
    await db.exec("update quarter_store_sends set status='sent' where status='sending'");
    await expect(send()).rejects.toThrow();
  });
  it("records a package as Android unless it was made for iPhone", async () => {
    expect((await db.query<{ platform: string }>("select platform from quarter_app_builds limit 1")).rows[0]!.platform).toBe("android");
    await expect(db.exec("update quarter_app_builds set platform='windows'")).rejects.toThrow();
  });
  it("keeps one connection per business and store", async () => {
    await db.query("insert into quarter_store_accounts (partner_id, store, sealed, label) values ($1,'apple','q1:a:b','Key')", [P]);
    await expect(db.query("insert into quarter_store_accounts (partner_id, store, sealed, label) values ($1,'apple','q1:c:d','Key')", [P])).rejects.toThrow();
    await expect(db.query("insert into quarter_store_accounts (partner_id, store, sealed, label) values ($1,'amazon','x','Key')", [P])).rejects.toThrow();
  });
});
