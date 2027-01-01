import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, LockKeyhole } from "lucide-react";
import { appDecide, appPractice } from "@/lib/bank.functions";
import { PRACTICE_PIN, type Summary } from "@/lib/quarter-app-catalogue";
import type { AppDesign } from "@/lib/quarter-app-design";
import { Btn, PinDots, brandStyle, look } from "./kit";

type Site = { name: string; color: string | null; on_color: string | null; logo: string | null; design?: AppDesign | null };
type Said = { title: string; body: string };
export type DoorView =
  | { state: "gone"; explained: Said }
  | { state: "pending"; id: string; summary: Summary; money: boolean; practice: boolean; minutes: number }
  | { state: "ended"; result: string; explained: Said | null; back: string };

/** The frame every sealed door screen shares: the business's own mark and colours, on Quarter's address. */
function Frame({ site, children, foot = "Only you can approve this. Your PIN is never shared with the app." }: { site: Site; children: React.ReactNode; foot?: string }) {
  return (
    <main className="qb qb-page relative min-h-dvh bg-background" style={brandStyle(site.color, site.on_color)} {...look(site.design)}>
      <div aria-hidden="true" className="qb-aura" />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
        {site.logo ? <img src={site.logo} alt={site.name} className="h-10 w-auto max-w-[170px] self-start object-contain object-left" /> : <span className="text-[17px] font-bold tracking-tight text-foreground">{site.name}</span>}
        <div className="qb-step mt-8 flex flex-1 flex-col">{children}</div>
        <p className="flex items-center justify-center gap-1.5 pt-8 text-center text-[13px] text-muted-foreground"><LockKeyhole aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />{foot}</p>
      </div>
    </main>
  );
}
const leave = (to: string) => { window.location.assign(to); };

/** A link that did not come from this business's own app. */
export function DoorRefused({ site }: { site: Site }) {
  return <Frame site={site} foot="Nothing was opened or changed.">
    <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-foreground">This link can't be opened</h1>
    <p className="mt-2.5 text-[16px] leading-snug text-muted-foreground">Go back to the {site.name} app and try again.</p>
  </Frame>;
}

/** A testing business's built app asks who is signing in: a practice customer, with practice money and nothing real. */
export function PracticeEnter({ site, slug, returnUrl, challenge }: { site: Site; slug?: string | undefined; returnUrl: string; challenge: string }) {
  const start = useServerFn(appPractice);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const go = async () => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await start({ data: { ...(slug ? { slug } : {}), return: returnUrl, c: challenge } });
      if (r.kind === "go") { leave(r.url); return; }
      setProblem("Practice mode couldn't be opened just now. Please try again in a moment.");
    } catch { setProblem("Check your connection and try again."); }
    setBusy(false);
  };
  return <Frame site={site} foot="Practice mode. No real money moves.">
    <span className="qb-chip self-start">Practice mode</span>
    <h1 className="mt-3 text-balance text-[30px] font-bold leading-[1.08] tracking-[-0.03em] text-foreground">Try {site.name} as a customer</h1>
    <p className="mt-2.5 text-[16px] leading-snug text-muted-foreground">You get a practice account with practice money. Nothing real is opened, sent or charged. Your practice PIN is {PRACTICE_PIN}.</p>
    <Btn className="mt-7" busy={busy} onClick={() => { void go(); }}>Continue</Btn>
    {problem ? <p role="alert" className="qb-rise mt-4 rounded-2xl bg-destructive/8 p-4 text-[14px] font-medium text-foreground">{problem}</p> : null}
  </Frame>;
}

