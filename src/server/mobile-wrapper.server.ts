/**
 * Website → native app builds for API callers (Dev54 and other partners).
 *
 * The caller sends only app details (name, website URL, bundle id, icon,
 * features). Petal turns them into a tiny Capacitor source, hands it to its
 * own Codemagic runner, and returns a signed build handle. Callers never see
 * or supply runner credentials. Stateless: the source config travels inside
 * a signed, expiring link and the handle is HMAC-bound to the calling key.
 */
import { z } from "zod";
import { wrapperRuntimeFiles } from "./mobile-runtime";

const enc = new TextEncoder();
export const WRAPPER_SOURCE_TTL_SECONDS = 2 * 60 * 60;

/** Native features a caller may switch on; the runner maps each to its permissions. */
export const WRAPPER_FEATURES = ["biometrics", "haptics", "camera", "microphone", "push", "sharing", "purchases"] as const;

// Only RevenueCat's public per-store SDK keys travel in signed source, never secret REST keys.
const StorePurchasesConfig = z.object({
  mode: z.literal('store').optional(),
  androidApiKey: z.string().regex(/^goog_[A-Za-z0-9]{8,200}$/).optional(),
  iosApiKey: z.string().regex(/^appl_[A-Za-z0-9]{8,200}$/).optional(),
}).strict();
const PurchasesConfig = z.union([StorePurchasesConfig, z.object({
  mode: z.literal('test_store'),
  testApiKey: z.string().regex(/^test_[A-Za-z0-9]{8,200}$/),
}).strict()]);

// Firebase Android configuration is public application metadata, never a service-account key.
const FirebaseAndroidConfig = z.object({
  project_info: z.object({ project_number: z.string().regex(/^\d+$/), project_id: z.string().min(1).max(100), storage_bucket: z.string().max(200).optional(), firebase_url: z.string().url().optional() }),
  client: z.array(z.object({
    client_info: z.object({ mobilesdk_app_id: z.string().min(1).max(200), android_client_info: z.object({ package_name: z.string().min(1).max(155) }) }),
    api_key: z.array(z.object({ current_key: z.string().min(1).max(200) })).min(1).max(5),
    oauth_client: z.array(z.object({ client_id: z.string().max(300), client_type: z.number().int(), android_info: z.object({ package_name: z.string(), certificate_hash: z.string() }).optional() })).max(10).optional(),
  })).min(1).max(10),
  configuration_version: z.string().max(10).optional(),
});
const GoogleServicesJson = z.string().max(20000).transform((text, ctx) => {
  try {
    const raw: unknown = JSON.parse(text);
    if (/"(?:private_key|private_key_id|client_email)"\s*:/.test(text)) throw new Error('private credentials');
    const config = FirebaseAndroidConfig.parse(raw);
    return JSON.stringify(config);
  } catch { ctx.addIssue({ code: 'custom', message: 'Provide the public Android google-services.json, not a service-account credential' }); return z.NEVER; }
});

