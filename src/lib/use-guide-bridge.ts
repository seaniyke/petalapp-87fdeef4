import { useCallback, useEffect, useRef } from "react";
import { BRIDGE, closeStatus, createLedger, parseRequest, result, stateMessage, trustedSender, type Detail, type GuideRequest, type GuideResult, type Reason, type Status, type Surface } from "./guide-bridge";

type First = { status: Status; reason?: Reason };
type Sender = { source: MessageEventSource | null; origin: string };
type Options = {
  surface: Surface;
  /** The bridge listens only while this is true. */
  on: boolean;
  /** Where the person is. Sent to the guide whenever it changes. No names, balances or account details. */
  state: Record<string, unknown>;
  /** The requests this page can carry out right now. */
  actions: readonly string[];
  /** Carries a request out and says what happened first: shown, prepared or rejected. */
  run: (req: GuideRequest) => First | Promise<First>;
};

/**
 * Lets a guide ask this page for things and hear what really happened. `report` passes on news about the request
 * being worked on (the customer reached the PIN pad, the payment went through, it was refused); `closed` says the
 * form it opened is gone.
 */
export function useGuideBridge({ surface, on, state, actions, run }: Options) {
  const ledger = useRef(createLedger());
  /** Requests being carried out right now. A repeat that arrives meanwhile waits for the one answer. */
  const running = useRef(new Set<string>());
  const senders = useRef<Sender[]>([]);
  const active = useRef<{ requestId: string; action: string; last: Status; to: Sender } | null>(null);
  const runNow = useRef(run); runNow.current = run;
  const stateNow = useRef({ state, actions }); stateNow.current = { state, actions };

  const post = useCallback((msg: unknown, to: Sender) => {
    try {
      if (to.source && to.source !== window) (to.source as Window).postMessage(msg, to.origin);
      else window.postMessage(msg, window.location.origin);
    } catch { /* the guide's window has gone */ }
  }, []);
  const tell = useCallback((r: GuideResult, to: Sender) => { ledger.current.set(r); post(r, to); }, [post]);

  const report = useCallback((status: Status, detail: Detail = {}) => {
    const a = active.current;
    if (!a) return;
    const r = result(surface, a, status, detail);
    a.last = status;
    if (r.final) active.current = null;
    tell(r, a.to);
  }, [surface, tell]);

  const closed = useCallback((reason?: Reason) => {
    const a = active.current;
    if (!a) return;
    active.current = null;
    tell(result(surface, a, closeStatus(a.last), reason ? { reason } : {}, true), a.to);
  }, [surface, tell]);

  useEffect(() => {
    if (!on) return;
    const onMessage = (e: MessageEvent) => {
      const d: unknown = e.data;
      if (typeof d !== "object" || d === null) return;
      const type = (d as { type?: unknown }).type;
      if (type !== BRIDGE.request && type !== BRIDGE.hello) return;
      if (!trustedSender({ origin: e.origin, own: window.location.origin, sameWindow: e.source === window })) return;
      let to = senders.current.find((s) => s.source === e.source);
      if (!to) { to = { source: e.source, origin: e.origin }; senders.current.push(to); }
      if (type === BRIDGE.hello) { post(stateMessage(surface, stateNow.current.state, stateNow.current.actions), to); return; }
      const parsed = parseRequest(d, surface);
      if (!parsed.ok) {
        if (parsed.requestId) post(result(surface, { requestId: parsed.requestId, action: parsed.action }, "rejected", { reason: parsed.reason }), to);
        return;
      }
      const req = parsed.request;
      const before = ledger.current.get(req.requestId);
      if (before) { post(before, to); return; }
      if (running.current.has(req.requestId)) return;
      if (!stateNow.current.actions.includes(req.action)) { tell(result(surface, req, "rejected", { reason: "unavailable" }), to); return; }
      // One thing at a time: a new request replaces the form the last one opened.
      closed("superseded");
      const sender = to;
      running.current.add(req.requestId);
      void Promise.resolve().then(() => runNow.current(req)).then((first) => {
        running.current.delete(req.requestId);
        const r = result(surface, req, first.status, first.reason ? { reason: first.reason } : {});
        if (!r.final) active.current = { requestId: req.requestId, action: req.action, last: first.status, to: sender };
        tell(r, sender);
      }, () => { running.current.delete(req.requestId); tell(result(surface, req, "rejected", { reason: "unavailable" }), sender); });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [on, surface, post, tell, closed]);

  // Whoever is listening hears where the person is when the page is ready and each time it changes.
  const snapshot = JSON.stringify({ state, actions });
  useEffect(() => {
    if (!on) return;
    const msg = stateMessage(surface, stateNow.current.state, stateNow.current.actions);
    // Said to the page itself first, so a guide's script here learns the page is ready without having to ask.
    post(msg, { source: null, origin: window.location.origin });
    for (const to of senders.current) if (to.source && to.source !== window) post(msg, to);
  }, [on, surface, snapshot, post]);

  return { report, closed };
}
