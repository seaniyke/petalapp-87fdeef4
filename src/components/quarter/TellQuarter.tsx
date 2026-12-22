import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterTellQuarter } from "@/lib/quarter-console.functions";
import { field, heading, panel, primaryBtn, quietBtn } from "./use-console";

/** One quiet row on the first screen: something is wrong, tell Quarter. It reaches Quarter's owner straight away. */
export function TellQuarter({ scope }: { scope: { partner?: string } }) {
  const send = useServerFn(quarterTellQuarter);
  const [open, setOpen] = useState(false), [text, setText] = useState("");
  const [busy, setBusy] = useState(false), [sent, setSent] = useState(false), [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (text.trim().length < 5) { setError("Tell us a little more about what's wrong."); return; }
    setBusy(true); setError(null);
    try {
      const r = await send({ data: { ...scope, message: text } });
      if (r.ok) { setSent(true); setText(""); } else setError(r.message);
    } catch { setError("That could not be sent. Check your connection and try again."); }
    setBusy(false);
  }
  return (
    <section aria-labelledby="tell-h" className={panel} data-testid="tell-quarter">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h2 id="tell-h" className={heading}>Something wrong?</h2>
        {open || sent ? null : <button type="button" className={quietBtn} onClick={() => setOpen(true)}>Tell Quarter</button>}
      </div>
      {sent ? <p role="status" className="mt-3 text-sm text-muted-foreground">Got it. We're looking into it and we'll email you.</p>
      : open ? (
        <form onSubmit={(e) => { void submit(e); }} className="mt-3 space-y-3" noValidate>
          <label className="block text-sm text-foreground">What's happening?
            <textarea rows={3} maxLength={1200} value={text} onChange={(e) => { setText(e.target.value); setError(null); }} className={`${field} mt-1.5 min-h-24 resize-y py-3`} placeholder="Transfers have been failing since this morning." />
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Sending…" : "Send to Quarter"}</button>
            <button type="button" className={quietBtn} disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
