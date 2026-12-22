import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, Send } from "lucide-react";
import type { HostedWallet as Wallet } from "@/server/rails/hosted.server";
import { BankPage } from "@/components/embed/BankPage";
import { HostedWallet } from "@/components/embed/HostedWallet";
import { storePictures, type PictureId } from "@/lib/store-pictures";
import { field, hint, primaryBtn, quietBtn } from "./use-console";

/**
 * Store screenshots made from the business's own bank screens.
 *
 * The real bank is drawn, off screen, at a large iPhone's size with an example customer, photographed on this
 * device, and set in a phone on the business's colour with one line of writing. Nothing leaves this device unless the owner sends the pictures to their own store page, no customer's
 * details are used, and nothing here can reach the bank: the example customer has no session.
 */
export type ShotBrand = { name: string; color: string | null; onColor: string | null; logo: string | null; parts: { cards: boolean; crypto: boolean; dollars: boolean } };

/** A large iPhone's screen in points: 430 × 932, of which the top 54 is the phone's own status bar. */
const SCREEN_W = 430, STATUS_H = 54, VIEW_H = 878, SCALE = 3;
const FONT = "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..900&display=swap";
const SIZES = {
  ios: { w: 1290, h: 2796, note: "1290 × 2796, the large iPhone size Apple asks for." },
  android: { w: 1080, h: 1920, note: "1080 × 1920, the phone size Google Play asks for." },
} as const;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** A screen of the bank that is photographed; several pictures can be cut from one. */
type View = "home" | "activity" | "cards" | "crypto" | "dollars" | "security" | "welcome";
const PICTURES: Record<PictureId, { view: View; crop: "top" | "bottom"; title: string; line: (name: string) => string }> = {
  balance: { view: "home", crop: "top", title: "Your balance", line: () => "Your money, clear at a glance" },
  payments: { view: "home", crop: "bottom", title: "Everyday payments", line: () => "Pay people and bills in seconds" },
  cards: { view: "cards", crop: "top", title: "Cards", line: () => "A card that is ready in seconds" },
  crypto: { view: "crypto", crop: "top", title: "Crypto", line: () => "Buy, hold and swap crypto" },
  dollars: { view: "dollars", crop: "top", title: "Dollars", line: () => "Get paid in dollars" },
  welcome: { view: "welcome", crop: "top", title: "Signing in", line: (name) => `${name}, in your pocket` },
  activity: { view: "activity", crop: "bottom", title: "Recent payments", line: () => "Every payment, easy to find" },
  security: { view: "security", crop: "top", title: "Security", line: () => "Your PIN approves every payment" },
};

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
/** An example customer, so no real person's name, number or balance is ever in a store picture. */
function example(b: ShotBrand): Wallet {
  return {
    partner: { id: "store-pictures", live: true, name: b.name, color: b.color, on_color: b.onColor, logo: b.logo },
    first_name: "Ada", username: "ada", customer_id: "store-pictures", return_url: null,
    level: null, upgrade: { state: "top", verify_url: null },
    account: { account_number: "8021004417", account_name: "Ada Okafor", bank: "Safe Haven MFB", balance: "248500.00", currency: "ngn" },
    has_bank: true,
    activity: [
      { direction: "credit", amount: "85000.00", narration: "From Chidi Eze", at: ago(2) },
      { direction: "debit", amount: "2000.00", narration: "Airtime", at: ago(7) },
      { direction: "debit", amount: "15500.00", narration: "To Bisi Adeyemi", at: ago(27) },
      { direction: "debit", amount: "8700.00", narration: "Electricity", at: ago(52) },
      { direction: "credit", amount: "120000.00", narration: "Salary", at: ago(98) },
    ],
    ...(b.parts.cards ? { cards: [] } : {}),
    support: null, payments: { has_pin: true, locked_minutes: 0, email_hint: null, first_pin: false },
    insights: [], assistant: false, sections: { crypto: b.parts.crypto, dollars: b.parts.dollars }, signed_in: true,
  };
}

