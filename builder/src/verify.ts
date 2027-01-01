/**
 * Petal Verifier — drives a real headless browser over a freshly-deployed
 * project and reports what actually happens.
 *
 * This is the layer between "the build compiled" and "the app works". Every
 * other check in the pipeline is static: esbuild, the repair passes, and the
 * critic all read source. None of them can see a blank hero, a route that
 * throws on mount, a sign-up form that never creates a session, or a Create
 * button that 500s. A browser can.
 *
 * Runs against the deployed Pages URL, so it exercises the same bundle the
 * user is about to look at — not a dev server with different semantics.
 *
 * Three escalating passes, each gated on the previous one:
 *   1. crawl   — visit every public route, collect console/page/network
 *                errors, and measure the DOM for blank or collapsed sections.
 *   2. auth    — sign up a disposable user through the app's own form, then
 *                re-crawl the routes that were previously gated.
 *   3. flows   — run declarative write flows (create a record, submit a form)
 *                as that signed-in user.
 *
 * Safety: everything runs against the *user's own* deployed app with their own
 * backend, so pass 2 and 3 write real rows. Callers must only send flows they
 * are willing to have executed, and every seeded account is tagged with the
 * PETAL_TEST_TAG below so it can be identified and cleaned up later.
 */
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type ConsoleMessage,
} from "playwright";
import { isTransientEdgeStatus } from "./deploy-status.js";
import { normalizeSelectorPart, splitSelector } from "./selector.js";
import { Heartbeat } from "./progress.js";

export class VerifyError extends Error {}

/** Every seeded artifact carries this marker so it is identifiable as ours. */
export const PETAL_TEST_TAG = "petal-verify";

export interface VerifyStep {
  action: "goto" | "click" | "fill" | "select" | "expectText" | "expectUrl" | "wait";
  /** goto */
  path?: string;
  /** click / fill / select — CSS selector, or `text=…` for Playwright text engine. */
  selector?: string;
  /** fill / select / expectText / expectUrl */
  value?: string;
  /** wait — milliseconds, capped. */
  ms?: number;
  /** Non-fatal steps let the flow continue when the element is genuinely optional. */
  optional?: boolean;
}

export interface VerifyFlow {
  name: string;
  /** Run this flow only after a successful sign-in. */
  requiresAuth?: boolean;
  steps: VerifyStep[];
}

export interface VerifyAuthPlan {
  /** Route holding the sign-up form. */
  signupPath: string;
  /** Route holding the sign-in form (often the same route, different tab). */
  loginPath: string;
  email: string;
  password: string;
  name?: string;
  /** Routes that should become reachable once signed in. */
  protectedRoutes: string[];
}

export interface VerifyPlan {
  baseUrl: string;
  routes: string[];
  auth?: VerifyAuthPlan;
  flows?: VerifyFlow[];
  /** Attach a JPEG screenshot per route. Off keeps the report small. */
  screenshots?: boolean;
  /**
   * Visual QA pass — capture a small set of compressed screenshots at mobile
   * and desktop widths so Petal can score them with a vision model. Separate
   * from `screenshots` (which is per-route debug output and gets stripped
   * before the callback).
   */
  visual?: {
    /** Viewport widths to capture. Defaults to [390, 1440]. */
    widths?: number[];
    /** Routes to capture. Defaults to the first two planned routes. */
    routes?: string[];
  };
  /**
   * A practice sign-in for an app whose signed-in screens work only through a sealed outside service. The
   * pass is placed where the app's own helper keeps it, so `routes` open as that practice customer. It can
   * only read, and only practice money is behind it.
   */
  door?: { pass: string; seconds: number; routes: string[]; /** Where one read is tried first, to learn whether the pass is accepted. */ check: string };
}

export interface VisualShot {
  path: string;
  width: number;
  /** data:image/jpeg;base64,… */
  image: string;
}


export interface RouteFinding {
  path: string;
  httpStatus: number | null;
  /** Rendered app root was empty or near-empty after hydration. */
  blank: boolean;
  /** Route rendered a framework/error-boundary screen rather than content. */
  errorScreen: boolean;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  /** Layout defects measured in the live DOM (the "black gap" class of bug). */
  layout: string[];
  /** Signed-in visit rather than an anonymous one. */
  authed?: boolean;
  screenshot?: string;
}

export interface FlowFinding {
  name: string;
  ok: boolean;
  failedStep?: string;
  error?: string;
  consoleErrors: string[];
  screenshot?: string;
}

export interface AuthFinding {
  attempted: boolean;
  signedUp: boolean;
  signedIn: boolean;
  /** Sign-up succeeded but the backend requires email confirmation first. */
  confirmationRequired?: boolean;
  error?: string;
  screenshot?: string;
}

export interface VerifyReport {
  ok: boolean;
  baseUrl: string;
  durationMs: number;
  routes: RouteFinding[];
  auth?: AuthFinding;
  flows: FlowFinding[];
  /** The practice sign-in was refused, so the signed-in screens that were opened were the signed-out ones. */
  doorRefused?: boolean;
  /** Ranked, human-readable defects. This is what gets fed back to the model. */
  defects: string[];
  /** Visual QA screenshots, scored downstream by a vision model. */
  visual?: VisualShot[];
}


export const MAX_ROUTES = 12;
/** Signed-in screens opened with a practice sign-in. */
export const MAX_DOOR_ROUTES = 8;
/** Where the app's helper keeps its view-only pass for the tab. */
const DOOR_KEY = "quarter:pass";

