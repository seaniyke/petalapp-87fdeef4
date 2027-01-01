import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Drawer } from "vaul";
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, Mic, X } from "lucide-react";
import { bankAct } from "@/lib/bank.functions";
import type { Explained } from "@/server/rails/insights";
import type { Tell } from "@/lib/guide-bridge";
import { designAttrs, type AppDesign } from "@/lib/quarter-app-design";

/** Which customer the page acts for: the link's secret on a hosted page, or nothing when they signed in themselves. */
export type Scope = { token?: string; slug?: string };
/**
 * `canPay`: this page may move money at all. `hasPin`: the customer has chosen the PIN that approves it. `refresh` re-reads the account.
 * `report` tells the assistant that asked for a form how far the customer got with it; it does nothing when no assistant asked.
 * `ask` is a form the assistant asked for on one of the tabs (cards, crypto); the tab opens it and says when it has closed.
 */
export type { Tell };
export const quiet: Tell = () => undefined;
export type TabAsk = { seq: number; form: string; fill: Record<string, string> };
type Brand = { style: CSSProperties; scope: Scope; canPay: boolean; hasPin: boolean; onUpgrade: () => void; onPin: () => void; refresh: () => Promise<void>; report: Tell; ask: TabAsk | null; askClosed: (seq: number) => void;
  /** Example answers for a still picture of the bank (store screenshots): when given, a screen shows these and never asks the server. */
  sample?: Record<string, unknown>;
  /** Practice mode for a business that is still testing: every request is answered in this browser and never reaches the server. */
  practice?: Practice;
  /** How this business's app looks and moves; none keeps the standard look. */
  design?: AppDesign | null };
export type Practice = { call: (fn: string, input: Record<string, unknown>) => Promise<any> };
const Ctx = createContext<Brand>({ style: {}, scope: {}, canPay: false, hasPin: false, onUpgrade: () => undefined, onPin: () => undefined, refresh: async () => undefined, report: quiet, ask: null, askClosed: () => undefined });
export const BankProvider = Ctx.Provider;
export const useBank = () => useContext(Ctx);

/** The font the bank is set in; each bank page lists it in its head. */
export const BANK_LINKS = [
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..900&family=Sora:wght@400..800&family=Manrope:wght@400..800&family=Fraunces:opsz,wght@9..144,400..800&display=swap" },
];

export function brandStyle(color: string | null, on: string | null): CSSProperties {
  return color ? ({ "--qb-brand": color, "--qb-on-brand": on ?? "#ffffff" } as CSSProperties) : {};
}
/** What a screen's outer element carries so the stylesheet can dress it in the business's own design. */
export const look = designAttrs;

