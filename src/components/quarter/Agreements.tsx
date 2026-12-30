import { PagedList } from "@/components/Pager";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Download, RotateCcw } from "lucide-react";
import { quarterAgreementFile, quarterOwnerAgreementFile, quarterOwnerAgreements, quarterOwnerSignature, quarterOwnerSignatureSave } from "@/lib/quarter-console.functions";
import type { AgreementSignature } from "@/lib/quarter-agreement";
import { Drawn, SignPad } from "./Agreement";
import { savePdf } from "./PayInvoice";
import { Empty } from "./Shell";
import { heading, hint, panel, primaryBtn, quietBtn, when } from "./use-console";

type Row = { id: string; business: string; number: string; signed_at: string; kind: "company" | "individual" | null; legal_name: string; signer: string; email: string | null };
const get = "inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50";

/** Quarter's owner draws their signature once. It goes on Quarter's side of every agreement signed after that. */
function OwnerSignature() {
  const load = useServerFn(quarterOwnerSignature), saveFn = useServerFn(quarterOwnerSignatureSave);
  const mine = useQuery({ queryKey: ["quarter-owner-signature"], queryFn: () => load(), staleTime: 0 });
  const [strokes, setStrokes] = useState<number[][]>([]);
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ signature: AgreementSignature; saved_at: string } | null>(null);
  const data = mine.data && mine.data.ok ? mine.data : null;
  const saved = fresh ?? (data?.signature && data.saved_at ? { signature: data.signature as AgreementSignature, saved_at: data.saved_at } : null);
  const points = strokes.reduce((a, s) => a + s.length / 2, 0);

  async function save() {
    if (busy) return;
    if (points < 12) { setError("Draw your signature in the box first."); return; }
    setBusy(true); setError(null);
    try {
      const r = await saveFn({ data: { signature: { kind: "drawn", strokes } } });
      if (r.ok) { setFresh({ signature: r.signature as AgreementSignature, saved_at: r.saved_at }); setEditing(false); setStrokes([]); }
      else setError(r.message);
    } catch { setError("That could not be saved. Check your connection and try again."); }
    setBusy(false);
  }

  return (
    <section aria-labelledby="my-signature-h" className={panel} data-testid="owner-signature">
      <h2 id="my-signature-h" className={heading}>Your signature</h2>
      {mine.isPending ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading…</p>
      : !data ? (
        <div className="mt-3 space-y-3">
          <p role="alert" className="text-sm text-destructive">We couldn't load your signature.</p>
          <button type="button" className={quietBtn} onClick={() => { void mine.refetch(); }}>Try again</button>
        </div>
      ) : saved && !editing ? (
        <div className="mt-1 max-w-md">
          <Drawn signature={saved.signature} name={data.name} />
          <p className="mt-3 text-sm font-medium text-foreground">{data.name}</p>
          <p role="status" className={hint}>Saved {when(saved.saved_at)}. It goes on every agreement signed from now on.</p>
          <button type="button" className={`${quietBtn} mt-4`} onClick={() => { setEditing(true); setError(null); }}>Draw a new one</button>
        </div>
      ) : (
        <div className="max-w-md">
          <p className={hint}>Draw it once with your finger or mouse. It replaces your typed name on every agreement.</p>
          <SignPad strokes={strokes} onChange={(next) => { setStrokes(next); setError(null); }} />
          {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={busy} onClick={() => { void save(); }}>{busy ? "Saving…" : "Save signature"}</button>
            <button type="button" className={quietBtn} disabled={strokes.length === 0 || busy} onClick={() => setStrokes([])}><RotateCcw size={15} aria-hidden="true" className="mr-1.5" />Clear</button>
            {saved ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { setEditing(false); setStrokes([]); setError(null); }}>Cancel</button> : null}
          </div>
        </div>
      )}
    </section>
  );
}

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
      <OwnerSignature />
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
            <PagedList className="qd-rows" data-testid="agreement-rows">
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
            </PagedList>
          </>
        )}
      </section>
      {data && data.unsigned.length ? (
        <section aria-labelledby="unsigned-h" className={panel}>
          <h2 id="unsigned-h" className={heading}>Live, not signed yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">Each one is asked to sign on its first screen.</p>
          <PagedList className="qd-rows" data-testid="unsigned-rows">{(data.unsigned as { partner_id: string; business: string }[]).map((u) => <li key={u.partner_id} className="py-3 text-sm font-medium text-foreground">{u.business}</li>)}</PagedList>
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