/** Runs in the page before its own code: the practice pass, as the app's helper would have kept it. */
export function placeDoorPass(door: { key: string; pass: string; seconds: number }): void {
  try {
    window.sessionStorage.setItem(door.key, JSON.stringify({ token: door.pass, until: Date.now() + door.seconds * 1000, practice: true }));
  } catch {
    /* a page that cannot keep it simply shows its signed-out screen, which the check reports */
  }
}
export const MAX_FLOWS = 4;
export const MAX_STEPS_PER_FLOW = 20;
const NAV_TIMEOUT_MS = 90_000;
const SETTLE_MS = 1_200;
const STEP_TIMEOUT_MS = 30_000;
const MAX_WAIT_MS = 8_000;
/**
 * Browser checks are never cut off for taking long — only for going silent.
 * Each route, step, and screenshot beats the heartbeat; this is the quiet
 * window after which the session is treated as hung.
 */
export const VERIFY_QUIET_MS = Number(process.env.VERIFY_QUIET_MS ?? 9 * 60 * 1000);
const ROUTE_RETRY_DELAYS_MS = [2_000, 4_000, 8_000];

/** Console noise that says nothing about whether the app works. */
const IGNORED_CONSOLE = [
  /favicon/i,
  /download the react devtools/i,
  /\[vite\]/i,
  /sourcemap/i,
  /was preloaded using link preload but not used/i,
  /third-party cookie/i,
  /googletagmanager|analytics|hotjar|sentry/i,
  /track-runtime-error/i,
  /petal:runtime/i,
  /blocked by CORS policy.*buildwithpetal\.com\/api\/public\/track-runtime-error/i,
  /^\s*$/,
];

function isNoise(text: string): boolean {
  return IGNORED_CONSOLE.some((re) => re.test(text));
}

function truncate(s: string, n = 300): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n) + "…" : one;
}

function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return base + p;
}

/**
 * Measure the rendered page for the defects that repeatedly ship past static
 * checks. Runs in the page, so it sees final computed layout — not JSX.
 */
type DomProbeResult = {
  blank: boolean;
  errorScreen: boolean;
  problems: string[];
  textLength: number;
};

