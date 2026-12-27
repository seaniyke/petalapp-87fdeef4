import { describe, expect, it } from "vitest";
import { docName, docType, missingDocs, offeredDocs, requiredDocs } from "@/lib/quarter-documents";
import { Answers, REVIEW_HOURS, answered, approvalOutcome, cleanDraft, firstOpen, questionsFor } from "@/lib/quarter-golive";
import { invoiceLine, paidWords, usd } from "@/lib/quarter-invoice";
import { InvoiceTopupInput, topupNaira } from "../rails/credit-topup";
import { invoicePdf, plain } from "../rails/invoice-pdf";

const full = { party: "company", legal_name: "Acme Technologies Limited", reg_number: "RC 1234567", about: "We lend to market traders in Enugu.", address_line: "12 Allen Avenue", city: "Ikeja", state: "Lagos", director_name: "Ada Okafor", phone: "0803 000 0000", customers: "100_1000", confirmed: true };

describe("going live", () => {
  it("promises a review within 48 hours", () => { expect(REVIEW_HOURS).toBe(48); });

  it("only a built product is invoiced after approval; a ready-made bank goes live free", () => {
    expect(approvalOutcome(null)).toEqual({ kind: "free" });
    expect(approvalOutcome({ state: "ready", price_usd: "199.99", paid_at: null })).toEqual({ kind: "invoice", amount: "199.99" });
    expect(approvalOutcome({ state: "ready", price_usd: "1999.99", paid_at: null })).toEqual({ kind: "invoice", amount: "1999.99" });
    // Already paid for: nothing more to invoice.
    expect(approvalOutcome({ state: "ready", price_usd: "199.99", paid_at: "2026-12-22T10:00:00Z" })).toEqual({ kind: "free" });
  });

  it("does not approve a product that is still being built or has no known price", () => {
    expect(approvalOutcome({ state: "building", price_usd: null })).toEqual({ kind: "wait" });
    expect(approvalOutcome({ state: "ready", price_usd: "39.99" })).toEqual({ kind: "wait" });
  });

  it("pays an invoice by a bank transfer for exactly its amount, to the cent", () => {
    expect(InvoiceTopupInput.safeParse({ amount_usd: 199.99, key: "abcdefgh-1234" }).success).toBe(true);
    expect(InvoiceTopupInput.safeParse({ amount_usd: 199.995, key: "abcdefgh-1234" }).success).toBe(false);
    expect(InvoiceTopupInput.safeParse({ amount_usd: 0, key: "abcdefgh-1234" }).success).toBe(false);
    expect(topupNaira(199.99, "1500")).toBe("299985.00");
    expect(topupNaira(199.99, "1500.01")).toBe("299987.00");
  });

  it("names what each invoice is for, and what paying it did", () => {
    expect(invoiceLine("credit", 100).title).toBe("1,000 Quarter credits");
    expect(invoiceLine("domain", "199.99").title).toBe("Your own domain name");
    expect(invoiceLine("launch", "499.99").title).toBe("Product launch");
    expect(paidWords("launch", "199.99", "Acme", true).title).toBe("Acme is live");
    expect(paidWords("credit", 50, "Acme", false).subject).toBe("500 credits added to Acme");
  });

  it("sends an application only when every answer is there and confirmed", () => {
    expect(Answers.safeParse(full).success).toBe(true);
    expect(Answers.safeParse({ ...full, confirmed: false }).success).toBe(false);
    expect(Answers.safeParse({ ...full, reg_number: "none" }).success).toBe(false);
    expect(Answers.safeParse({ ...full, phone: "call me" }).success).toBe(false);
    const { legal_name: _gone, ...rest } = full;
    expect(Answers.safeParse(rest).success).toBe(false);
  });

  it("opens at the first unanswered question and treats the website as optional", () => {
    expect(firstOpen({})).toBe("party");
    expect(firstOpen(cleanDraft({ party: "company", legal_name: "Acme Ltd", reg_number: "BN 445566" }))).toBe("about");
    expect(answered("website", {})).toBe(true);
    // A company's typed answers alone are not enough: its three CAC papers come next.
    expect(firstOpen(cleanDraft(full))).toBe("documents");
    expect(firstOpen(cleanDraft(full), ["certificate", "status_report"])).toBe("documents");
    expect(firstOpen(cleanDraft(full), ["certificate", "status_report", "memorandum"])).toBeNull();
  });

  it("asks a registered company for its certificate, status report and memorandum, and a person for nothing", () => {
    expect(requiredDocs("company", "RC 1234567")).toEqual(["certificate", "status_report", "memorandum"]);
    expect(offeredDocs("company", "RC 1234567")).toEqual(["certificate", "status_report", "memorandum", "address_proof", "licence"]);
    expect(missingDocs("company", "RC 1234567", ["certificate", "address_proof", "licence"])).toEqual(["status_report", "memorandum"]);
    expect(requiredDocs("individual")).toEqual([]);
    expect(offeredDocs("individual")).toEqual([]);
    expect(questionsFor("individual").map((q) => q.id)).not.toContain("documents");
    expect(questionsFor("company").map((q) => q.id).at(-1)).toBe("documents");
    // A registered business name has no memorandum to give.
    expect(requiredDocs("company", "BN 445566")).toEqual(["certificate", "status_report"]);
  });

  it("takes a file for what its first bytes say it is, never its name", () => {
    expect(docType(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe("application/pdf");
    expect(docType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(docType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(docType(new TextEncoder().encode("<html><script>"))).toBeNull();
    expect(docType(new Uint8Array([]))).toBeNull();
    expect(docName("../../etc/passwd")).toBe("passwd");
    expect(docName("a<b>.pdf")).toBe("a b .pdf");
    expect(docName("C:\\files\\cert.pdf")).toBe("cert.pdf");
    expect(docName("")).toBe("Document");
  });

  it("lets a person with no company apply: no CAC number, no director, everything else the same", () => {
    const me = { party: "individual", legal_name: "Ada Ngozi Okafor", about: "I run a savings group for traders.", address_line: "4 Park Lane", city: "Enugu", state: "Enugu", phone: "0803 000 0000", customers: "under_100", confirmed: true };
    expect(Answers.safeParse(me).success).toBe(true);
    expect(questionsFor("individual").map((q) => q.id)).toEqual(["party", "name", "about", "place", "person", "customers", "website"]);
    expect(firstOpen(cleanDraft({ party: "individual", legal_name: "Ada Ngozi Okafor" }))).toBe("about");
    expect(firstOpen(cleanDraft(me))).toBeNull();
    // A company is still asked for both.
    const { reg_number: _gone, ...noNumber } = full;
    expect(Answers.safeParse(noNumber).success).toBe(false);
    expect(questionsFor("company").map((q) => q.id)).toContain("number");
    // Switching to an individual leaves no company answers behind.
    expect(cleanDraft({ ...full, party: "individual" })).not.toHaveProperty("reg_number");
  });

  it("keeps only known answers from what a page sends", () => {
    expect(cleanDraft({ legal_name: "  Acme  ", status: "approved", share: 100, confirmed: "yes" })).toEqual({ legal_name: "Acme" });
  });
});

describe("the invoice", () => {
  const doc = { number: "QTR-2026-01001", issued: "22 December 2026", status: "open" as const, billedTo: { name: "Acme Technologies Limited", lines: ["12 Allen Avenue", "Ikeja, Lagos"] }, items: [{ title: "Product launch", amount: usd("199.99") }], total: usd("199.99"), payUrl: "https://usequarter.com/dashboard/pay?invoice=3a8c2f0e-1b1a-4a51-9c55-0d6a0a1b2c3d" };
  const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

  it("is a PDF carrying Quarter's name, the number, the amount and a link straight to the payment", () => {
    const pdf = text(invoicePdf(doc));
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    for (const part of ["(Quarter)", "(QTR-2026-01001)", "($199.99)", "(HashIT App Limited)", "(TOTAL DUE)", "/URI (https://usequarter.com/dashboard/pay?invoice=3a8c2f0e-1b1a-4a51-9c55-0d6a0a1b2c3d)"]) expect(pdf).toContain(part);
  });

  it("points every object at where it really is, so any reader opens it", () => {
    const pdf = text(invoicePdf(doc));
    const start = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(start, start + 4)).toBe("xref");
    const offsets = [...pdf.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    offsets.forEach((at, i) => expect(pdf.slice(at, at + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });

  it("shows a paid invoice as paid, with no payment link", () => {
    const pdf = text(invoicePdf({ ...doc, status: "paid", paidOn: "23 December 2026" }));
    expect(pdf).toContain("(PAID)");
    expect(pdf).not.toContain("/URI");
    expect(pdf).not.toContain("(TOTAL DUE)");
  });

  it("never breaks on a name with accents, brackets or naira signs", () => {
    expect(plain("Café (Ọja) ₦")).toBe("Cafe (Oja) ?");
    expect(() => invoicePdf({ ...doc, billedTo: { name: "Ọja & Sons (Nig.) Ltd \\ Co", lines: [] } })).not.toThrow();
    expect(usd("1999.99")).toBe("$1,999.99");
  });
});
