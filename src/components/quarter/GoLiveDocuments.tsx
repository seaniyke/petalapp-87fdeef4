import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Check } from "lucide-react";
import { quarterDocumentLink, quarterDocumentSave } from "@/lib/quarter-console.functions";
import { DOC_WORDS, MAX_DOC_BYTES, offeredDocs, requiredDocs, type DocKind, type PublicDoc } from "@/lib/quarter-documents";

type Scope = { partner?: string };

/** Opens a document in a new tab. The tab is opened on the tap itself, so a phone does not block it. */
export function useOpenDocument(scope: Scope) {
  const link = useServerFn(quarterDocumentLink);
  return async (kind: DocKind): Promise<string | null> => {
    const tab = window.open("", "_blank");
    try {
      const r = await link({ data: { ...scope, kind } });
      if (r.ok) { if (tab) tab.location.href = r.url; else window.location.href = r.url; return null; }
      tab?.close();
      return r.message;
    } catch { tab?.close(); return "That document could not be opened. Try again."; }
  };
}

/** A company's papers, one row each: choose a file and it is kept at once. Choosing again replaces it. */
export function GoLiveDocuments({ scope, reg, docs, onDocs }: { scope: Scope; reg: string | undefined; docs: PublicDoc[]; onDocs: (next: PublicDoc[]) => void }) {
  const save = useServerFn(quarterDocumentSave), open = useOpenDocument(scope);
  const [busy, setBusy] = useState<DocKind | null>(null);
  const [error, setError] = useState<{ kind: DocKind; text: string } | null>(null);
  const needed = requiredDocs("company", reg);

  async function pick(kind: DocKind, file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_DOC_BYTES) { setError({ kind, text: "That file is over 10 MB. Choose a smaller one." }); return; }
    setBusy(kind); setError(null);
    try {
      const form = new FormData();
      if (scope.partner) form.set("partner", scope.partner);
      form.set("kind", kind); form.set("file", file);
      const r = await save({ data: form });
      if (r.ok) onDocs([...docs.filter((d) => d.kind !== kind), r.document]);
      else setError({ kind, text: r.message });
    } catch { setError({ kind, text: "That could not be saved. Check your connection and try again." }); }
    setBusy(null);
  }

  return (
    <ul className="qg-docs">
      {offeredDocs("company", reg).map((kind) => {
        const have = docs.find((d) => d.kind === kind), words = DOC_WORDS[kind];
        return (
          <li key={kind} data-done={have ? "true" : "false"} data-testid={`doc-${kind}`}>
            <span className="qg-doc-mark" aria-hidden="true">{have ? <Check size={15} strokeWidth={2.8} /> : null}</span>
            <p>
              <b>{words.name}{needed.includes(kind) ? null : <i> Optional</i>}</b>
              {have ? <button type="button" className="qg-doc-name" onClick={() => { void open(kind).then((text) => { if (text) setError({ kind, text }); }); }}>{have.name}</button> : <small>{words.hint}</small>}
              {error?.kind === kind ? <small role="alert" className="qg-doc-error">{error.text}</small> : null}
            </p>
            <label className="qg-doc-add" aria-disabled={busy !== null}>
              {busy === kind ? "Adding…" : have ? "Replace" : "Add"}
              <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" disabled={busy !== null} aria-label={`${have ? "Replace" : "Add"} ${words.name}`}
                onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void pick(kind, file); }} />
            </label>
          </li>
        );
      })}
    </ul>
  );
}