// Pass an executable function to Playwright rather than JavaScript source as a
// string. Playwright serializes and invokes functions itself, which removes the
// ambiguity that previously allowed a function value (and then `undefined`)
// to come back instead of the probe result.
export function inspectDom(): DomProbeResult {
  const root = (
    document.querySelector('#root') ||
    document.querySelector('#app') ||
    document.body
  ) as HTMLElement;
  const text = (root.innerText || '').trim();
  const vw = window.innerWidth;
  const problems = [];

  // A framework error boundary or a raw stack rendered as the page.
  const errorScreen = /Minified React error|Unexpected Application Error|Invariant failed|Cannot find variable|is not defined|Application error: a client-side exception/i.test(text);

  // Nothing rendered, or a spinner that never resolved.
  const blank = text.length < 40 && root.querySelectorAll('img, svg, video, canvas').length === 0;

  // Horizontal overflow — the mobile-breaks-everything bug.
  if (document.documentElement.scrollWidth > vw + 4) {
    problems.push('page scrolls horizontally (' + document.documentElement.scrollWidth + 'px wide in a ' + vw + 'px viewport)');
  }

  const sections = Array.from(
    root.querySelectorAll<HTMLElement>('section, main > div, [data-section]'),
  );
  for (const el of sections.slice(0, 40)) {
    const r = el.getBoundingClientRect();
    if (r.width < 4) continue;
    const inner = (el.innerText || '').trim();
    const hasMedia = el.querySelector('img, svg, video, canvas, iframe');
    // A tall block with no text and no media is the "black gap" defect.
    if (r.height > 160 && inner.length === 0 && !hasMedia) {
      problems.push('empty ' + r.height.toFixed(0) + 'px tall block (<' + el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? ' class="' + el.className.slice(0, 60) + '"' : '') + '>) renders nothing');
    }
  }

  // Unresolved template holes the model left behind.
  const placeholder = text.match(/\\{\\{[^}]{1,40}\\}\\}|\\blorem ipsum\\b|TODO:|PLACEHOLDER/i);
  if (placeholder) problems.push('placeholder text visible on the page: "' + placeholder[0].slice(0, 60) + '"');

  // Images that resolved to nothing.
  const brokenImgs = Array.from(document.images).filter((img) => img.complete && img.naturalWidth === 0);
  if (brokenImgs.length) {
    problems.push(brokenImgs.length + ' image(s) failed to load, e.g. ' + (brokenImgs[0].getAttribute('src') || '(no src)').slice(0, 80));
  }

  // The first screen of the home page, measured rather than judged: a headline
  // that wraps too far, or one so large that the main button starts below the
  // window. Media is checked only after the page has settled; small icons and
  // logos are not a first-screen visual. Only the home page before scrolling counts.
  const h1 = location.pathname === '/' && window.scrollY === 0 ? root.querySelector<HTMLElement>('h1') : null;
  if (h1) {
    const vh = window.innerHeight;
    const hr = h1.getBoundingClientRect();
    const cs = getComputedStyle(h1);
    const size = parseFloat(cs.fontSize) || 0;
    const lineHeight = parseFloat(cs.lineHeight) > 0 ? parseFloat(cs.lineHeight) : size * 1.15;
    if (size >= 36 && hr.width > 4 && hr.top < vh) {
      const lines = Math.round((hr.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0)) / lineHeight);
      const most = vw >= 900 ? 3 : 5;
      if (lines > most) {
        problems.push('first screen: the main headline wraps to ' + lines + ' lines at ' + vw + 'px wide (at most ' + most + ' reads well). Shorten it to 4-9 words, then reduce its size if it still wraps.');
      }
      const scope = h1.closest('section, [data-section]') || h1.parentElement?.parentElement || root;
      const action = Array.from(scope.querySelectorAll<HTMLElement>('a[href], button')).find((el) => {
        if (!(h1.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 80 && r.height >= 36 && getComputedStyle(el).visibility !== 'hidden';
      });
      if (action) {
        const media = Array.from(scope.querySelectorAll<HTMLElement>('img, video, canvas, svg, [data-product-preview]')).some((el) => {
          const r = el.getBoundingClientRect(), style = getComputedStyle(el);
          if (r.width < 120 || r.height < 80 || r.top >= vh || r.bottom <= 0 || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
          return !(el instanceof HTMLImageElement) || (el.complete && el.naturalWidth > 0);
        }) || Array.from(scope.querySelectorAll<HTMLElement>('*')).some((el) => {
          const r = el.getBoundingClientRect();
          return r.width >= 120 && r.height >= 80 && r.top < vh && r.bottom > 0 && getComputedStyle(el).backgroundImage !== 'none' && getComputedStyle(el).backgroundImage.includes('url(');
        });
        if (!media) problems.push('first screen: no loaded photograph or substantial product visual is visible alongside the opening and its main action at ' + vw + 'x' + vh + '.');
        const ar = action.getBoundingClientRect();
        if (ar.bottom > vh) {
          problems.push('first screen: the main button "' + (action.innerText || '').trim().slice(0, 40) + '" sits ' + Math.round(ar.bottom - vh) + 'px below the bottom of a ' + vw + 'x' + vh + ' window, so a visitor must scroll to act. Shorten or shrink the headline and tighten the space above it.');
        }
      }
    }
  }

  return { blank, errorScreen, problems, textLength: text.length };
}

/**
 * Readability, measured rather than judged: each piece of visible text against the colour really behind it
 * (WCAG contrast). Runs in the page and is self-contained, because Playwright serialises it. Text over a
 * picture or a gradient cannot be measured this way and is left to the screenshot review. At most three
 * findings, the least readable first, one per pair of colours.
 */
export function contrastProblems(): string[] {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  if (!cx) return [];
  type C = { r: number; g: number; b: number; a: number };
  const memo = new Map<string, C>();
  // The canvas reads every colour format a browser reports (rgb, oklch, oklab, color()).
  const parse = (value: string): C => {
    const known = memo.get(value);
    if (known) return known;
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = 'rgba(0,0,0,0)';
    cx.fillStyle = value;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    const a = (d[3] ?? 0) / 255;
    // Canvas pixels are premultiplied on read-back only in rounding; divide out a partial alpha.
    const c = a === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r: d[0] ?? 0, g: d[1] ?? 0, b: d[2] ?? 0, a };
    memo.set(value, c);
    return c;
  };
  const over = (top: C, under: C): C => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = (c: C) => {
    const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const hex = (c: C) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  // What is behind an element: its own and its ancestors' fills, bottom up. Null when a picture or gradient is in the way.
  const behind = (el: Element): C | null => {
    const stack: C[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') return null;
      if (Number(s.opacity) < 1) return null;
      // A layer drawn by ::before or ::after (a scrim, a tint) is not the element's own fill.
      for (const pseudo of ['::before', '::after']) {
        const ps = getComputedStyle(n, pseudo);
        if (ps.content && ps.content !== 'none' && ((ps.backgroundImage && ps.backgroundImage !== 'none') || parse(ps.backgroundColor).a > 0)) return null;
      }
      const c = parse(s.backgroundColor);
      if (c.a > 0) { stack.push(c); if (c.a >= 1) break; }
    }
    let base: C = { r: 255, g: 255, b: 255, a: 1 };
    for (const c of stack.reverse()) base = over(c, base);
    return base;
  };
  // True only when the ancestors' fills are what is really painted under the text: nothing that is not an
  // ancestor (a picture, a video, a coloured layer placed behind or over it) sits at the text's own spot.
  // Asked only of text that measured too low, which is first brought into view, because the browser answers
  // "what is at this point" only for what is on screen.
  const onOwnFill = (el: Element): boolean => {
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
    const at = document.elementsFromPoint(x, y);
    if (!at.length || !at.some((e) => e === el || el.contains(e) || e.contains(el))) return false;
    for (const e of at) {
      if (e === el || el.contains(e)) continue;
      if (e.contains(el)) {
        // An ancestor with a solid fill hides everything under it: nothing further down matters.
        if (parse(getComputedStyle(e).backgroundColor).a >= 1) return true;
        continue;
      }
      const s = getComputedStyle(e);
      if (/^(img|video|canvas|svg|picture|iframe)$/i.test(e.tagName) || e.closest('svg')) return false;
      if ((s.backgroundImage && s.backgroundImage !== 'none') || parse(s.backgroundColor).a > 0) return false;
    }
    return true;
  };
  const scrollX0 = window.scrollX, scrollY0 = window.scrollY;
  const found: Array<{ ratio: number; need: number; key: string; said: string; fg: string; bg: string }> = [];
  const seen = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let looked = 0;
  for (let node = walker.nextNode(); node && looked < 900; node = walker.nextNode()) {
    const said = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
    const el = node.parentElement;
    if (said.length < 2 || !el || !/[A-Za-z0-9]/.test(said)) continue;
    if (el.closest('[disabled], [aria-disabled="true"], [aria-hidden="true"], script, style, noscript, [data-petal-badge], [data-custard-widget]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue;
    const clip = s.getPropertyValue('background-clip') || s.getPropertyValue('-webkit-background-clip');
    if (clip === 'text') continue;
    looked++;
    const bg = behind(el);
    if (!bg) continue;
    const fg = over(parse(s.color), bg);
    const a = lum(fg), b = lum(bg);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const px = parseFloat(s.fontSize) || 16;
    const need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio >= need - 0.05) continue;
    const key = hex(fg) + ' on ' + hex(bg);
    if (seen.has(key)) continue;
    if (!onOwnFill(el)) continue;
    seen.add(key);
    found.push({ ratio, need, key, said: said.slice(0, 40), fg: hex(fg), bg: hex(bg) });
  }
  window.scrollTo(scrollX0, scrollY0);
  return found
    .sort((x, y) => x.ratio / x.need - y.ratio / y.need)
    .slice(0, 3)
    .map((f) => 'colour contrast: "' + f.said + '" is ' + f.fg + ' text on ' + f.bg + ', ' + f.ratio.toFixed(1) + ' to 1 where ' + f.need + ' to 1 is needed at ' + window.innerWidth + 'px wide. Use the text colour made for that surface.');
}

interface PageWatch {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
}

/**
 * Production React reports crashes as "Minified React error #31" plus an
 * encoded args list. Left as-is, the repair pass sees no actionable text and
 * retries the identical build. Translate the ones we actually hit.
 */
const REACT_ERROR_TEXT: Record<string, string> = {
  "31": "Objects are not valid as a React child. A component rendered a plain object where a string/element was expected — usually a { label, href } style prop passed into a slot that renders its value directly.",
  "130": "Element type is invalid: a component rendered undefined — usually a wrong import (default vs named) or a missing export.",
  "137": "A text node cannot appear as a child of <table>/<tbody>: check whitespace between table elements.",
  "185": "Too many re-renders: a setState call runs during render — move it into an event handler or useEffect.",
  "418": "Hydration mismatch: server and client rendered different markup.",
  "425": "Hydration text mismatch: the rendered text differs between server and client.",
};

function decodeReactError(text: string): string {
  const m = /Minified React error #(\d+)/.exec(text);
  if (!m) return text;
  const explain = REACT_ERROR_TEXT[m[1]!];
  const args = [...text.matchAll(/args\[\]=([^&\s]+)/g)]
    .map((a) => {
      try {
        return decodeURIComponent(a[1]!);
      } catch {
        return a[1]!;
      }
    })
    .filter(Boolean);
  const parts = [`React error #${m[1]}`];
  if (explain) parts.push(explain);
  if (args.length > 0) parts.push(`details: ${args.join(", ")}`);
  return parts.join(" — ");
}


function locate(page: Page, selector: string) {
  const parts = splitSelector(selector).map(normalizeSelectorPart);
  const engine = (x: string) => /(^|>> )(text|role|xpath|id|data-testid)=/.test(x) || x.startsWith("//");
  if (parts.length === 1) return page.locator(parts[0]);
  if (!parts.some(engine)) return page.locator(selector);
  return parts.slice(1).reduce((acc, x) => acc.or(page.locator(x)), page.locator(parts[0]));
}

function watchPage(page: Page): PageWatch {
  const watch: PageWatch = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const text = truncate(decodeReactError(msg.text()));
    if (isNoise(text) || watch.consoleErrors.includes(text)) return;
    if (watch.consoleErrors.length < 12) watch.consoleErrors.push(text);
  });

  page.on("pageerror", (err) => {
    const text = truncate(decodeReactError(err.message));
    if (watch.pageErrors.includes(text)) return;
    if (watch.pageErrors.length < 12) watch.pageErrors.push(text);
  });
  page.on("response", (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    // Favicons and analytics beacons are not product defects.
    if (/favicon|analytics|gtag|hotjar|sentry|track-runtime-error|\.map$/i.test(url)) return;
    const entry = `${status} ${truncate(url, 140)}`;
    if (watch.failedRequests.includes(entry)) return;
    if (watch.failedRequests.length < 12) watch.failedRequests.push(entry);
  });
  return watch;
}

