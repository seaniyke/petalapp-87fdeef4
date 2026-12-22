import { useEffect, useRef, useState, type FormEvent } from "react";
import { Btn, Sheet, cx, newKey, useAct, useBank } from "@/components/bank/kit";

type Message = { id: string; from: "customer" | "staff" | "assistant"; body: string; created_at: string };
type View = { ok: boolean; state: "open" | "closed" | null; messages: Message[] };
const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "";
};

/**
 * The customer's conversation with the business's own team. It keeps looking for an answer while it is open.
 * `draft` is what the assistant suggested saying when it handed over; the customer reads it and sends it themselves.
 */
export function HelpSheet({ open, onClose, team, draft, seq }: { open: boolean; onClose: () => void; team: string; draft?: string | undefined; seq: number }) {
  const act = useAct(), { report, sample } = useBank();
  const [view, setView] = useState<View | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef(newKey());
  const end = useRef<HTMLDivElement>(null);

  // Each time the sheet is opened for a new reason, the box starts with what was suggested (or empty).
  useEffect(() => { if (open) { setText(draft ?? ""); setProblem(null); } }, [open, seq, draft]);
  useEffect(() => {
    if (!open || sample) return;
    let live = true;
    const read = () => { act("support.home").then((v) => { if (live && v && !v.expired) setView(v as View); }, () => undefined); };
    read();
    const tick = window.setInterval(read, 8000);
    return () => { live = false; window.clearInterval(tick); };
  }, [open, act, sample]);
  const count = view?.messages.length ?? 0;
  useEffect(() => { if (open && count) end.current?.scrollIntoView({ block: "end" }); }, [open, count]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setProblem(null);
    try {
      const r = await act("support.send", { body, key: key.current });
      if (r?.ok) { setView(r as View); setText(""); key.current = newKey(); report("completed", { outcome: "successful" }); }
      else { setProblem(typeof r?.explained?.body === "string" ? r.explained.body : "Your message was not sent. Try again."); report("failed", { nothingMoved: true }); }
    } catch { setProblem("Your message was not sent. Check your connection and try again."); }
    setBusy(false);
  }

  const messages = view?.messages ?? [];
  return (
    <Sheet open={open} onClose={onClose} title={`Message ${team}`}>
      <div className="flex flex-col gap-4">
        {view === null && !sample ? <div role="status" aria-label="Loading your messages" className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary" />
          : messages.length === 0 ? <p className="text-[15px] leading-snug text-muted-foreground">Write to us and a person from {team} answers here.</p>
          : (
            <ol aria-label="Messages" className="flex max-h-[46vh] flex-col gap-2 overflow-y-auto pr-1">
              {messages.map((m) => (
                <li key={m.id} className={cx("flex max-w-[86%] flex-col", m.from === "staff" ? "self-start" : "self-end items-end")}>
                  <p className={cx("whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[15px] leading-snug", m.from === "staff" ? "bg-muted text-foreground" : "bg-primary text-primary-foreground")}>{m.body}</p>
                  <span className="mt-1 px-1 text-[11px] text-muted-foreground">{m.from === "staff" ? team : "You"} · {time(m.created_at)}</span>
                </li>
              ))}
              <div ref={end} />
            </ol>
          )}
        {view?.state === "closed" ? <p className="text-[13px] text-muted-foreground">This conversation was closed. Writing again starts a new one.</p> : null}
        <form onSubmit={(e) => { void send(e); }} className="flex flex-col gap-3">
          <label className="block">
            <span className="sr-only">Your message</span>
            <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 2000))} rows={3} placeholder="How can we help?" className="w-full resize-none rounded-2xl bg-muted px-4 py-3 text-[16px] leading-snug text-foreground outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/40" />
          </label>
          <p className="text-[12px] leading-snug text-muted-foreground">Never send your PIN, a code or your full card number. We will not ask for them.</p>
          {problem ? <p role="alert" className="text-[14px] text-destructive">{problem}</p> : null}
          <Btn type="submit" busy={busy} disabled={!text.trim()}>Send</Btn>
        </form>
      </div>
    </Sheet>
  );
}