const HOST = /^(?=.{1,253}$)(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export const WrapperBuildSchema = z
  .object({
    appName: z.string().trim().min(1).max(30),
    url: z
      .string()
      .url()
      .max(500)
      .refine((u) => u.startsWith("https://"), "url must be https"),
    bundleId: z
      .string()
      .min(3)
      .max(155)
      .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}$/i, "bundleId must be reverse-DNS, e.g. com.acme.app"),
    platform: z.enum(["android", "ios"]),
    delivery: z.enum(["preview", "signed", "testflight"]).default("preview"),
    iconUrl: z
      .string()
      .url()
      .max(1000)
      .refine((u) => u.startsWith("https://"), "iconUrl must be https")
      .optional(),
    backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    /** Icon/text brightness, not the website theme. Auto follows theme-color. */
    statusBarTheme: z.enum(["light", "dark", "auto"]).default("auto"),
    features: z
      .array(z.enum(WRAPPER_FEATURES))
      .max(WRAPPER_FEATURES.length * 2)
      .default([])
      .transform((f) => Array.from(new Set(f))),
    allowedHosts: z.array(z.string().toLowerCase().regex(HOST)).max(20).default([]),
    /** true (default) = free preview with a native "Preview" mark; false = licensed build without it. */
    watermark: z.boolean().default(true),
    /** Custom app link scheme, e.g. "myapp" opens myapp://… in the app. */
    urlScheme: z
      .string()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9+.-]{1,31}$/, "urlScheme must be letters/digits, e.g. myapp")
      .refine((v) => !["http", "https", "file", "javascript", "data"].includes(v), "urlScheme is reserved")
      .optional(),
    /** Website hosts whose https links open in the app (Android App Links). */
    associatedDomains: z.array(z.string().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)).max(10).default([]),
    push: z.object({ android: z.object({ googleServicesJson: GoogleServicesJson }) }).optional(),
    purchases: PurchasesConfig.optional(),
    signing: z
      .object({
        android: z.object({
          keystoreBase64: z.string().min(1).max(2_000_000),
          keystorePassword: z.string().min(1).max(256),
          keyAlias: z.string().min(1).max(128),
          keyPassword: z.string().min(1).max(256),
          playServiceAccountJson: z.string().min(1).max(50_000).optional(),
        }),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.purchases?.mode === 'test_store' && (v.platform !== 'android' || v.delivery !== 'preview' || !v.watermark)) {
      ctx.addIssue({ code: 'custom', path: ['purchases', 'mode'], message: 'Test Store purchases require a watermarked Android preview; store and TestFlight builds must use platform SDK keys' });
    }
    if (v.features.includes('purchases') && v.purchases?.mode !== 'test_store' && !(v.platform === 'android' ? v.purchases?.androidApiKey : v.purchases?.iosApiKey)) {
      ctx.addIssue({ code: 'custom', path: ['purchases'], message: 'Purchases requires the RevenueCat public SDK key for the selected platform' });
    }
    if (v.purchases && !v.features.includes('purchases')) {
      ctx.addIssue({ code: 'custom', path: ['features'], message: 'Add purchases to features when supplying purchase configuration' });
    }
    if (v.push?.android && typeof v.push.android.googleServicesJson === 'string') {
      const config = FirebaseAndroidConfig.parse(JSON.parse(v.push.android.googleServicesJson));
      if (!config.client.some(c => c.client_info.android_client_info.package_name === v.bundleId)) ctx.addIssue({ code: 'custom', path: ['push', 'android'], message: 'Android push configuration must contain this app’s bundleId' });
    }
    const ok =
      (v.platform === "android" && (v.delivery === "preview" || v.delivery === "signed")) ||
      (v.platform === "ios" && v.delivery === "testflight");
    if (!ok) {
      ctx.addIssue({
        code: "custom",
        path: ["delivery"],
        message:
          v.platform === "ios"
            ? "iPhone apps can only be delivered through TestFlight (delivery: \"testflight\")"
            : "Android delivery must be \"preview\" (APK) or \"signed\" (Play internal testing)",
      });
    }
    if (v.delivery === "signed" && !v.signing?.android) {
      ctx.addIssue({ code: "custom", path: ["signing", "android"], message: "signed Android builds need signing.android" });
    }
  });

export type WrapperBuildInput = z.infer<typeof WrapperBuildSchema>;

/** The part of the request that is safe to put in the source link (no signing secrets). */
export type WrapperSourceConfig = Pick<
  WrapperBuildInput,
  "appName" | "url" | "bundleId" | "backgroundColor" | "features" | "allowedHosts"
> &
  Partial<Pick<WrapperBuildInput, "watermark" | "urlScheme" | "associatedDomains" | "statusBarTheme" | "push" | "purchases" | "delivery">>;

