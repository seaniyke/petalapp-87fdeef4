import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterChangeProduct, quarterUndoChange } from "@/lib/quarter-console.functions";
import { cleanText, textUntouched, type TextProgress } from "@/lib/saved-progress";
import { useSavedProgress } from "@/lib/use-saved-progress";
import { toast } from "@/lib/notify";
import { ASK_MAX as MAX, ASK_MIN as MIN } from "@/lib/quarter-product-desk";

type Change = { latest: { state: "working" | "done" | "kept" | "undone"; words: string; note: string | null; at: string } | null; can_undo: boolean; left: number };
const NO_TEXT: TextProgress = { text: "" };

/**
 * Where a business's owner asks for a change to their finished website, and sees how the last one ended. The
 * website online stays as it is until the changed one has passed Quarter's check; the last change can be undone.
 * Words typed and not sent are kept for this business.
 */
export function ProductChange({ partnerId, user, scope, change, refresh }: { partnerId: string; user: string | null | undefined; scope: { partner?: string }; change: Change; refresh: () => Promise<unknown> }) {
  const askFn = useServerFn(quarterChangeProduct), undoFn = useServerFn(quarterUndoChange);
  const typing = useSavedProgress({ place: `product-change:${partnerId}`, user, start: NO_TEXT, clean: cleanText, untouched: textUntouched });
  const text = typing.value.text;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = change.latest;
  const working = last?.state === "working";
  const shown = open || (typing.ready && text.trim().length > 0);

  async function ask(e: FormEvent) {
    e.preventDefault();
    const said = text.trim();
    if (said.length < MIN || busy || working) return;
    setBusy(true);
    try {
      const r = await askFn({ data: { ...scope, words: said } });
      if (!r.ok) { toast.error(r.message); return; }
      typing.forget();
      typing.set(NO_TEXT);
      setOpen(false);
      await refresh();
    } catch { toast.error("That could not be sent. Try again."); }
    finally { setBusy(false); }
  }
  async function undo() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await undoFn({ data: scope });
      if (!r.ok) toast.error(r.message);
      await refresh();
    } catch { toast.error("That could not be undone. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="qs-change" data-testid="product-change">
      {working ? <p className="qs-asked" role="status" data-testid="change-working">Making your change. Your product stays as it is until it's ready.</p>
        : last?.state === "done" ? (
          <p className="qs-asked qs-change-done" role="status" data-testid="change-done">
            <span>Your change is live.</span>
            {change.can_undo ? <button type="button" className="qs-quiet" disabled={busy} onClick={() => { void undo(); }}>Undo</button> : null}
          </p>
        ) : last?.state === "kept" && last.note ? <p className="qs-asked" role="status" data-testid="change-kept">{last.note}</p>
        : last?.state === "undone" ? <p className="qs-asked" role="status" data-testid="change-undone">Change undone. Your product is as it was.</p> : null}
      {working ? null : change.left <= 0 ? <p className="qs-slots" role="status">That's ten changes today. You can ask for more tomorrow.</p>
        : shown ? (
          <form className="qs-box" onSubmit={(e) => { void ask(e); }}>
            <label className="sr-only" htmlFor="qs-change">What would you like changed?</label>
            <textarea id="qs-change" rows={2} value={text} maxLength={MAX} autoComplete="off" enterKeyHint="send" placeholder="Make the first picture warmer and shorten the headline." onChange={(e) => typing.set({ text: e.target.value })} />
            <div className="qs-box-row">
              <button type="button" className="qs-quiet" onClick={() => { typing.set(NO_TEXT); setOpen(false); }}>Not now</button>
              <button type="submit" className="qs-live" disabled={busy || text.trim().length < MIN} data-testid="change-send">Make this change</button>
            </div>
          </form>
        ) : <button type="button" className="qs-quiet qs-change-open" onClick={() => setOpen(true)} data-testid="change-open">Change something</button>}
    </div>
  );
}