function resetWatch(watch: PageWatch) {
  watch.consoleErrors.length = 0;
  watch.pageErrors.length = 0;
  watch.failedRequests.length = 0;
}

/**
 * Wait until the app has finished its first data loads: network idle, then
 * loading placeholders (skeletons, pulse spinners, aria-busy) gone — bounded.
 * Snapshots taken 1.2s after DOMContentLoaded caught apps mid-fetch (sign-in
 * check + records from the cloud backend) and were judged "blank".
 */
async function waitForAppSettled(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page
    .waitForFunction(
      () =>
        !document.querySelector(
          '[aria-busy="true"], .animate-pulse, [data-slot="skeleton"], [class*="skeleton" i]',
        ),
      undefined,
      { timeout: 6_000 },
    )
    .catch(() => {});
  // Fonts and the first-screen images must resolve before measuring. Each wait is bounded.
  await page.evaluate(async () => {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
    const above = Array.from(document.images).filter((img) => img.getBoundingClientRect().top < innerHeight);
    await Promise.race([Promise.all(above.map((img) => img.decode().catch(() => undefined))), new Promise((resolve) => setTimeout(resolve, 5000))]);
  });
}

/** Visual QA caps — the callback body is signed and parsed whole. */
const VISUAL_MAX_SHOTS = 12;
const VISUAL_MAX_BYTES = 2_600_000;
/** Phone, tablet, desktop. A design is only verified when all three are seen. */
const VISUAL_DEFAULT_WIDTHS = [390, 1440, 820];
const VISUAL_MAX_ROUTES = 4;

/**
 * Capture compressed screenshots at phone, tablet and desktop widths.
 * These are scored by a vision model on the Petal side against the frontend
 * craft rules; any defects it finds join the repair loop.
 *
 * When sign-in succeeded, the captured session is reused so gated screens
 * (dashboards, settings, account) are reviewed too instead of only ever
 * showing the login form.
 */
