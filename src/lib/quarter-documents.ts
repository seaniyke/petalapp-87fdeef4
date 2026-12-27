/**
 * The company documents a business uploads with its go-live application, as pure rules shared by the page and
 * the server. A registered company gives its CAC papers; a person with no company gives none (owner, 27 Dec 2026).
 */
export const DOC_KINDS = ["certificate", "status_report", "memorandum", "address_proof", "licence"] as const;
export type DocKind = (typeof DOC_KINDS)[number];

export const DOC_WORDS: Record<DocKind, { name: string; hint: string }> = {
  certificate: { name: "Certificate of incorporation", hint: "The CAC certificate with your RC or BN number." },
  status_report: { name: "CAC status report", hint: "Shows your directors and shareholders." },
  memorandum: { name: "Memorandum and articles of association", hint: "The document your company was set up with." },
  address_proof: { name: "Proof of business address", hint: "A utility bill or bank statement from the last 3 months." },
  licence: { name: "Operating licence", hint: "Only if your business is regulated." },
};

/** The largest file taken, and the only kinds of file: a PDF or a clear photo. */
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const DOC_TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as const;
export type DocType = keyof typeof DOC_TYPES;

const isBusinessName = (reg: unknown) => typeof reg === "string" && /^\s*BN/i.test(reg);

/** What a business may upload. A person with no company is asked for nothing. */
export function offeredDocs(party: unknown, reg?: unknown): DocKind[] {
  if (party !== "company") return [];
  // A registered business name (BN) has no memorandum, so it is never asked for one.
  return DOC_KINDS.filter((k) => !(k === "memorandum" && isBusinessName(reg)));
}

/** What a business must upload before its application can be sent or approved. */
export function requiredDocs(party: unknown, reg?: unknown): DocKind[] {
  const core: DocKind[] = ["certificate", "status_report", "memorandum"];
  return offeredDocs(party, reg).filter((k) => core.includes(k));
}

/** The required documents not uploaded yet. */
export function missingDocs(party: unknown, reg: unknown, have: ReadonlyArray<string>): DocKind[] {
  return requiredDocs(party, reg).filter((k) => !have.includes(k));
}

/** What a file really is, read from its first bytes; a name or a browser's claim proves nothing. */
export function docType(bytes: Uint8Array): DocType | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0x25 && at(1) === 0x50 && at(2) === 0x44 && at(3) === 0x46) return "application/pdf";
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  return null;
}

/** A file's name as it is shown back: no path, no control characters, a safe length. */
export function docName(name: unknown): string {
  const base = (typeof name === "string" ? name : "").split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Document";
}

export type PublicDoc = { kind: DocKind; name: string; size: number; uploaded_at: string };
