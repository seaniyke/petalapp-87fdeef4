import { PagedList } from "@/components/Pager";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { quarterOwnerDecide } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { DOC_WORDS, type PublicDoc } from "@/lib/quarter-documents";
import { useOpenDocument } from "./GoLiveDocuments";
import { BAND_WORDS, type CustomerBand, type Draft } from "@/lib/quarter-golive";
import { domainSummary } from "@/lib/quarter-domain";
import { usd } from "@/lib/quarter-invoice";
import { Choices, Empty } from "./Shell";
import { field, heading, panel, primaryBtn, when } from "./use-console";

export type ApplicationRow = {
  partner_id: string; business: string; business_status: string; status: string; answers: Draft; note: string | null;
  submitted_at: string | null; decided_at: string | null; owner_email: string | null; product_url: string | null;
  outcome: { kind: "free" } | { kind: "invoice"; amount: string } | { kind: "wait" };
  invoice: { number: string; amount_usd: string; status: string } | null;
  documents: PublicDoc[]; missing: string[];
};
type Decision = "approved" | "changes" | "declined";
const DECIDED: Record<string, string> = { approved: "Approved", changes: "Asked for more", declined: "Declined" };

/** One application: what the business said, and Quarter's decision. Nothing is saved until the second tap. */
function Application({ row }: { row: ApplicationRow }) {
  const queryClient = useQueryClient();
  const decide = useServerFn(quarterOwnerDecide), openDoc = useOpenDocument({ partner: row.partner_id });
  const [to, setTo] = useState<Decision>("approved");
  const [share, setShare] = useState("80"), [note, setNote] = useState("");
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const a = row.answers;
  const solo = a.party === "individual";
  const facts: [string, string][] = [
    ["Applying as", solo ? "An individual, no company" : "A registered company"], [solo ? "Full legal name" : "Registered name", a.legal_name ?? ""], ["CAC number", solo ? "" : a.reg_number ?? ""], ["What they do", a.about ?? ""],
    [solo ? "Home address" : "Based at", [a.address_line, a.city, a.state].filter(Boolean).join(", ")], [solo ? "Phone" : "Run by", (solo ? [a.phone] : [a.director_name, a.phone]).filter(Boolean).join(", ")],
    ["Customers expected", a.customers && a.customers in BAND_WORDS ? BAND_WORDS[a.customers as CustomerBand] : ""], ["Website", a.website ?? ""], ["Domain name", domainSummary(a.domain_way, a.domain)], ["Signs in as", row.owner_email ?? ""],
  ];
  const says = row.outcome.kind === "invoice" ? `Signs its agreement first, then gets an invoice for ${usd(row.outcome.amount)} and goes live when it's paid.` : row.outcome.kind === "free" ? "Signs its agreement, then goes live when its first $20 of credit is paid." : "Its product is still being built. Approve it once the product is ready.";
  const blocked = to === "approved" ? row.outcome.kind === "wait" || row.missing.length > 0 || share === "" || !(Number(share) <= 100) : note.trim().length < 5;

  async function save() {
    if (!review) { setReview(true); return; }
    setBusy(true); setError(null);
    try {
      const r = await decide({ data: { partner: row.partner_id, decision: to, ...(to === "approved" ? { share: Number(share) } : { note: note.trim() }) } });
      if (r.ok) {
        toast.success(r.result === "approved" ? `${row.business} approved. Agreement sent to sign.` : `${row.business} has been told`);
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["quarter-applications"] }), queryClient.invalidateQueries({ queryKey: ["quarter-businesses"] }), queryClient.invalidateQueries({ queryKey: ["quarter-console"] })]);
      } else setError(r.message);
    } catch { setError("That could not be saved. Nothing changed."); }
    setBusy(false);
  }

  return (
    <li className="py-5" data-testid="application">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <p className="font-semibold text-foreground">{row.business}</p>
        <span className="qd-status" data-status={row.status === "submitted" ? "testing" : row.status === "approved" ? "active" : "suspended"}>{row.status === "submitted" ? "Waiting" : DECIDED[row.status] ?? row.status}</span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{row.status === "submitted" ? `Sent ${when(row.submitted_at)}` : `Decided ${when(row.decided_at)}`}{row.invoice ? ` · Invoice ${row.invoice.number} ${row.invoice.status === "paid" ? "paid" : "not paid yet"}` : ""}</p>
      <dl className="qd-facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {row.documents.length ? (
        <ul className="qd-docs" aria-label={`Documents from ${row.business}`}>
          {row.documents.map((d) => <li key={d.kind}><button type="button" onClick={() => { void openDoc(d.kind).then((text) => setError(text)); }}>{DOC_WORDS[d.kind].name}</button></li>)}
        </ul>
      ) : null}
      {row.status === "submitted" && row.missing.length ? <p className="mt-2 text-sm text-muted-foreground" data-testid="docs-missing">Not uploaded yet: {row.missing.join(", ")}. Their dashboard is asking for {row.missing.length === 1 ? "it" : "them"}.</p> : null}
      {row.product_url ? <p className="mt-2 text-sm"><a href={row.product_url} target="_blank" rel="noreferrer" className="font-medium text-foreground underline underline-offset-4">Open its product</a></p> : null}
      {row.status !== "submitted" ? (row.note ? <p className="mt-3 text-sm text-muted-foreground">You wrote: {row.note}</p> : null) : (
        <div className="qd-inline-form">
          <Choices<Decision> label={`Decision for ${row.business}`} value={to} options={[{ id: "approved", label: "Approve" }, { id: "changes", label: "Ask for more" }, { id: "declined", label: "Decline" }]} onPick={(d) => { setTo(d); setReview(false); setError(null); }} />
          {to === "approved" ? (
            <>
              <p className="text-sm text-muted-foreground">{row.missing.length ? "You can approve once its company documents are in." : says}</p>
              <label className="block text-sm text-foreground">Business keeps (%)
                <input inputMode="decimal" value={share} onChange={(e) => { setShare(e.target.value.replace(/[^\d.]/g, "")); setReview(false); }} className={`${field} mt-1.5 max-w-40`} />
              </label>
            </>
          ) : (
            <label className="block text-sm text-foreground">{to === "changes" ? "What do you need from them?" : "Why not? They'll read this."}
              <textarea rows={3} maxLength={600} value={note} onChange={(e) => { setNote(e.target.value); setReview(false); }} className={`${field} mt-1.5 min-h-24 resize-y py-3`} />
            </label>
          )}
          {review ? <p role="status" className="qd-review">{to === "approved" ? `${row.business} keeps ${share}% of fees. Its owner is emailed the agreement to sign now.` : `${row.business} is emailed your note${to === "changes" ? " and can send the application again." : "."}`}</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="button" className={primaryBtn} disabled={busy || blocked} onClick={() => { void save(); }}>{busy ? "Saving…" : review ? "Yes, send" : "Review"}</button>
        </div>
      )}
    </li>
  );
}

/** Quarter's owner reviews go-live applications: the ones waiting first, then what was decided lately. */
export function Applications({ rows, loading, failed }: { rows: ApplicationRow[]; loading: boolean; failed: boolean }) {
  const waiting = rows.filter((r) => r.status === "submitted"), decided = rows.filter((r) => r.status !== "submitted");
  return (
    <div className="space-y-5">
      <section aria-labelledby="apps-h" className={panel}>
        <h2 id="apps-h" className={heading}>Waiting for you</h2>
        {loading ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading…</p>
          : failed ? <p role="alert" className="mt-4 text-sm text-destructive">The applications could not be loaded. Refresh to try again.</p>
          : waiting.length === 0 ? <Empty title="You're all caught up">New applications show here.</Empty>
          : <PagedList className="qd-rows -my-2">{waiting.map((r) => <Application key={r.partner_id} row={r} />)}</PagedList>}
      </section>
      {decided.length ? (
        <section aria-labelledby="apps-done-h" className={panel}>
          <h2 id="apps-done-h" className={heading}>Decided</h2>
          <PagedList className="qd-rows -my-2">{decided.map((r) => <Application key={r.partner_id} row={r} />)}</PagedList>
        </section>
      ) : null}
    </div>
  );
}