async function captureVisual(
  browser: Browser,
  plan: VerifyPlan,
  storageState?: Awaited<ReturnType<BrowserContext["storageState"]>>,
): Promise<VisualShot[]> {
  // A practice sign-in puts the app's first signed-in screen straight after the home page, so it is always pictured.
  const doorFirst = plan.door?.routes[0];
  const widths = (plan.visual?.widths?.length ? plan.visual.widths : VISUAL_DEFAULT_WIDTHS)
    .filter((w) => Number.isFinite(w) && w >= 320 && w <= 2000)
    .slice(0, 3)
    .sort((a, b) => (a >= 700 && a < 1000 ? 1 : 0) - (b >= 700 && b < 1000 ? 1 : 0));
  const routes = Array.from(new Set(["/", ...(doorFirst ? [doorFirst] : []), ...(plan.visual?.routes?.length ? plan.visual.routes : plan.routes)]))
    .filter((p) => typeof p === "string" && p.startsWith("/"))
    .slice(0, VISUAL_MAX_ROUTES);
  if (!widths.length || !routes.length) return [];

  const shots: VisualShot[] = [];
  let bytes = 0;

  for (const width of widths) {
    const context = await browser.newContext({
      viewport: { width, height: width < 700 ? 844 : 900 },
      deviceScaleFactor: 1,
      isMobile: width < 700,
      hasTouch: width < 700,
      ...(storageState ? { storageState } : {}),
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 PetalVerifier",
    });
    context.setDefaultTimeout(STEP_TIMEOUT_MS);
    if (plan.door) await context.addInitScript(placeDoorPass, { key: DOOR_KEY, pass: plan.door.pass, seconds: plan.door.seconds });
    const page = await context.newPage();
    try {
      for (const path of routes) {
        if (shots.length >= VISUAL_MAX_SHOTS || bytes >= VISUAL_MAX_BYTES) break;
        try {
          await page.goto(new URL(path, plan.baseUrl).toString(), {
            waitUntil: "domcontentloaded",
            timeout: NAV_TIMEOUT_MS,
          });
          await waitForAppSettled(page);
          const buf = await page.screenshot({ type: "jpeg", quality: 45 });
          const image = `data:image/jpeg;base64,${buf.toString("base64")}`;
          if (bytes + image.length > VISUAL_MAX_BYTES) continue;
          bytes += image.length;
          shots.push({ path, width, image });
        } catch {
          /* one missing shot never blocks the rest */
        }
      }
    } finally {
      await context.close().catch(() => {});
    }
  }

  return shots;
}