/** What the cards, crypto and dollar screens show for the example customer. No prices, bank names or card brands are made up. */
function sample(view: View): Record<string, unknown> {
  if (view === "cards") return {
    "cards.home": { cards: [{ id: "store-pictures", currency: "ngn", brand: null, last4: "4417", name: "Ada Okafor", expiry: "09/29", status: "active", empty: false, balance: "248500.00", linked: true }], naira_card_fee: null, needs_profile: false, has_bank: true, can_pay: false },
    "cards.activity": { items: [
      { what: "Supermarket", direction: "debit", amount: "18400.00", currency: "ngn", at: ago(5) },
      { what: "Fuel station", direction: "debit", amount: "25000.00", currency: "ngn", at: ago(30) },
      { what: "Online shopping", direction: "debit", amount: "12750.00", currency: "ngn", at: ago(54) },
      { what: "Restaurant", direction: "debit", amount: "9200.00", currency: "ngn", at: ago(80) },
    ] },
  };
  if (view === "crypto") return { "crypto.home": { open: true, wallets: [{ coin: "usdt", balance: "420.50" }, { coin: "btc", balance: "0.0125" }, { coin: "eth", balance: "0.35" }], prices: [], orders: [], networks: {}, exchange_fee_pct: 0, can_pay: true, can_buy: true } };
  if (view === "dollars") return { "dollars.home": { state: "active", can_pay: true, balance: "1250.00", details: { name: "Ada Okafor", number: "9800014417", bank: null, consent_url: null, routes: [{ type: null, routing: null, swift: null, number: "9800014417", bank: null, address: null }] } } };
  return {};
}
const TAB: Partial<Record<View, string>> = { cards: "cards", crypto: "crypto", dollars: "dollars", security: "me" };
const noTab = () => undefined;

const SAFARI = () => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

