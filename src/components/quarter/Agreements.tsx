import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Download } from "lucide-react";
import { quarterAgreementFile, quarterOwnerAgreementFile, quarterOwnerAgreements } from "@/lib/quarter-console.functions";
import { savePdf } from "./PayInvoice";
import { Empty } from "./Shell";
import { heading, panel, quietBtn, when } from "./use-console";

type Row = { id: string; business: string; number: string; signed_at: string; kind: "company" | "individual" | null; legal_name: string; signer: string; email: string | null };
const get = "inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50";

/** Quarter's owner sees every signed agreement, each one downloadable, and which live businesses still have to sign. */
export function Agreements() {
  const load = useServerFn(quarterOwnerAgreements), file = useServerFn(quarterOwnerAgreementFile);
  const list = useQuery({ queryKey: ["quarter-agreements"], queryFn: () => load(), staleTime: 0 });
  const [getting, setGetting] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const data = list.data && list.data.ok ? list.data : null;
  const rows = (data?.rows ?? []) as Row[];

  async function download(id: string) {
    if (getting) return;
    setGetting(id); setError(null);
    try {
      const r = await file({ data: { agreement: id } });
      if (r.ok) savePdf(r.base64, r.filename); else setError(r.message);
    } catch { setError("That could not be downloaded. Try again."); }
    setGetting(null);
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby="agreements-h" className={panel}>
        <h2 id="agreements-h" className={heading}>Signed agreements</h2>
        {list.isPending ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading…</p>
        : !data ? (
          <div className="mt-3 space-y-3">
            <p role="alert" className="text-sm text-destructive">We couldn't load the agreements.</p>
            <button type="button" className={quietBtn} onClick={() => { void list.refetch(); }}>Try again</button>
          </div>
        ) : rows.length === 0 ? <Empty title="Nothing signed yet">Each agreement shows here the moment it's signed.</Empty> : (
          <>
            {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
            <ul className="qd-rows" data-testid="agreement-rows">
              {rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{r.business}</p>
                    <p className="text-muted-foreground">{r.number}, signed {when(r.signed_at)}</p>
                    <p className="text-muted-foreground">{r.kind === "individual" ? `${r.legal_name}, as an individual` : `${r.signer} for ${r.legal_name}`}{r.email ? ` (${r.email})` : ""}</p>
                  </div>
                  <button type="button" className={get} disabled={getting === r.id} aria-label={`Download agreement ${r.number}`} onClick={() => { void download(r.id); }}>
                    <Download size={15} aria-hidden="true" />{getting === r.id ? "Getting it…" : "Download"}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {data && data.unsigned.length ? (
        <section aria-labelledby="unsigned-h" className={panel}>
          <h2 id="unsigned-h" className={heading}>Live, not signed yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">Each one is asked to sign on its first screen.</p>
          <ul className="qd-rows" data-testid="unsigned-rows">{(data.unsigned as { partner_id: string; business: string }[]).map((u) => <li key={u.partner_id} className="py-3 text-sm font-medium text-foreground">{u.business}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}

/** A business's own agreement on its Account tab: sign it, or download the signed copy. */
export function YourAgreement({ scope, signed }: { scope: { partner?: string }; signed: { number: string; signed_at: string } | null }) {
  const file = useServerFn(quarterAgreementFile);
  const [getting, setGetting] = useState(false), [error, setError] = useState<string | null>(null);
  async function download() {
    if (getting) return;
    setGetting(true); setError(null);
    try {
      const r = await file({ data: scope });
      if (r.ok) savePdf(r.base64, r.filename); else setError(r.message);
    } catch { setError("That could not be downloaded. Try again."); }
    setGetting(false);
  }
  return (
    <section aria-labelledby="agreement-h" className={panel}>
      <h2 id="agreement-h" className={heading}>Your agreement</h2>
      {signed ? (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <p className="text-muted-foreground">{signed.number}, signed {when(signed.signed_at).split(",")[0]}</p>
          <button type="button" className={get} disabled={getting} onClick={() => { void download(); }}><Download size={15} aria-hidden="true" />{getting ? "Getting it…" : "Download"}</button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <p className="text-muted-foreground">Not signed yet.</p>
          <Link to="/dashboard/agreement" search={scope} className="font-semibold text-foreground underline underline-offset-4">Read and sign</Link>
        </div>
      )}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
