import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, X } from "lucide-react";
import { useEffect, useState } from "react";

export type Note = { id: string; title: string; body: string };

type Step = { label: string; to: "/dashboard/customers" | "/dashboard/settings" | "/dashboard/install" | "/dashboard/cashout"; tab?: "prices" };
/** Where each kind of note sends the owner. A note without a step is only for reading. */
const STEPS: Record<string, Step> = {
  level1: { label: "Open Customers", to: "/dashboard/customers" },
  checks: { label: "Open Customers", to: "/dashboard/customers" },
  "exchange-fee": { label: "Set your fee", to: "/dashboard/settings", tab: "prices" },
  site: { label: "Pick your address", to: "/dashboard/install" },
  payout: { label: "Add your account", to: "/dashboard/cashout" },
};

type Saved = { hidden: string[]; closed: boolean };
/** A note is remembered by what it says, so it comes back when its numbers change. */
export const noteKey = (n: Note) => `${n.id}:${n.title}`;
export const visibleNotes = (notes: Note[], hidden: string[]) => notes.filter((n) => !hidden.includes(noteKey(n)));

function read(store: string): Saved {
  try {
    const v = JSON.parse(window.localStorage.getItem(store) ?? "null") as Partial<Saved> | null;
    return { hidden: Array.isArray(v?.hidden) ? v.hidden.filter((x): x is string => typeof x === "string").slice(-50) : [], closed: v?.closed === true };
  } catch { return { hidden: [], closed: false }; }
}

/** This week's notes as a short stack: one line each, opened on tap, dismissed one by one or folded away. */
export function Notes({ notes, partnerId, scope }: { notes: Note[]; partnerId: string; scope: { partner?: string } }) {
  const store = `quarter:notes:${partnerId}`;
  const [saved, setSaved] = useState<Saved | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setSaved(read(store)); }, [store]);
  if (!saved || notes.length === 0) return null;

  const keep = (next: Saved) => { setSaved(next); try { window.localStorage.setItem(store, JSON.stringify(next)); } catch { /* private mode: still works for this visit */ } };
  const shown = visibleNotes(notes, saved.hidden);
  const hiddenCount = notes.length - shown.length;

  if (shown.length === 0) {
    return <button type="button" className="qd-notes-back" onClick={() => keep({ ...saved, hidden: [] })}>Show {hiddenCount} dismissed {hiddenCount === 1 ? "note" : "notes"}</button>;
  }

  return (
    <section aria-labelledby="next-h" className="qd-notes" data-closed={saved.closed}>
      <button type="button" className="qd-notes-head" aria-expanded={!saved.closed} aria-controls="notes-list" onClick={() => keep({ ...saved, closed: !saved.closed })}>
        <span className="qd-notes-count" aria-hidden="true">{shown.length}</span>
        <h2 id="next-h">Worth knowing</h2>
        <ChevronDown size={20} aria-hidden="true" className="qd-notes-chev" />
      </button>
      <ul id="notes-list" hidden={saved.closed}>
        {shown.map((n) => {
          const step = STEPS[n.id];
          const on = open === n.id;
          return (
            <li key={noteKey(n)} className="qd-note" data-open={on}>
              <div className="qd-note-row">
                <button type="button" className="qd-note-title" aria-expanded={on} onClick={() => setOpen(on ? null : n.id)}>
                  <span>{n.title}</span>
                  <ChevronDown size={18} aria-hidden="true" className="qd-notes-chev" />
                </button>
                <button type="button" className="qd-note-x" aria-label={`Dismiss: ${n.title}`} onClick={() => keep({ ...saved, hidden: [...saved.hidden, noteKey(n)].slice(-50) })}><X size={16} aria-hidden="true" /></button>
              </div>
              <div className="qd-note-more" aria-hidden={!on}>
                <div>
                  <p>{n.body}</p>
                  {step && on ? (step.to === "/dashboard/settings"
                    ? <Link to="/dashboard/settings" search={{ ...scope, ...(step.tab ? { tab: step.tab } : {}) }} className="qd-note-go">{step.label}<ArrowRight size={16} aria-hidden="true" /></Link>
                    : <Link to={step.to} search={scope} className="qd-note-go">{step.label}<ArrowRight size={16} aria-hidden="true" /></Link>) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {hiddenCount > 0 && !saved.closed ? <button type="button" className="qd-notes-back qd-notes-back-in" onClick={() => keep({ ...saved, hidden: [] })}>Show {hiddenCount} dismissed</button> : null}
    </section>
  );
}