/** A page of its own, phone sized and off screen, so the bank lays itself out exactly as it does on a phone. */
function PhonePage({ children, onMount }: { children: ReactNode; onMount: (el: HTMLElement | null) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    doc.open(); doc.write('<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;overflow:hidden"></body></html>'); doc.close();
    for (const n of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) doc.head.appendChild(doc.importNode(n, true));
    const font = doc.createElement("link");
    font.rel = "stylesheet"; font.href = FONT;
    doc.head.appendChild(font);
    // A still picture: nothing fades in, and the opening brand screen is not in the way.
    const still = doc.createElement("style");
    // The see-through bar is made solid: a picture cannot blur what is behind it. Safari draws soft shadows as hard bars in a picture, so they are left out there.
    still.textContent = "*,*::before,*::after{animation:none!important;transition:none!important}.qb-launch{display:none!important}.qb .qb-glass{background:var(--card)!important;backdrop-filter:none!important}" + (SAFARI() ? ".qb{--qb-shadow:none!important}.qb-dock{box-shadow:inset 0 1px 0 var(--border)!important}.qb-stage-card{box-shadow:0 1px 0 rgba(255,255,255,.28) inset,0 -1px 0 rgba(0,0,0,.22) inset!important}" : "");
    doc.head.appendChild(still);
    const el = doc.createElement("div");
    // The transform keeps the bank's fixed bar inside the picture.
    el.style.cssText = `width:${SCREEN_W}px;height:${VIEW_H}px;overflow:hidden;position:relative;transform:translateZ(0)`;
    doc.body.appendChild(el);
    setRoot(el); onMount(el);
    return () => { onMount(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <>
    <iframe ref={frame} title="Store picture" aria-hidden="true" tabIndex={-1} {...{ inert: true }} style={{ position: "fixed", left: -10000, top: 0, width: SCREEN_W, height: VIEW_H, border: 0, pointerEvents: "none" }} />
    {root ? createPortal(children, root) : null}
  </>;
}

const wait = (ms: number) => new Promise<void>((done) => { window.setTimeout(done, ms); });

/** Photographs one drawn screen once its styles, pictures and fonts are in. */
async function photograph(el: HTMLElement): Promise<HTMLCanvasElement> {
  const doc = el.ownerDocument;
  const sheets = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  await Promise.race([wait(8000), Promise.all(sheets.map((l) => (l.sheet ? Promise.resolve() : new Promise<void>((done) => { l.addEventListener("load", () => done()); l.addEventListener("error", () => done()); }))))]);
  await wait(60);
  await Promise.race([wait(6000), doc.fonts.ready.then(() => undefined)]);
  await Promise.race([wait(4000), Promise.all(Array.from(doc.images).map((i) => (i.complete ? Promise.resolve() : new Promise<void>((done) => { i.addEventListener("load", () => done()); i.addEventListener("error", () => done()); }))))]);
  // The balance counts up when it first appears.
  await wait(1500);
  const { toCanvas } = await import("html-to-image");
  const opts = { width: SCREEN_W, height: VIEW_H, pixelRatio: SCALE, cacheBust: false };
  // Safari draws an empty picture the first time it is asked.
  if (SAFARI()) await toCanvas(el, opts).catch(() => undefined);
  return toCanvas(el, opts);
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
const light = (r: number, g: number, b: number) => (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;

/** The phone's own status bar: the time, signal, wifi and battery, in the ink that reads on the screen behind. */
function statusBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: string) {
  const u = w / SCREEN_W, mid = y + h * 0.61;
  ctx.fillStyle = ink; ctx.strokeStyle = ink;
  ctx.font = `600 ${17 * u}px -apple-system, "SF Pro Text", "Schibsted Grotesk", system-ui, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("9:41", x + 62 * u, mid);
  // Signal
  const sx = x + w - 108 * u;
  for (let i = 0; i < 4; i++) { const bh = (4 + i * 2.6) * u; round(ctx, sx + i * 5.2 * u, mid + 6 * u - bh, 3.2 * u, bh, 1 * u); ctx.fill(); }
  // Wifi
  const wx = x + w - 74 * u, wy = mid + 5.5 * u;
  ctx.lineWidth = 2.1 * u; ctx.lineCap = "round";
  for (const r of [10.5, 6.6]) { ctx.beginPath(); ctx.arc(wx, wy, r * u, -Math.PI * 0.75, -Math.PI * 0.25); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(wx, wy - 1.2 * u, 1.9 * u, 0, Math.PI * 2); ctx.fill();
  // Battery
  const bx = x + w - 56 * u, by = mid - 6 * u;
  ctx.globalAlpha = 0.4; ctx.lineWidth = 1.1 * u; round(ctx, bx, by, 25 * u, 12 * u, 3.6 * u); ctx.stroke();
  round(ctx, bx + 26.4 * u, mid - 2 * u, 1.6 * u, 4 * u, 0.8 * u); ctx.fill();
  ctx.globalAlpha = 1; round(ctx, bx + 2 * u, by + 2 * u, 21 * u, 8 * u, 2 * u); ctx.fill();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/** One finished store picture: the photographed screen in a phone, on the brand's colour, with one line of writing. */
function compose(out: HTMLCanvasElement, screen: HTMLCanvasElement, o: { line: string; bg: string; ink: string; crop: "top" | "bottom" }) {
  const ctx = out.getContext("2d");
  if (!ctx) return;
  const W = out.width, H = out.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.shadowColor = "transparent";
  ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, H);
  // A little depth, so the colour is not a flat poster.
  const depth = ctx.createLinearGradient(0, 0, 0, H);
  depth.addColorStop(0, "rgba(255,255,255,0.10)"); depth.addColorStop(0.45, "rgba(255,255,255,0)"); depth.addColorStop(1, "rgba(0,0,0,0.16)");
  ctx.fillStyle = depth; ctx.fillRect(0, 0, W, H);

  const pw = W * 0.8, edge = pw * 0.027, sw = pw - edge * 2, u = sw / SCREEN_W, sh = (STATUS_H + VIEW_H) * u, ph = sh + edge * 2;
  const px = (W - pw) / 2, py = o.crop === "top" ? H * 0.285 : H * 0.69 - ph;

  // The line of writing sits in the space the phone leaves.
  let size = W * 0.092;
  const face = (px2: number) => `800 ${px2}px "Schibsted Grotesk", -apple-system, "SF Pro Display", system-ui, sans-serif`;
  ctx.font = face(size);
  let lines = wrap(ctx, o.line, W * 0.84);
  const room = (o.crop === "top" ? py : H - (py + ph)) - H * 0.05;
  while (lines.length * size * 1.06 > room && size > W * 0.05) { size -= W * 0.004; ctx.font = face(size); lines = wrap(ctx, o.line, W * 0.84); }
  ctx.fillStyle = o.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${-size * 0.035}px`;
  const block = lines.length * size * 1.06;
  const top = o.crop === "top" ? (py - block) / 2 + H * 0.012 : py + ph + (H - (py + ph) - block) / 2;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, top + size * 1.06 * (i + 0.5)));
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px";

  // The phone: a dark body with a thin bright edge, then the screen.
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.38)"; ctx.shadowBlur = W * 0.07; ctx.shadowOffsetY = W * 0.03;
  ctx.fillStyle = "#0b0b0d"; round(ctx, px, py, pw, ph, pw * 0.155); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = Math.max(2, pw * 0.004); round(ctx, px + ctx.lineWidth / 2, py + ctx.lineWidth / 2, pw - ctx.lineWidth, ph - ctx.lineWidth, pw * 0.153); ctx.stroke();

  const sx = px + edge, sy = py + edge;
  ctx.save();
  round(ctx, sx, sy, sw, sh, pw * 0.155 - edge); ctx.clip();
  // The status bar takes the colour at the very top of the screen behind it.
  const dot = screen.getContext("2d")?.getImageData(6, 6, 1, 1).data;
  const [r, g, b] = dot ? [dot[0] ?? 255, dot[1] ?? 255, dot[2] ?? 255] : [255, 255, 255];
  ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(sx, sy, sw, sh);
  ctx.drawImage(screen, sx, sy + STATUS_H * u, sw, VIEW_H * u);
  statusBar(ctx, sx, sy, sw, STATUS_H * u, light(r, g, b) ? "#0b0b0d" : "#ffffff");
  ctx.fillStyle = "#000000"; round(ctx, sx + (sw - 124 * u) / 2, sy + 11 * u, 124 * u, 36 * u, 18 * u); ctx.fill();
  ctx.restore();
}

export default function StoreShots({ brand, platform, send }: { brand: ShotBrand; platform: "ios" | "android"; send?: (pictures: string[]) => Promise<string> }) {
  const wallet = useMemo(() => example(brand), [brand.name, brand.color, brand.onColor, brand.logo, brand.parts.cards, brand.parts.crypto, brand.parts.dollars]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Recent payments on their own, as a customer sees them where the balance is not shown. */
  const listed = useMemo(() => { const { account: _balance, ...rest } = wallet; return rest; }, [wallet]);
  const ids = useMemo(() => storePictures(brand.parts), [brand.parts.cards, brand.parts.crypto, brand.parts.dollars]); // eslint-disable-line react-hooks/exhaustive-deps
  const views = useMemo(() => Array.from(new Set(ids.map((id) => PICTURES[id].view))), [ids]);
  const samples = useMemo(() => Object.fromEntries(views.map((v) => [v, sample(v)])) as Record<View, Record<string, unknown>>, [views]);
  const pages = useRef<Partial<Record<View, HTMLElement | null>>>({});
  const outs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const [shots, setShots] = useState<Partial<Record<View, HTMLCanvasElement>> | null>(null);
  const [state, setState] = useState<"drawing" | "ready" | "failed">("drawing");
  const [taken, setTaken] = useState(0);
  const [lines, setLines] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(PICTURES).map(([id, p]) => [id, p.line(brand.name)])));
  const [note, setNote] = useState("");
  const size = SIZES[platform];
  const bg = brand.color && HEX.test(brand.color) ? brand.color : "#0b0b0d";
  const n = Number.parseInt(bg.slice(1), 16);
  const ink = brand.color && brand.onColor ? brand.onColor : light((n >> 16) & 255, (n >> 8) & 255, n & 255) ? "#111111" : "#ffffff";

  // Photograph each screen once, and again only when the brand itself changes.
  const key = `${brand.name}|${brand.color}|${brand.logo}|${brand.parts.cards}|${brand.parts.crypto}|${brand.parts.dollars}`;
  useEffect(() => {
    let live = true;
    setState("drawing"); setShots(null); setTaken(0);
    void (async () => {
      try {
        // The writing uses the bank's own typeface.
        if (!document.querySelector(`link[href="${FONT}"]`)) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = FONT; document.head.appendChild(l); }
        await wait(50);
        const got: Partial<Record<View, HTMLCanvasElement>> = {};
        for (const v of views) {
          const el = pages.current[v];
          if (!el) throw new Error("not drawn");
          got[v] = await photograph(el);
          if (!live) return;
          setTaken((t) => t + 1);
        }
        await Promise.race([wait(4000), document.fonts.load('800 80px "Schibsted Grotesk"')]).catch(() => undefined);
        if (live) { setShots(got); setState("ready"); }
      } catch { if (live) setState("failed"); }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!shots) return;
    for (const id of ids) { const p = PICTURES[id], c = outs.current[id], screen = shots[p.view]; if (c && screen) compose(c, screen, { line: lines[id] || p.line(brand.name), bg, ink, crop: p.crop }); }
  }, [shots, ids, lines, bg, ink, size.w, size.h, brand.name]);

  const save = useCallback((id: string, at: number) => {
    const c = outs.current[id];
    if (!c) return;
    try {
      // A picture with no see-through layer, which both stores require.
      c.toBlob((blob) => {
        if (!blob) { setNote("That picture could not be saved. Try again."); return; }
        const url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url;
        a.download = `${brand.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app"}-${platform === "ios" ? "iphone" : "play"}-screenshot-${at}.jpg`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
        setNote("Saved to this device.");
      }, "image/jpeg", 0.95);
    } catch { setNote("That picture could not be saved from this browser. Try another browser."); }
  }, [brand.name, platform]);

  const [sending, setSending] = useState(false);
  /** Hands every picture, in order, to the store connection. Nothing leaves this device unless this is pressed. */
  const sendAll = useCallback(async () => {
    if (!send) return;
    try {
      const list = ids.map((id) => outs.current[id]?.toDataURL("image/jpeg", 0.9) ?? "");
      if (list.some((p) => !p.startsWith("data:image/jpeg"))) { setNote("Those pictures could not be read from this browser. Try another browser."); return; }
      setSending(true); setNote("");
      setNote(await send(list.slice(0, 8)));
    } catch { setNote("Those pictures could not be read from this browser. Try another browser."); }
    finally { setSending(false); }
  }, [send, ids]);

  return <div className="space-y-4" data-testid="store-shots" data-state={state}>
    <div>
      <p className="text-sm font-semibold">Screenshots</p>
      <p className={hint}>{ids.length} pictures of your app’s own screens, chosen from what your app offers, with an example customer so nobody’s details are shown. {size.note} Change the line on any of them, and upload them in this order.</p>
    </div>
    {state === "drawing" ? <p role="status" className={hint}>Taking pictures of your screens… {Math.min(taken + 1, views.length)} of {views.length}</p> : null}
    {state === "failed" ? <p role="alert" className={hint}>These could not be made in this browser. Open this page in Chrome or Safari on a computer and they will be drawn there.</p> : null}
    <ul className={state === "ready" ? "space-y-4" : "hidden"}>
      {ids.map((id, i) => <li key={id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 rounded-lg border border-border p-4">
        <canvas ref={(el) => { outs.current[id] = el; }} width={size.w} height={size.h} className="rounded-lg" style={{ width: "6.5rem", height: "auto" }} role="img" aria-label={`Store screenshot ${i + 1}: ${PICTURES[id].title}`} />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{i + 1}. {PICTURES[id].title}</p>
          <label className="mt-2 block text-sm font-medium text-foreground">Line on the picture
            <input className={`${field} mt-1`} maxLength={44} value={lines[id] ?? ""} onChange={(e) => setLines((now) => ({ ...now, [id]: e.target.value }))} />
          </label>
          <button type="button" className={`${quietBtn} mt-3 h-9 gap-2 px-3`} onClick={() => save(id, i + 1)}><Download size={14} aria-hidden="true" />Save picture</button>
        </div>
      </li>)}
    </ul>
    {send && state === "ready" ? <div>
      <button type="button" className={`${primaryBtn} gap-2`} disabled={sending} onClick={() => { void sendAll(); }}><Send size={14} aria-hidden="true" />{sending ? "Sending to Google…" : "Send all to Google Play"}</button>
      <p className={hint}>This replaces the phone screenshots on your Play store page with these, in this order.</p>
    </div> : null}
    {note ? <p role="status" className={hint}>{note}</p> : null}
    {views.map((v) => <PhonePage key={v} onMount={(el) => { pages.current[v] = el; }}>
      {v === "welcome" ? <BankPage data={{ site: { id: "store-pictures", live: true, name: brand.name, color: brand.color, on_color: brand.onColor, logo: brand.logo, signup: false, agent: null }, wallet: null }} returned={false} />
        : <HostedWallet token={null} wallet={v === "activity" ? listed : wallet} returned={false} sample={samples[v]} {...(TAB[v] ? { tab: TAB[v], onTab: noTab } : {})} />}
    </PhonePage>)}
  </div>;
}