export const naira = (v: string | number | null | undefined, dp = 2) => `₦${Number(v ?? 0).toLocaleString("en-NG", { minimumFractionDigits: dp, maximumFractionDigits: 2 })}`;
export const dollars = (v: string | number | null | undefined) => `$${Number(v ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const coinAmount = (v: string | number | null | undefined, coin: string) => (coin === "ngn" ? naira(v) : `${Number(v ?? 0).toLocaleString("en-US", { maximumFractionDigits: coin === "usdt" ? 2 : 8 })} ${coin.toUpperCase()}`);
export const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);
export const money = (v: string, max = 12) => { const [a = "", ...b] = v.replace(/[^\d.]/g, "").split("."); return (b.length ? `${a}.${b.join("").slice(0, 2)}` : a).slice(0, max); };
export const newKey = () => crypto.randomUUID().replace(/-/g, "");
/** Lagos time on the server and in the browser alike, so the page renders the same in both. */
export const day = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }) : "";
};

/** One call to the bank's actions for this page's customer. */
export function useAct() {
  const { scope, practice } = useBank();
  const act = useServerFn(bankAct);
  const token = scope.token, slug = scope.slug;
  return useCallback((action: string, input: Record<string, unknown> = {}): Promise<any> => (practice ? practice.call(action, input) : act({ data: { ...(token ? { token } : {}), ...(slug ? { slug } : {}), action, input } })), [act, token, slug, practice]);
}
/** A server call that practice mode answers itself, under `name`, with the same input. */
export function useFn<F extends (a: any) => Promise<any>>(name: string, fn: F): F {
  const { practice } = useBank();
  return useCallback((a: any) => (practice ? practice.call(name, (a?.data ?? {}) as Record<string, unknown>) : fn(a)), [practice, name, fn]) as F;
}
/** Loads one action's answer when a screen opens; `reload` reads it again. `null` while loading, `false` when it could not be read. */
export function useLoad<T>(action: string, input?: Record<string, unknown>) {
  const act = useAct(), { sample } = useBank();
  const [data, setData] = useState<T | null | false>(() => (sample ? ((sample[action] as T | undefined) ?? false) : null));
  const [n, setN] = useState(0);
  const body = JSON.stringify(input ?? {});
  useEffect(() => {
    if (sample) return;
    let live = true;
    act(action, JSON.parse(body) as Record<string, unknown>).then((d) => { if (live) setData(d && d.expired ? false : (d as T)); }, () => { if (live) setData(false); });
    return () => { live = false; };
  }, [act, action, body, n, sample]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Btn({ children, tone = "brand", busy, className, ...rest }: { children: ReactNode; tone?: "brand" | "soft" | "plain" | "danger"; busy?: boolean; className?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className">) {
  const tones = { brand: "qb-btn-brand bg-primary text-primary-foreground", soft: "bg-muted text-foreground", plain: "text-foreground", danger: "bg-destructive/10 text-destructive" } as const;
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} data-busy={busy ? "true" : undefined} className={cx("qb-press inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-5 text-[16px] font-bold disabled:opacity-40", tones[tone], className)}>
      {busy ? <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}

/**
 * Slide to send: the last gesture before a payment, in apps designed with it. Dragging the thumb to the end
 * does what the button would; so does Enter or Space, for a keyboard or a screen reader. A tap alone does
 * nothing, which is the point: a payment cannot be sent by brushing the screen.
 */
export function Slide({ children, disabled, busy, onDone }: { children: ReactNode; disabled?: boolean; busy?: boolean; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; max: number } | null>(null);
  const [x, setX] = useState(0);
  const [rest, setRest] = useState(true);
  const off = Boolean(disabled || busy);
  useEffect(() => { if (!busy) { setRest(true); setX(0); } }, [busy]);
  const max = () => Math.max(0, (ref.current?.clientWidth ?? 0) - 60);
  const p = (() => { const m = ref.current ? max() : 0; return m > 0 ? Math.min(1, x / m) : 0; })();
  return (
    <div ref={ref} role="button" tabIndex={off ? -1 : 0} aria-disabled={off} data-rest={rest ? "true" : undefined} className="qb-slide" style={{ "--x": `${x}px`, "--p": p } as CSSProperties}
      onKeyDown={(e) => { if (!off && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onDone(); } }}
      onPointerDown={(e) => { if (off) return; drag.current = { from: e.clientX - x, max: max() }; setRest(false); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const d = drag.current; if (d) setX(Math.min(d.max, Math.max(0, e.clientX - d.from))); }}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (!d) return; setRest(true); if (d.max > 0 && x >= d.max * 0.9) { setX(d.max); onDone(); } else setX(0); }}
      onPointerCancel={() => { drag.current = null; setRest(true); setX(0); }}>
      <span aria-hidden="true" className="qb-slide-fill" />
      <span className="qb-slide-word">{children}</span>
      <span aria-hidden="true" className="qb-slide-thumb">{busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <ArrowRight className="h-5 w-5" strokeWidth={2.6} />}</span>
    </div>
  );
}

/** The one way to reach help, the same on every screen: a microphone and the word Support. */
export function SupportButton({ onClick, fresh }: { onClick: () => void; /** A reply is waiting to be read. */ fresh?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="qb-press relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-foreground px-3 text-[13px] font-semibold text-background">
      <Mic className="h-[15px] w-[15px]" strokeWidth={2.2} />Support
      {fresh ? <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-destructive ring-2 ring-background"><span className="sr-only">New reply</span></span> : null}
    </button>
  );
}

/** One box holding its own small label above the typed text, the way a native form does. */
const fieldBox = "block rounded-2xl border border-border bg-card px-4 pb-2 pt-2 transition-[border-color,box-shadow] duration-200 focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_13%,transparent)]";
const fieldLabel = "block text-[12px] font-semibold text-muted-foreground";
const fieldInput = "block h-7 w-full min-w-0 bg-transparent p-0 text-[17px] font-medium text-foreground outline-hidden placeholder:font-normal placeholder:text-muted-foreground/55";
export function Field({ label, hint, className, lead, ...rest }: { label: string; hint?: string | undefined; className?: string; lead?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "className">) {
  const id = useId();
  // With nothing else to show in the box, the label rests in the middle and lifts as soon as it is tapped or filled.
  const float = !rest.placeholder && !lead;
  return (
    <div>
      <label htmlFor={id} className={fieldBox}>
        <span className={cx(fieldLabel, float && "qb-float")}>{label}</span>
        <span className="flex items-center">
          {lead ? <span aria-hidden="true" className="pr-0.5 text-[17px] font-medium text-muted-foreground">{lead}</span> : null}
          <input id={id} {...rest} {...(float ? { placeholder: " " } : {})} className={cx(fieldInput, className)} />
        </span>
      </label>
      {hint ? <p className="mt-1.5 px-1 text-[13px] leading-snug text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
export function Pick({ label, children, ...rest }: { label: string; children: ReactNode } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "className">) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx(fieldBox, "relative")}>
      <span className={fieldLabel}>{label}</span>
      <select id={id} {...rest} className={cx(fieldInput, "appearance-none pr-8")}>{children}</select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute bottom-3 right-4 h-4 w-4 text-muted-foreground" />
    </label>
  );
}

/** A one-time code as separate boxes: one real input underneath, so paste, the keyboard's code suggestion and screen readers all work. */
export function CodeCells({ value, onChange, label, length = 6, wrong, autoFocus }: { value: string; onChange: (v: string) => void; label: string; length?: number; wrong?: boolean; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div className={wrong ? "qb-shake" : undefined}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="group relative grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
        {Array.from({ length }, (_, i) => (
          <span key={i} aria-hidden="true" className={cx("flex h-[60px] items-center justify-center rounded-2xl border bg-card text-[26px] font-bold text-foreground transition-[border-color,box-shadow] duration-200", wrong ? "border-destructive/50" : "border-border", !wrong && Math.min(value.length, length - 1) === i && "group-focus-within:border-primary group-focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_13%,transparent)]")}>
            {value[i] ?? ""}
          </span>
        ))}
        <input id={id} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={length} value={value} autoFocus={autoFocus} onChange={(e) => onChange(digits(e.target.value, length))} className="absolute inset-0 h-full w-full cursor-text text-[16px] opacity-0" />
      </div>
    </div>
  );
}

/** Google's own mark, in its own colours. */
export function GoogleLogo({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}

/** iOS-style two or three way switch. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div role="radiogroup" aria-label={label} className="relative grid rounded-2xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span aria-hidden="true" className="absolute inset-y-1 left-1 rounded-xl bg-card shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]" style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${i * 100}%)` }} />
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)} className={cx("relative z-10 h-10 rounded-xl text-[14px] font-semibold transition-colors", o.value === value ? "text-foreground" : "text-muted-foreground")}>{o.label}</button>
      ))}
    </div>
  );
}

