import { useCallback, useEffect, useRef } from "react";
import { BRIDGE, CUSTARD_ORIGIN, closeStage, createLedger, parseRequest, result, stateMessage, trustedSender, type Detail, type Figures, type GuideRequest, type GuideResult, type Reason, type Stage, type StateValue, type Surface } from "./guide-bridge";

export type First = { stage: Stage; reason?: Reason; figures?: Figures };
type Options = {
  surface: Surface;
  /** The bridge listens only while this is true. */
  on: boolean;
  /** Where the person is. Sent to the assistant when the page is ready and whenever it changes. */
  state: Record<string, StateValue>;
  /** The requests this page can carry out right now. */
  tools: readonly string[];
  /** Carries a request out and says how far it got at once: shown, prepared or rejected. */
  run: (req: GuideRequest) => First | Promise<First>;
  /** The co-founder's frame, when this page has opened one. It may ask too, and is answered in its own frame. */
  frame?: { readonly current: Window | null };
};
/** Who asked: a script in this page, or the co-founder's frame. Each is answered where it asked from. */
type Asker = "page" | "frame";

/**
 * Lets Custard AI's assistant ask this page for things and hear, once, what really happened. `report` passes on
 * how the request being worked on is going (the payment went through, it was refused); `closed` says the form it
 * opened is gone. Only the final outcome is sent.
 */
export function useGuideBridge({ surface, on, state, tools, run, frame }: Options) {
  const ledger = useRef(createLedger());
  /** Requests being carried out right now. A repeat that arrives meanwhile waits for the one answer. */
  const running = useRef(new Set<string>());
  const active = useRef<{ requestId: string; tool: string; last: Stage; from: Asker } | null>(null);
  const frameNow = useRef(frame); frameNow.current = frame;
  const runNow = useRef(run); runNow.current = run;
  const stateNow = useRef({ state, tools }); stateNow.current = { state, tools };

  const post = useCallback((msg: unknown, to: Asker = "page") => {
    try {
      if (to === "frame") frameNow.current?.current?.postMessage(msg, CUSTARD_ORIGIN);
      else window.postMessage(msg, window.location.origin);
    } catch { /* the page or the frame is going away */ }
  }, []);
  const tell = useCallback((r: GuideResult | null, to: Asker = "page") => { if (!r) return; ledger.current.set(r); post(r, to); }, [post]);

  const report = useCallback((stage: Stage, detail: Detail = {}, figures: Figures = {}) => {
    const a = active.current;
    if (!a) return;
    a.last = stage;
    const r = result(surface, a, stage, detail, figures);
    if (r) { active.current = null; tell(r, a.from); }
  }, [surface, tell]);

  const closed = useCallback((reason?: Reason) => {
    const a = active.current;
    if (!a) return;
    active.current = null;
    tell(result(surface, a, closeStage(a.last), reason ? { reason } : {}, {}, true), a.from);
  }, [surface, tell]);

  useEffect(() => {
    if (!on) return;
    const onMessage = (e: MessageEvent) => {
      const d: unknown = e.data;
      if (typeof d !== "object" || d === null) return;
      const theirs = frameNow.current?.current ?? null, fromFrame = theirs !== null && e.source === theirs;
      if (!trustedSender({ origin: e.origin, own: window.location.origin, sameWindow: e.source === window, cofounderFrame: fromFrame })) return;
      const from: Asker = fromFrame ? "frame" : "page";
      // The co-founder's screen says when it is ready to hear where the owner is.
      if (fromFrame && (d as { type?: unknown }).type === "custard:chief-ready") { post(stateMessage(surface, stateNow.current.state, stateNow.current.tools), "frame"); return; }
      if ((d as { type?: unknown }).type !== BRIDGE.action) return;
      const parsed = parseRequest(d, surface);
      if (!parsed.ok) {
        if (parsed.requestId) post(result(surface, { requestId: parsed.requestId, tool: parsed.tool }, "rejected", { reason: parsed.reason }), from);
        return;
      }
      const req = parsed.request;
      const before = ledger.current.get(req.requestId);
      if (before) { post(before, from); return; }
      if (running.current.has(req.requestId) || active.current?.requestId === req.requestId) return;
      if (!stateNow.current.tools.includes(req.tool)) { tell(result(surface, req, "rejected", { reason: "unavailable" }), from); return; }
      // One thing at a time: a new request replaces the form the last one opened.
      closed("superseded");
      running.current.add(req.requestId);
      void Promise.resolve().then(() => runNow.current(req)).then((first) => {
        running.current.delete(req.requestId);
        const r = result(surface, req, first.stage, first.reason ? { reason: first.reason } : {}, first.figures ?? {});
        if (r) tell(r, from); else active.current = { requestId: req.requestId, tool: req.tool, last: first.stage, from };
      }, () => { running.current.delete(req.requestId); tell(result(surface, req, "rejected", { reason: "unavailable" }), from); });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [on, surface, post, tell, closed]);

  // The assistant hears where the person is when the page is ready, when its chat opens, and each time it changes.
  const snapshot = JSON.stringify({ state, tools });
  useEffect(() => {
    if (!on) return;
    const say = () => { const m = stateMessage(surface, stateNow.current.state, stateNow.current.tools); post(m); post(m, "frame"); };
    say();
    window.addEventListener("custard:open", say);
    window.addEventListener("quarter:assistant_ready", say);
    return () => { window.removeEventListener("custard:open", say); window.removeEventListener("quarter:assistant_ready", say); };
  }, [on, surface, snapshot, post]);

  return { report, closed };
}
