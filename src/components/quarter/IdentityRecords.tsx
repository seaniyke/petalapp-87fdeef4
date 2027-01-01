import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { StepPager } from "@/components/Pager";
import { pageCountOf } from "@/lib/paging";
import { quarterOwnerIdentity, quarterOwnerIdentityOpen } from "@/lib/quarter-console.functions";
import { Empty } from "@/components/quarter/Shell";
import { field, heading, panel, primaryBtn, quietBtn, when } from "@/components/quarter/use-console";

const KIND: Record<string, string> = { BVN: "BVN", BVN_USSD: "BVN", NIN: "NIN", VNIN: "Virtual NIN", ID_DOCUMENT: "ID document" };
const DETAIL: Record<string, string> = {
  full_name: "Name", first_name: "First name", middle_name: "Middle name", last_name: "Last name", date_of_birth: "Date of birth", gender: "Gender",
  phone_number: "Phone", nationality: "Nationality", address: "Address", document_type: "Document", issuing_country: "Issued by", expires_on: "Expires",
  personal_number: "Second number", outcome: "Check result",
};
type Row = { id: string; kind: string; last4: string; confirmed: boolean; confirmed_at: string | null; created_at: string; business: string | null; customer: string | null };

/**
 * Quarter's own kept identity numbers, for Quarter's owner only. A list shows the last four digits; a number is
 * opened one at a time, with a reason that is written down, and is forgotten by the screen when it is closed.
 */
export function IdentityRecords({ customer, number, showWho = false }: { customer?: string; number?: string; showWho?: boolean }) {
  const find = useServerFn(quarterOwnerIdentity);
  const [page, setPage] = useState(1);
  const found = useQuery({
    queryKey: ["quarter-identity", customer ?? null, number ?? null, page],
    queryFn: () => find({ data: { page, ...(customer ? { customer } : {}), ...(number ? { number } : {}) } }),
    placeholderData: (before) => before, staleTime: 30_000,
  });
  const total = found.data?.total ?? 0, pages = pageCountOf(total);
  if (found.isPending) return <p role="status" className="mt-3 text-sm text-muted-foreground">Loading…</p>;
  if (found.isError || found.data?.ok === false) return <p role="alert" className="mt-3 text-sm text-destructive">{found.data?.ok === false && found.data.code === "invalid" ? "Enter the whole number." : "The records could not be loaded. Try again."}</p>;
  if (total === 0) return <div className="mt-3"><Empty title={number ? "No record of that number" : "Nothing kept for this customer yet"} /></div>;
  return (
    <div className="mt-2">
      <ul className="qd-rows">
        {(found.data.rows as Row[]).map((r) => <RecordRow key={r.id} row={r} showWho={showWho} />)}
      </ul>
      {pages > 1 ? <StepPager label="Record pages" page={page} pageCount={pages} hasPrev={page > 1} hasNext={page < pages} busy={found.isFetching} onPrev={() => setPage((n) => Math.max(1, n - 1))} onNext={() => setPage((n) => Math.min(pages, n + 1))} /> : null}
    </div>
  );
}

function RecordRow({ row, showWho }: { row: Row; showWho: boolean }) {
  const open = useServerFn(quarterOwnerIdentityOpen);
  const [asking, setAsking] = useState(false), [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ number: string; details: Record<string, string> } | null>(null);
  const close = () => { setShown(null); setAsking(false); setReason(""); setError(null); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 4) { setError("Say why you are opening it."); return; }
    setBusy(true); setError(null);
    try {
      const r = await open({ data: { record: row.id, reason: reason.trim() } });
      if (r.ok) { setShown({ number: r.number, details: r.details }); setAsking(false); setReason(""); }
      else setError(r.message);
    } catch { setError("That could not be opened. Nothing was shown."); }
    setBusy(false);
  }

  return (
    <li className="py-3.5" data-testid="identity-record">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-foreground">{KIND[row.kind] ?? row.kind} <span className="tabular-nums text-muted-foreground">· ends {row.last4}</span></p>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {row.confirmed ? `Confirmed ${when(row.confirmed_at ?? row.created_at)}` : `Not confirmed · given ${when(row.created_at)}`}
            {showWho ? ` · ${row.customer ?? "No customer yet"}${row.business ? ` · ${row.business}` : ""}` : ""}
          </p>
        </div>
        <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={asking || shown !== null} onClick={() => (asking || shown ? close() : setAsking(true))}>{asking || shown ? "Close" : "Open"}</button>
      </div>
      {asking ? (
        <form className="qd-inline-form" onSubmit={(e) => { void submit(e); }}>
          <label className="block text-sm text-foreground">Why are you opening it?
            <input autoComplete="off" maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value); setError(null); }} className={`${field} mt-1.5`} placeholder="For example: police request, fraud review" />
          </label>
          <p className="text-[13px] text-muted-foreground">Your name, the time and this reason are written down.</p>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryBtn} disabled={busy}>{busy ? "Opening…" : "Open number"}</button>
            <button type="button" className={quietBtn} disabled={busy} onClick={close}>Cancel</button>
          </div>
        </form>
      ) : null}
      {shown ? (
        <div className="qd-inline-form" data-testid="identity-opened">
          <div>
            <p className="text-xs text-muted-foreground">{KIND[row.kind] ?? row.kind} number</p>
            <p className="mt-1 select-all break-all text-[22px] font-semibold tabular-nums tracking-[0.04em] text-foreground">{shown.number}</p>
          </div>
          {Object.keys(shown.details).length ? (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-3">
              {Object.entries(shown.details).filter(([k]) => DETAIL[k]).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{DETAIL[k]}</dt>
                  <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** Finds every kept record of one BVN, NIN or document number, across every business. */
export function FindNumber() {
  const [typed, setTyped] = useState(""), [number, setNumber] = useState("");
  return (
    <section aria-labelledby="idnum-h" className={panel}>
      <h2 id="idnum-h" className={heading}>Find a BVN, NIN or ID number</h2>
      <p className="mt-1 text-sm text-muted-foreground">Kept for Quarter only. No business can see these.</p>
      <form className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); setNumber(typed.replace(/\s+/g, "")); }}>
        <label className="sr-only" htmlFor="idnum-q">The whole number</label>
        <input id="idnum-q" className={`${field} tabular-nums`} value={typed} maxLength={60} autoComplete="off" enterKeyHint="search" onChange={(e) => setTyped(e.target.value)} placeholder="The whole number" />
        <button type="submit" className={primaryBtn}>Find</button>
      </form>
      {number ? <IdentityRecords key={number} number={number} showWho /> : null}
    </section>
  );
}

/** A customer's kept records, folded away until asked for. */
export function CustomerIdentity({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" className="text-sm font-semibold text-foreground underline underline-offset-4" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide identity records" : "Identity records"}</button>
      {open ? <IdentityRecords customer={id} /> : null}
    </div>
  );
}