/** The four-dot PIN box: one real input underneath, so keyboards, paste and screen readers all work. */
export function PinDots({ value, onChange, label = "Your PIN", wrong, autoFocus }: { value: string; onChange: (v: string) => void; label?: string; wrong?: boolean; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div className={wrong ? "qb-shake" : undefined}>
      <label htmlFor={id} className="mb-2 block text-center text-[13px] font-medium text-muted-foreground">{label}</label>
      <div className="relative mx-auto flex w-fit gap-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} aria-hidden="true" className={cx("flex h-14 w-12 items-center justify-center rounded-2xl bg-muted transition-all duration-200", value.length === i && "ring-2 ring-primary/50", wrong && "bg-destructive/10")}>
            <span className={cx("h-3 w-3 rounded-full bg-foreground transition-transform duration-200", value.length > i ? "scale-100" : "scale-0")} />
          </span>
        ))}
        <input id={id} type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={value} autoFocus={autoFocus} onChange={(e) => onChange(digits(e.target.value, 4))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
    </div>
  );
}

/** A bottom sheet that slides up, drags down and keeps the business's colours. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { style, design } = useBank();
  return (
    <Drawer.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }} shouldScaleBackground={false}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-[oklch(0.12_0.02_262/0.5)] backdrop-blur-[6px]" />
        <Drawer.Content style={style} {...look(design)} aria-describedby={undefined} className="qb qb-action-sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[94dvh] w-full max-w-md flex-col rounded-t-[28px] bg-background outline-hidden">
          <div aria-hidden="true" className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-foreground/15" />
          <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 pb-2 pt-3">
            <Drawer.Title className="truncate font-display text-[24px] font-extrabold tracking-[-0.04em] text-foreground">{title}</Drawer.Title>
            <button type="button" aria-label="Close" onClick={onClose} className="qb-press flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><X className="h-4 w-4" strokeWidth={2.5} /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">{children}</div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** A refusal in plain words, with the next step as a button. */