export function workflowFor(input: Pick<WrapperBuildInput, "platform" | "delivery">): string {
  if (input.platform === "ios") return "petal-ios-testflight";
  return input.delivery === "signed" ? "petal-default-signed" : "petal-default";
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The files the runner downloads: a Capacitor shell that loads the website. */
export function buildWrapperSource(cfg: WrapperSourceConfig): { files: Array<{ path: string; content: string }> } {
  if (cfg.purchases?.mode === 'test_store' && (cfg.delivery !== 'preview' || cfg.watermark !== true)) throw new Error('Test Store source requires a watermarked preview');
  const host = new URL(cfg.url).hostname.toLowerCase();
  const allow: string[] = [];
  for (const h of [host, `*.${host}`, ...(cfg.allowedHosts ?? [])]) if (!allow.includes(h)) allow.push(h);
  const capacitor: Record<string, unknown> = {
    appId: cfg.bundleId,
    appName: cfg.appName,
    webDir: "dist",
    server: { url: cfg.url, androidScheme: "https", allowNavigation: allow },
    appendUserAgent: "PetalNative",
    android: { allowMixedContent: false },
  };
  capacitor.backgroundColor = cfg.backgroundColor ?? "#FFFFFF";
  const name = escapeHtml(cfg.appName);
  return {
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          { name: "app-shell", version: "1.0.0", private: true, scripts: { build: "mkdir -p dist && cp index.html dist/index.html" } },
          null,
          2,
        ),
      },
      {
        path: "index.html",
        content: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${name}</title></head><body style="margin:0">Loading ${name}…</body></html>`,
      },
      { path: "capacitor.config.json", content: JSON.stringify(capacitor, null, 2) },
      {
        path: "petal.native.json",
        content: JSON.stringify({
          features: cfg.features ?? [],
          watermark: cfg.watermark ?? false,
          linkHosts: cfg.associatedDomains ?? [],
          linkSchemes: cfg.urlScheme ? [cfg.urlScheme] : [],
          statusBarTheme: cfg.statusBarTheme ?? "auto",
          pushConfigured: !!cfg.push?.android,
          ...(cfg.purchases ? { purchases: cfg.purchases } : {}),
          ...(cfg.delivery ? { delivery: cfg.delivery } : {}),
        }),
      },
      ...(cfg.push?.android ? [{ path: "google-services.json", content: cfg.push.android.googleServicesJson }] : []),
      ...wrapperRuntimeFiles(),
    ],
  };
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function b64url(s: string): string {
  return btoa(String.fromCharCode(...enc.encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export async function signWrapperSourceLink(args: {
  baseUrl: string;
  config: WrapperSourceConfig;
  secret: string;
  nowSeconds?: number;
}): Promise<string> {
  const c = b64url(JSON.stringify(args.config));
  const exp = (args.nowSeconds ?? Math.floor(Date.now() / 1000)) + WRAPPER_SOURCE_TTL_SECONDS;
  const sig = await hmacHex(args.secret, `wrapper-source.${c}.${exp}`);
  const u = new URL("/api/public/mobile/wrapper-source", args.baseUrl);
  u.searchParams.set("c", c);
  u.searchParams.set("e", String(exp));
  u.searchParams.set("s", sig);
  return u.toString();
}

/** Returns the config when the link is genuine and unexpired, else null. */
export async function verifyWrapperSourceLink(args: {
  c: string;
  exp: number;
  sig: string;
  secret: string;
  nowSeconds?: number;
}): Promise<WrapperSourceConfig | null> {
  const now = args.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(args.exp) || args.exp < now || args.exp > now + WRAPPER_SOURCE_TTL_SECONDS + 60) return null;
  const expected = await hmacHex(args.secret, `wrapper-source.${args.c}.${args.exp}`);
  if (!sameString(expected, args.sig)) return null;
  try {
    return JSON.parse(fromB64url(args.c)) as WrapperSourceConfig;
  } catch {
    return null;
  }
}

/** Build handles are bound to the caller so one partner cannot read another's builds. */
export async function signBuildHandle(runnerBuildId: string, callerTag: string, secret: string): Promise<string> {
  const sig = (await hmacHex(secret, `wrapper-build.${runnerBuildId}.${callerTag}`)).slice(0, 32);
  return `mb_${runnerBuildId}_${sig}`;
}

export async function verifyBuildHandle(handle: string, callerTag: string, secret: string): Promise<string | null> {
  const m = /^mb_([A-Za-z0-9]{8,64})_([0-9a-f]{32})$/.exec(handle);
  if (!m) return null;
  const expected = (await hmacHex(secret, `wrapper-build.${m[1]}.${callerTag}`)).slice(0, 32);
  return sameString(expected, m[2]) ? m[1] : null;
}

/** Signing material → the env names the signed workflow reads. Never stored. */
export function signingEnvFor(input: WrapperBuildInput): Record<string, string> | undefined {
  const a = input.signing?.android;
  if (input.delivery !== "signed" || !a) return undefined;
  const env: Record<string, string> = {
    ANDROID_KEYSTORE_BASE64: a.keystoreBase64,
    ANDROID_KEYSTORE_PASSWORD: a.keystorePassword,
    ANDROID_KEY_ALIAS: a.keyAlias,
    ANDROID_KEY_PASSWORD: a.keyPassword,
  };
  if (a.playServiceAccountJson) env.PLAY_SERVICE_ACCOUNT_JSON = a.playServiceAccountJson;
  return env;
}