/** The approval screen: Quarter's own words for what the app asked, the customer's PIN, and the way back. */
export function Approve({ site, slug, token, view }: { site: Site; slug?: string | undefined; token: string; view: DoorView }) {
  const decide = useServerFn(appDecide);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null);
  const [wrong, setWrong] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [end, setEnd] = useState<{ ok: boolean; said: Said | null; back: string | null } | null>(view.state === "ended" ? { ok: view.result === "done", said: view.explained, back: view.back } : view.state === "gone" ? { ok: false, said: view.explained, back: null } : null);
  const working = useRef(false);

  // After an approval the customer is taken back by themselves; the button is there if the browser holds them here.
  useEffect(() => {
    if (!end?.ok || !end.back) return;
    const t = window.setTimeout(() => leave(end.back!), 1400);
    return () => window.clearTimeout(t);
  }, [end]);

  const answer = async (approve: boolean, typed = pin) => {
    if (working.current) return;
    working.current = true; setBusy(approve ? "approve" : "cancel"); setSaid(null); setWrong(false);
    try {
      const r = await decide({ data: { ...(slug ? { slug } : {}), token, approve, ...(approve ? { pin: typed } : {}) } });
      if (r.ok) {
        if (r.result === "cancelled") { leave(r.back); return; }
        setEnd({ ok: true, said: null, back: r.back });
      } else if (r.back) setEnd({ ok: false, said: r.explained, back: r.back });
      else { setSaid(r.explained); setWrong(r.needs_pin === true); setPin(""); }
    } catch { setSaid({ title: "We couldn't confirm that", body: "Check your connection, then open this page again before trying anything twice." }); }
    working.current = false; setBusy(null);
  };

  if (end) return <Frame site={site}>
    {end.ok ? <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-7 w-7" /></span> : null}
    <h1 className={`${end.ok ? "mt-5 " : ""}text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-foreground`}>{end.ok ? "Approved" : end.said?.title ?? "This request has ended"}</h1>
    <p className="mt-2.5 text-[16px] leading-snug text-muted-foreground">{end.ok ? `Taking you back to ${site.name}.` : end.said?.body ?? "Go back to the app and try again."}</p>
    {end.back ? <Btn className="mt-7" tone={end.ok ? "soft" : "brand"} onClick={() => leave(end.back!)}>Back to {site.name}</Btn> : null}
  </Frame>;

  if (view.state !== "pending") return null;
  const { summary } = view;
  return <Frame site={site}>
    {view.practice ? <span className="qb-chip mb-3 self-start">Practice mode</span> : null}
    <p className="text-[14px] font-semibold text-muted-foreground">{site.name} is asking you to approve</p>
    <h1 className="mt-1.5 text-balance text-[30px] font-bold leading-[1.08] tracking-[-0.03em] text-foreground" data-testid="approve-title">{summary.title}</h1>
    {summary.lines.length ? (
      <dl className="mt-6 divide-y divide-border rounded-2xl bg-card px-4 shadow-(--qb-shadow)">
        {summary.lines.map((l) => (
          <div key={l.label} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-4 py-3.5">
            <dt className="text-[14px] text-muted-foreground">{l.label}</dt>
            <dd className="text-right text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]">{l.value}</dd>
          </div>
        ))}
      </dl>
    ) : null}
    {summary.note ? <p className="mt-4 text-[14px] leading-snug text-muted-foreground">{summary.note}</p> : null}
    <form className="mt-8 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (pin.length === 4) void answer(true); }}>
      <PinDots value={pin} wrong={wrong} autoFocus label={view.practice ? `Your practice PIN is ${PRACTICE_PIN}` : "Enter your PIN to approve"} onChange={(v) => { setPin(v); setWrong(false); }} />
      <Btn type="submit" className="mt-3" busy={busy === "approve"} disabled={pin.length !== 4 || busy !== null}>Approve</Btn>
      <Btn tone="plain" className="h-11" busy={busy === "cancel"} disabled={busy !== null} onClick={() => { void answer(false); }}>Cancel</Btn>
    </form>
    {said ? <div role="alert" className="qb-rise mt-4 rounded-2xl bg-destructive/8 p-4"><p className="text-[15px] font-semibold text-foreground">{said.title}</p><p className="mt-1 text-[14px] leading-snug text-foreground">{said.body}</p></div> : null}
    <p className="mt-4 text-center text-[13px] text-muted-foreground">This request ends in {view.minutes} minute{view.minutes === 1 ? "" : "s"}.</p>
  </Frame>;
}