/** Whether the service still accepts the practice pass: one read, asked from a page of the app itself. */
async function doorAccepted(browser: Browser, baseUrl: string, door: NonNullable<VerifyPlan["door"]>): Promise<boolean> {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(joinUrl(baseUrl, "/"), { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
    return await page.evaluate(async ({ url, pass }) => {
      try {
        const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${pass}` }, body: JSON.stringify({ name: "home", input: {} }) });
        return r.ok;
      } catch { return false; }
    }, { url: door.check, pass: door.pass });
  } catch {
    return false;
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function shot(page: Page, enabled: boolean): Promise<string | undefined> {

  if (!enabled) return undefined;
  try {
    const buf = await page.screenshot({ type: "jpeg", quality: 55 });
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return undefined;
  }
}

async function visitRoute(
  page: Page,
  watch: PageWatch,
  baseUrl: string,
  path: string,
  opts: { screenshots: boolean; authed?: boolean },
): Promise<RouteFinding> {
  resetWatch(watch);
  const finding: RouteFinding = {
    path,
    httpStatus: null,
    blank: false,
    errorScreen: false,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    layout: [],
    ...(opts.authed ? { authed: true } : {}),
  };

  try {
    for (let attempt = 0; attempt <= ROUTE_RETRY_DELAYS_MS.length; attempt++) {
      const res = await page.goto(joinUrl(baseUrl, path), {
        waitUntil: "domcontentloaded",
        timeout: NAV_TIMEOUT_MS,
      });
      finding.httpStatus = res?.status() ?? null;
      if (!isTransientEdgeStatus(finding.httpStatus) || attempt === ROUTE_RETRY_DELAYS_MS.length) {
        break;
      }

      // A gateway response while a deployment is propagating belongs to the
      // hosting layer, not the generated app. Clear the console/network events
      // emitted by that failed navigation so a successful retry is judged on
      // its own evidence rather than being poisoned by the transient attempt.
      resetWatch(watch);
      await page.waitForTimeout(ROUTE_RETRY_DELAYS_MS[attempt]);
    }
  } catch (err) {
    finding.pageErrors.push(truncate(err instanceof Error ? err.message : String(err)));
    return finding;
  }

  // Let hydration, fonts, and first data fetches settle before measuring.
  await waitForAppSettled(page);

  try {
    const probe = await page.evaluate(inspectDom);
    // A probe that returns nothing is an instrumentation failure, not an app
    // defect — stay silent rather than reporting a phantom broken route.
    if (probe && typeof probe === "object") {
      finding.blank = probe.blank === true;
      finding.errorScreen = probe.errorScreen === true;
      finding.layout = Array.isArray(probe.problems) ? probe.problems.slice(0, 6) : [];
      // Readability is measured apart from layout, so a page with many layout findings still reports it.
      if (!finding.blank && !finding.errorScreen) {
        const unreadable = await page.evaluate(contrastProblems).catch(() => [] as string[]);
        if (Array.isArray(unreadable)) finding.layout.push(...unreadable.slice(0, 3));
      }
    } else {
      console.warn(`[verify] DOM probe returned no result for ${path} — skipping DOM checks`);
    }
  } catch (err) {
    // Instrumentation failure: log it, but never surface it to the user as an
    // app error. Real app errors already arrive via console/pageerror events.
    console.warn(`[verify] DOM probe failed on ${path}:`, err);
  }


  finding.consoleErrors = [...watch.consoleErrors];
  finding.pageErrors.push(...watch.pageErrors);
  finding.failedRequests = [...watch.failedRequests];
  finding.screenshot = await shot(page, opts.screenshots);
  return finding;
}

/** Best-effort locator for a field, tolerant of however the app labelled it. */
async function findField(page: Page, kind: "email" | "password" | "name"): Promise<string | null> {
  const candidates: Record<typeof kind, string[]> = {
    email: [
      'input[type="email"]',
      'input[name="email" i]',
      'input[id="email" i]',
      'input[placeholder*="email" i]',
      'input[autocomplete="email"]',
    ],
    password: [
      'input[type="password"]:not([name*="confirm" i]):not([id*="confirm" i])',
      'input[name="password" i]',
      'input[placeholder*="password" i]',
    ],
    name: [
      'input[name*="name" i]:not([name*="user" i])',
      'input[id*="name" i]',
      'input[placeholder*="name" i]',
    ],
  } as const;

  for (const sel of candidates[kind]) {
    const loc = page.locator(sel).first();
    if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) return sel;
  }
  return null;
}

async function clickSubmit(page: Page, intent: RegExp): Promise<boolean> {
  const byText = page.getByRole("button", { name: intent }).first();
  if ((await byText.count()) > 0 && (await byText.isVisible().catch(() => false))) {
    await byText.click({ timeout: STEP_TIMEOUT_MS });
    return true;
  }
  const submit = page.locator('button[type="submit"], input[type="submit"]').first();
  if ((await submit.count()) > 0 && (await submit.isVisible().catch(() => false))) {
    await submit.click({ timeout: STEP_TIMEOUT_MS });
    return true;
  }
  return false;
}

/** True once the app looks signed in: away from the auth route, or showing sign-out. */
async function looksSignedIn(page: Page, authPaths: string[]): Promise<boolean> {
  const path = new URL(page.url()).pathname.replace(/\/+$/, "") || "/";
  const stillOnAuth = authPaths.some((p) => (p.replace(/\/+$/, "") || "/") === path);
  if (!stillOnAuth) return true;
  const signOut = page.getByRole("button", { name: /sign ?out|log ?out/i }).first();
  if ((await signOut.count().catch(() => 0)) > 0) return true;
  const signOutLink = page.getByRole("link", { name: /sign ?out|log ?out|dashboard|account/i }).first();
  return (await signOutLink.count().catch(() => 0)) > 0;
}

/** Surface whatever the app is complaining about, so the model can fix the cause. */
async function readAuthError(page: Page): Promise<string | undefined> {
  const text = await page
    .evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[role="alert"], [data-sonner-toast], .text-destructive, [class*="error" i]',
        ),
      );
      const msg = nodes.map((node) => node.innerText.trim()).find(Boolean);
      return msg ? msg.slice(0, 200) : "";
    })
    .catch(() => "");
  return typeof text === "string" && text.trim() ? truncate(text) : undefined;
}

async function runAuth(
  page: Page,
  watch: PageWatch,
  baseUrl: string,
  plan: VerifyAuthPlan,
  screenshots: boolean,
): Promise<AuthFinding> {
  const finding: AuthFinding = { attempted: true, signedUp: false, signedIn: false };
  const authPaths = [plan.signupPath, plan.loginPath];

  try {
    resetWatch(watch);
    await page.goto(joinUrl(baseUrl, plan.signupPath), {
      waitUntil: "domcontentloaded",
      timeout: NAV_TIMEOUT_MS,
    });
    await page.waitForTimeout(SETTLE_MS);

    // Many apps land on a sign-in tab; nudge over to the create-account side.
    const toSignup = page
      .getByRole("button", { name: /sign ?up|create account|register|get started/i })
      .first();
    // A non-submit "Register" link under a sign-in form is a mode toggle:
    // without clicking it, sign-up is submitted as a sign-in and fails.
    const signupToggle = page
      .locator('button[type="button"], a')
      .filter({ hasText: /^\s*(sign ?up|create (an )?account|register)\s*$/i })
      .first();
    const signupTab = page.getByRole("tab", { name: /sign ?up|register|create/i }).first();
    if ((await signupTab.count().catch(() => 0)) > 0) {
      await signupTab.click({ timeout: STEP_TIMEOUT_MS }).catch(() => {});
      await page.waitForTimeout(400);
    } else if ((await signupToggle.count().catch(() => 0)) > 0) {
      await signupToggle.click({ timeout: STEP_TIMEOUT_MS }).catch(() => {});
      await page.waitForTimeout(600);
    } else if (
      (await toSignup.count().catch(() => 0)) > 0 &&
      (await findField(page, "password")) === null
    ) {
      await toSignup.click({ timeout: STEP_TIMEOUT_MS }).catch(() => {});
      await page.waitForTimeout(600);
    }

    const emailSel = await findField(page, "email");
    const passSel = await findField(page, "password");
    if (!emailSel || !passSel) {
      finding.error = "Could not find an email + password field on the sign-up route.";
      finding.screenshot = await shot(page, screenshots);
      return finding;
    }

    const nameSel = await findField(page, "name");
    if (nameSel && plan.name) await page.fill(nameSel, plan.name, { timeout: STEP_TIMEOUT_MS });
    await page.fill(emailSel, plan.email, { timeout: STEP_TIMEOUT_MS });
    await page.fill(passSel, plan.password, { timeout: STEP_TIMEOUT_MS });

    // Confirm-password twins are common; fill any second password box too.
    const confirm = page
      .locator('input[type="password"][name*="confirm" i], input[type="password"][id*="confirm" i]')
      .first();
    if ((await confirm.count().catch(() => 0)) > 0) {
      await confirm.fill(plan.password, { timeout: STEP_TIMEOUT_MS }).catch(() => {});
    }

    const clicked = await clickSubmit(page, /sign ?up|create account|register|continue|get started/i);
    if (!clicked) {
      finding.error = "Sign-up form has no submit button.";
      finding.screenshot = await shot(page, screenshots);
      return finding;
    }
    await page.waitForTimeout(3_500);
    finding.signedUp = true;
    finding.signedIn = await looksSignedIn(page, authPaths);

    // Email confirmation on: sign-up cannot produce a session. Try signing in
    // instead — if that also fails, the account genuinely was not created.
    if (!finding.signedIn) {
      await page.goto(joinUrl(baseUrl, plan.loginPath), {
        waitUntil: "domcontentloaded",
        timeout: NAV_TIMEOUT_MS,
      });
      await page.waitForTimeout(SETTLE_MS);
      const e2 = await findField(page, "email");
      const p2 = await findField(page, "password");
      if (e2 && p2) {
        await page.fill(e2, plan.email, { timeout: STEP_TIMEOUT_MS });
        await page.fill(p2, plan.password, { timeout: STEP_TIMEOUT_MS });
        await clickSubmit(page, /sign ?in|log ?in|continue/i);
        await page.waitForTimeout(3_500);
        finding.signedIn = await looksSignedIn(page, authPaths);
      }
    }

    if (!finding.signedIn) {
      // Email confirmation is a legitimate product choice, not a defect: the
      // account was created and the app told the user to check their inbox.
      // Treating it as a failure blocked otherwise healthy deploys.
      const body = (await page.textContent("body").catch(() => "")) ?? "";
      if (
        /confirm(ation)?\s+(link|email)|check\s+your\s+(e-?mail|inbox)|verify\s+your\s+e-?mail|we(?:'ve| have)?\s+sent\s+you\s+an?\s+e-?mail/i.test(
          body,
        )
      ) {
        finding.confirmationRequired = true;
      } else {
        finding.error =
          (await readAuthError(page)) ??
          "Submitted the sign-up and sign-in forms but never reached a signed-in state.";
      }
    }
    finding.screenshot = await shot(page, screenshots);
  } catch (err) {
    finding.error = truncate(err instanceof Error ? err.message : String(err));
    finding.screenshot = await shot(page, screenshots);
  }
  return finding;
}

async function runFlow(
  page: Page,
  watch: PageWatch,
  baseUrl: string,
  flow: VerifyFlow,
  screenshots: boolean,
): Promise<FlowFinding> {
  resetWatch(watch);
  const finding: FlowFinding = { name: flow.name, ok: true, consoleErrors: [] };

  for (const step of flow.steps.slice(0, MAX_STEPS_PER_FLOW)) {
    const label = `${step.action}${step.selector ? ` ${step.selector}` : ""}${step.path ? ` ${step.path}` : ""}`;
    try {
      switch (step.action) {
        case "goto":
          await page.goto(joinUrl(baseUrl, step.path ?? "/"), {
            waitUntil: "domcontentloaded",
            timeout: NAV_TIMEOUT_MS,
          });
          await waitForAppSettled(page);
          break;
        case "click":
          if (!step.selector) throw new Error("click step needs a selector");
          await locate(page, step.selector).first().click({ timeout: STEP_TIMEOUT_MS });
          await page.waitForTimeout(900);
          break;
        case "fill":
          if (!step.selector) throw new Error("fill step needs a selector");
          await locate(page, step.selector)
            .first()
            .fill(step.value ?? "", { timeout: STEP_TIMEOUT_MS });
          break;
        case "select":
          if (!step.selector) throw new Error("select step needs a selector");
          await locate(page, step.selector)
            .first()
            .selectOption(step.value ?? "", { timeout: STEP_TIMEOUT_MS });
          break;
        case "expectText": {
          const needle = step.value ?? "";
          await page
            .locator(`text=${needle}`)
            .first()
            .waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
          break;
        }
        case "expectUrl": {
          const needle = step.value ?? "";
          await page.waitForURL((u) => u.toString().includes(needle), {
            timeout: STEP_TIMEOUT_MS,
          });
          break;
        }
        case "wait":
          await page.waitForTimeout(Math.min(step.ms ?? 1000, MAX_WAIT_MS));
          break;
      }
    } catch (err) {
      if (step.optional) continue;
      finding.ok = false;
      finding.failedStep = label;
      finding.error = truncate(err instanceof Error ? err.message : String(err), 200);
      break;
    }
  }

  // A flow that "passed" while the console filled with errors did not pass.
  finding.consoleErrors = [...watch.consoleErrors, ...watch.pageErrors].slice(0, 8);
  if (watch.pageErrors.length > 0) {
    finding.ok = false;
    finding.error = finding.error ?? `Uncaught error during flow: ${watch.pageErrors[0]}`;
  }
  finding.screenshot = await shot(page, screenshots);
  return finding;
}

/** Turn raw findings into the ranked, plain-language list the model repairs from. */
function summarizeDefects(report: VerifyReport): string[] {
  const defects: string[] = [];

  for (const r of report.routes) {
    const where = r.authed ? `${r.path} (signed in)` : r.path;
    if (r.httpStatus !== null && r.httpStatus >= 400) {
      defects.push(`${where} returned HTTP ${r.httpStatus}.`);
    }
    if (r.errorScreen) {
      defects.push(`${where} rendered an error screen instead of the page.`);
    } else if (r.blank) {
      defects.push(`${where} rendered a blank page — nothing visible after hydration.`);
    }
    for (const e of r.pageErrors) defects.push(`${where} threw an uncaught error: ${e}`);
    for (const e of r.consoleErrors.slice(0, 3)) defects.push(`${where} console error: ${e}`);
    for (const l of r.layout) defects.push(`${where}: ${l}`);
    for (const f of r.failedRequests.slice(0, 3)) defects.push(`${where} request failed: ${f}`);
  }

  if (report.auth?.attempted && !report.auth.signedIn && !report.auth.confirmationRequired) {
    defects.push(
      `Sign-up/sign-in did not produce a signed-in session: ${report.auth.error ?? "unknown reason"}`,
    );
  }

  for (const f of report.flows) {
    if (f.ok) continue;
    defects.push(
      `Flow "${f.name}" failed${f.failedStep ? ` at step \`${f.failedStep}\`` : ""}: ${f.error ?? "unknown error"}`,
    );
  }

  if (report.doorRefused) {
    defects.push("signed-in review: the practice sign-in was not accepted, so the app's signed-in screens were not checked.");
  }

  // Same defect on every route is one defect, not twelve.
  return Array.from(new Set(defects)).slice(0, 40);
}

export async function runVerification(
  plan: VerifyPlan,
  heartbeat: Heartbeat = new Heartbeat("checking the app"),
): Promise<VerifyReport> {
  // Verification runs against the freshly built dist served on a loopback
  // port, so http://127.0.0.1:PORT is the NORMAL case. Requiring https here
  // silently skipped every browser check — no routes, no screenshots, no
  // visual QA — on real builds. Only remote URLs must be https.
  const isLoopback = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(plan.baseUrl);
  if (!isLoopback && !/^https:\/\//i.test(plan.baseUrl)) {
    throw new VerifyError("baseUrl must be an https URL (or a loopback address)");
  }

  const started = Date.now();
  const screenshots = Boolean(plan.screenshots);
  const report: VerifyReport = {
    ok: true,
    baseUrl: plan.baseUrl,
    durationMs: 0,
    routes: [],
    flows: [],
    defects: [],
  };

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      // A stable UA keeps bot-detection on third-party embeds from firing.
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 PetalVerifier",
    });
    context.setDefaultTimeout(STEP_TIMEOUT_MS);
    const page = await context.newPage();
    const watch = watchPage(page);

    // Pass 1 — anonymous crawl.
    const routes = plan.routes.length ? plan.routes.slice(0, MAX_ROUTES) : ["/"];
    for (const path of routes) {
      heartbeat.beat(`opening ${path}`);
      report.routes.push(await visitRoute(page, watch, plan.baseUrl, path, { screenshots }));
    }

    heartbeat.beat("checking the first screen on a phone");
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const phonePage = await phone.newPage();
      phonePage.setDefaultTimeout(STEP_TIMEOUT_MS);
      report.routes.push(await visitRoute(phonePage, watchPage(phonePage), plan.baseUrl, "/", { screenshots }));
    } finally { await phone.close(); }

    // Pass 2 — sign up and re-crawl the gated routes as a real user.
    if (plan.auth) {
      heartbeat.beat("checking sign-up and sign-in");
      report.auth = await runAuth(page, watch, plan.baseUrl, plan.auth, screenshots);
      if (report.auth.signedIn) {
        for (const path of plan.auth.protectedRoutes.slice(0, MAX_ROUTES)) {
          heartbeat.beat(`opening ${path} as a signed-in user`);
          report.routes.push(
            await visitRoute(page, watch, plan.baseUrl, path, { screenshots, authed: true }),
          );
        }
      }
    }

    // Pass 2b — a practice sign-in. The app's signed-in screens are opened as a practice customer, on a
    // computer and on a phone, and measured exactly like every other page.
    if (plan.door) {
      const door = plan.door;
      const doorRoutes = door.routes.filter((p) => typeof p === "string" && p.startsWith("/")).slice(0, MAX_DOOR_ROUTES);
      const sizes = [
        { viewport: { width: 1280, height: 900 }, routes: doorRoutes },
        { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, routes: doorRoutes.slice(0, 4) },
      ];
      // One read is tried before and after. A pass the service refuses (it ran out, or the service is not there)
      // shows the signed-out screens and fills them with failed requests that are not the app's fault, so what
      // was seen in between is only kept when the pass was good throughout.
      const seen: RouteFinding[] = [];
      let kept = await doorAccepted(browser, plan.baseUrl, door);
      for (const { routes: list, ...size } of kept ? sizes : []) {
        const ctx = await browser.newContext(size);
        try {
          ctx.setDefaultTimeout(STEP_TIMEOUT_MS);
          await ctx.addInitScript(placeDoorPass, { key: DOOR_KEY, pass: door.pass, seconds: door.seconds });
          const doorPage = await ctx.newPage();
          const doorWatch = watchPage(doorPage);
          for (const path of list) {
            heartbeat.beat(`opening ${path} as a signed-in customer`);
            seen.push(await visitRoute(doorPage, doorWatch, plan.baseUrl, path, { screenshots, authed: true }));
          }
        } finally { await ctx.close().catch(() => {}); }
      }
      if (kept) kept = await doorAccepted(browser, plan.baseUrl, door);
      if (kept) report.routes.push(...seen);
      else report.doorRefused = true;
    }

    // Pass 3 — write flows. Auth-dependent flows are skipped, not failed, when
    // sign-in never happened: the auth defect is already reported and running
    // them would produce a cascade of misleading follow-on errors.
    const signedIn = Boolean(report.auth?.signedIn);
    for (const flow of (plan.flows ?? []).slice(0, MAX_FLOWS)) {
      if (flow.requiresAuth && !signedIn) continue;
      heartbeat.beat(`running "${flow.name}"`);
      report.flows.push(await runFlow(page, watch, plan.baseUrl, flow, screenshots));
    }

    // Pass 4 — visual QA capture (phone, tablet, desktop). When sign-in
    // worked, the session is reused so gated screens are reviewed too.
    // Never fails the build.
    if (plan.visual) {
      try {
        heartbeat.beat("taking screenshots");
        const state = signedIn ? await context.storageState().catch(() => undefined) : undefined;
        // A practice sign-in that was refused is not used for the pictures either.
        const { door: _door, ...signedOut } = plan;
        report.visual = await captureVisual(browser, report.doorRefused ? signedOut : plan, state);
      } catch {
        /* visual QA is advisory */
      }
    }

    await context.close();

  } finally {
    await browser?.close().catch(() => {});
  }

  report.defects = summarizeDefects(report);
  report.ok = report.defects.length === 0;
  report.durationMs = Date.now() - started;
  return report;
}
