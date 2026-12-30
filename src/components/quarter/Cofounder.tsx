import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { Maximize2, Minimize2, X } from "lucide-react";
import { quarterCofounderOpen } from "@/lib/quarter-console.functions";

type State = { step: "idle" } | { step: "opening" } | { step: "here"; url: string } | { step: "missed"; message: string };

/**
 * A business's own co-founder, beside whatever screen the owner is on. The screen inside is Custard AI's, opened
 * with a pass that works once for this business only; it stays where it is while the owner moves between
 * screens, so the conversation is not lost. `frame` is how the dashboard hears what the co-founder asks for.
 * Made wide, the same screen shows the whole of the business's Custard AI workspace (inbox, cases, team and the
 * rest); it is one frame either way, because the pass opens once.
 */
export function Cofounder({ business, scope, name, shown, wide, onWide, onClose, frame, inline = false }: { business: string; scope: { partner?: string }; name: string; shown: boolean; wide: boolean; onWide: (wide: boolean) => void; onClose: () => void; frame: MutableRefObject<Window | null>; /** Drawn inside the first screen itself: no bar, nothing to open or close. */ inline?: boolean }) {
  const openFn = useServerFn(quarterCofounderOpen);
  const [state, setState] = useState<State>({ step: "idle" });
  const asking = useRef(false);
  const start = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    setState({ step: "opening" });
    try {
      const r = await openFn({ data: scope });
      setState(r.ok ? { step: "here", url: r.url } : { step: "missed", message: r.message });
    } catch { setState({ step: "missed", message: "Your business intelligence could not be reached just now. Try again in a moment." }); }
    asking.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFn, scope.partner]);

  // Another business has another co-founder: the one that was open is closed for good.
  useEffect(() => { setState({ step: "idle" }); frame.current = null; }, [business, frame]);
  // Asked for once, the first time the owner opens it.
  useEffect(() => { if (shown && state.step === "idle") void start(); }, [shown, state.step, start]);
  useEffect(() => {
    if (!shown || inline) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onClose, inline]);

  if (state.step === "idle") return null;
  const body = state.step === "here" ? (
    <iframe aria-label="Your product conversation" src={state.url} allow="microphone; autoplay; clipboard-write" referrerPolicy="origin"
      ref={(el) => { frame.current = el?.contentWindow ?? null; }} />
  ) : state.step === "opening" ? <p role="status" className="qc-note">Connecting</p> : (
    <div className="qc-note" role="alert">
      <p>{state.message}</p>
      <button type="button" onClick={() => { void start(); }}>Try again</button>
    </div>
  );
  if (inline) return <section className="qc qc-inline" aria-label="Your product conversation"><div className="qc-body">{body}</div></section>;
  return (
    <aside className="qc" data-shown={shown} data-wide={wide} aria-label={wide ? "Your workspace" : `${name}, your business intelligence`} aria-hidden={!shown} inert={!shown}>
      <header className="qc-top">
        <p><b>{wide ? "Your workspace" : name}</b><span>{wide ? `With ${name}, your business intelligence` : "Business intelligence"}</span></p>
        <div className="qc-acts">
          <button type="button" className="qc-x" onClick={() => onWide(!wide)} aria-label={wide ? "Show beside the page" : "Open the whole workspace"} data-testid="workspace-size">{wide ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}</button>
          <button type="button" className="qc-x" onClick={onClose} aria-label="Close"><X size={20} aria-hidden="true" /></button>
        </div>
      </header>
      <div className="qc-body">
        {body}
      </div>
    </aside>
  );
}