export function Notice({ e, onAmount }: { e: Explained; onAmount?: (amount: string) => void }) {
  const { onUpgrade, onPin } = useBank();
  return (
    <div role="alert" className="qb-rise mt-4 rounded-2xl bg-destructive/8 p-4">
      <p className="text-[15px] font-semibold text-foreground">{e.title}</p>
      <p className="mt-1 text-[14px] leading-snug text-muted-foreground">{e.body}</p>
      {e.actions.length ? (
        <div className="mt-3 flex flex-col gap-2">
          {e.actions.map((a, i) => (
            <Btn key={i} tone="soft" className="h-11 bg-card" onClick={() => { if (a.kind === "send") onAmount?.(a.amount); else if (a.kind === "upgrade") onUpgrade(); else onPin(); }}>{a.label}</Btn>
          ))}
        </div>
      ) : null}
    </div>
  );
}
export const lost: Explained = { title: "We couldn't confirm this", body: "Check your recent activity before trying again, so it isn't done twice.", nothingMoved: false, actions: [] };

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  return (
    <button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); timer.current = window.setTimeout(() => setDone(false), 1800); }, () => undefined); }} className="qb-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-muted px-3.5 text-[13px] font-bold text-foreground">
      {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <Copy className="h-3.5 w-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

/** The moment after something worked: a drawn tick, what happened, and anything to keep (such as a meter token). */
export function Success({ title, body, keep, onDone }: { title: string; body?: string | undefined; keep?: { label: string; value: string } | undefined; onDone: () => void }) {
  return (
    <div role="status" className="flex flex-col items-center pb-2 pt-6 text-center">
      <span className="qb-pop flex h-20 w-20 items-center justify-center rounded-full bg-[var(--qb-good)]/15">
        <svg viewBox="0 0 36 36" className="h-10 w-10" fill="none" stroke="var(--qb-good)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path className="qb-draw" d="M9 18.5l6 6 12-13" /></svg>
      </span>
      <h3 className="qb-rise mt-5 text-[22px] font-bold text-foreground" style={{ animationDelay: "120ms" }}>{title}</h3>
      {body ? <p className="qb-rise mt-1.5 max-w-xs text-[15px] text-muted-foreground" style={{ animationDelay: "180ms" }}>{body}</p> : null}
      {keep ? (
        <div className="qb-rise mt-5 w-full rounded-2xl bg-muted p-4 text-left" style={{ animationDelay: "240ms" }}>
          <p className="text-[13px] font-medium text-muted-foreground">{keep.label}</p>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <p className="min-w-0 break-all font-mono text-[17px] font-semibold tracking-wide text-foreground">{keep.value}</p>
            <CopyButton text={keep.value} />
          </div>
        </div>
      ) : null}
      <Btn className="mt-7" onClick={onDone}>Done</Btn>
    </div>
  );
}

/** A grouped iOS list: rounded card, hairlines between rows. */
export function Group({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section>
      {title || action ? <div className="mb-2 flex items-center justify-between px-1"><h2 className="text-[19px] font-extrabold tracking-[-0.03em] text-foreground">{title}</h2>{action}</div> : null}
      <div className="overflow-hidden rounded-[22px] bg-card shadow-(--qb-shadow) [&>*+*]:border-t [&>*+*]:border-border/70">{children}</div>
    </section>
  );
}
export function Row({ icon, title, sub, right, onClick, chevron, tone = "plain" }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: (() => void) | undefined; chevron?: boolean; /** The colour of the icon's tile: quiet, the business's own, or money coming in. */ tone?: "plain" | "brand" | "good" }) {
  const inner = (
    <>
      {icon ? <span className="qb-ico" {...(tone === "brand" ? {} : { "data-tone": tone })}>{icon}</span> : null}
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px] font-semibold text-foreground">{title}</span>
        {sub ? <span className="block truncate text-[13px] text-muted-foreground">{sub}</span> : null}
      </span>
      {right ? <span className="shrink-0 text-right text-[15px] font-semibold tabular-nums text-foreground">{right}</span> : null}
      {chevron ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" /> : null}
    </>
  );
  return onClick ? <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-none! px-4 py-3.5 transition-colors active:bg-muted">{inner}</button> : <div className="flex items-center gap-3 px-4 py-3.5">{inner}</div>;
}
export const Skeleton = ({ className }: { className?: string }) => <span aria-hidden="true" className={cx("qb-skeleton block rounded-xl", className)} />;
export function Empty({ icon, title, body, children }: { icon: ReactNode; title: string; body: string; children?: ReactNode }) {
  return (
    <div className="qb-rise flex flex-col items-center rounded-[26px] bg-card px-6 pb-8 pt-10 text-center shadow-(--qb-shadow)">
      <span className="qb-ico" data-size="lg">{icon}</span>
      <h3 className="mt-6 text-[20px] font-bold text-foreground">{title}</h3>
      <p className="mt-1.5 max-w-xs text-[14px] leading-snug text-muted-foreground">{body}</p>
      {children ? <div className="mt-5 flex w-full flex-col gap-2.5">{children}</div> : null}
    </div>
  );
}
/** Lines of a receipt before the PIN. */
export function Lines({ rows }: { rows: [string, ReactNode, boolean?][] }) {
  return (
    <dl className="rounded-2xl bg-muted px-4 py-1 [&>div+div]:border-t [&>div+div]:border-border/70">
      {rows.map(([k, v, strong]) => (
        <div key={k} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 py-3 text-[15px]">
          <dt className={strong ? "font-semibold text-foreground" : "text-muted-foreground"}>{k}</dt>
          <dd className={cx("min-w-0 truncate text-right tabular-nums text-foreground", strong ? "font-bold" : "font-medium")}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
/** A number that counts up to its value when it first appears or changes. */
export function CountUp({ value, format }: { value: number; format: (n: number) => ReactNode }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current, delta = value - start;
    if (!delta || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); from.current = value; return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const p = Math.min(1, (t - t0) / 700), e = 1 - (1 - p) ** 3; setShown(start + delta * e); if (p < 1) raf = requestAnimationFrame(step); else from.current = value; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}
/** Date and time as a customer in Nigeria reads it; empty when there is none. */
export const moment = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "";
};
/**
 * One line of a list opened up: the amount, how it stands, and every fact the list had no room for. Every list a
 * customer can tap (card payments, rewards, crypto being processed) opens this, so a row is never a dead end.
 */
export function ItemDetail({ icon, tone = "plain", amount, struck, status, state = "good", facts, reference, children }: {
  icon: ReactNode; tone?: "plain" | "good"; amount: ReactNode; /** The amount never left or was taken back. */ struck?: boolean; status: string; state?: "good" | "warn" | "quiet";
  facts: [string, ReactNode][]; reference?: string | null | undefined; children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5 pb-2" data-testid="item-detail">
      <div className="qb-rise flex flex-col items-center gap-3 pt-2 text-center">
        <span className="qb-ico" data-tone={tone}>{icon}</span>
        <p className={cx("text-[34px] font-extrabold leading-none tracking-[-0.05em] tabular-nums", struck ? "text-muted-foreground line-through" : tone === "good" ? "text-[var(--qb-good)]" : "text-foreground")}>{amount}</p>
        <p className="inline-flex items-center gap-2 text-[14px] font-semibold text-muted-foreground"><span aria-hidden="true" className={cx("h-2 w-2 rounded-full", state === "good" ? "bg-[var(--qb-good)]" : state === "warn" ? "bg-[var(--qb-warn)]" : "bg-muted-foreground/50")} />{status}</p>
      </div>
      <dl className="qb-rise overflow-hidden rounded-[22px] bg-card shadow-(--qb-shadow) [&>*+*]:border-t [&>*+*]:border-border/70" style={{ animationDelay: "60ms" }}>
        {facts.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 px-4 py-3.5">
            <dt className="text-[14px] text-muted-foreground">{k}</dt>
            <dd className="break-words text-right text-[15px] font-semibold text-foreground">{v}</dd>
          </div>
        ))}
        {reference ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5">
            <div className="min-w-0"><dt className="text-[14px] text-muted-foreground">Reference</dt><dd className="mt-0.5 break-all text-[14px] font-semibold tabular-nums text-foreground">{reference}</dd></div>
            <CopyButton text={reference} />
          </div>
        ) : null}
      </dl>
      {children}
    </div>
  );
}
export { cx };
