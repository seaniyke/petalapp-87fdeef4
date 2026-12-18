import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { X } from "lucide-react";
import { quarterCofounderOpen } from "@/lib/quarter-console.functions";

type State = { step: "idle" } | { step: "opening" } | { step: "here"; url: string } | { step: "missed"; message: string };

/**
 * A business's own co-founder, beside whatever screen the owner is on. The screen inside is Custard AI's, opened
 * with a pass that works once for this business only; it stays where it is while the owner moves between
 * screens, so the conversation is not lost. `frame` is how the dashboard hears what the co-founder asks for.
 */
export function Cofounder({ business, scope, name, shown, onClose, frame }: { business: string; scope: { partner?: string }; name: string; shown: boolean; onClose: () => void; frame: MutableRefObject<Window | null> }) {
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
    } catch { setState({ step: "missed", message: "Your co-founder could not be reached just now. Try again in a moment." }); }
    asking.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFn, scope.partner]);

  // Another business has another co-founder: the one that was open is closed for good.
  useEffect(() => { setState({ step: "idle" }); frame.current = null; }, [business, frame]);
  // Asked for once, the first time the owner opens it.
  useEffect(() => { if (shown && state.step === "idle") void start(); }, [shown, state.step, start]);
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onClose]);

  if (state.step === "idle") return null;
  return (
    <aside className="qc" data-shown={shown} aria-label={`${name}, your co-founder`} aria-hidden={!shown} inert={!shown}>
      <header className="qc-top">
        <p><b>{name}</b><span>Your co-founder</span></p>
        <button type="button" className="qc-x" onClick={onClose} aria-label="Close"><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="qc-body">
        {state.step === "here" ? (
          <iframe title={`${name}, your co-founder`} src={state.url} allow="microphone; autoplay; clipboard-write" referrerPolicy="origin"
            ref={(el) => { frame.current = el?.contentWindow ?? null; }} />
        ) : state.step === "opening" ? <p role="status" className="qc-note">Getting {name}</p> : (
          <div className="qc-note" role="alert">
            <p>{state.message}</p>
            <button type="button" onClick={() => { void start(); }}>Try again</button>
          </div>
        )}
      </div>
    </aside>
  );
}
