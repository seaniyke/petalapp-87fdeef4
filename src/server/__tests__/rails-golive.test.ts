import { describe, expect, it } from "vitest";
import { docName, docType, missingDocs, offeredDocs, requiredDocs } from "@/lib/quarter-documents";
import { Answers, REVIEW_HOURS, STEPS, answered, approvalOutcome, asksDomain, cleanDraft, firstOpen, openKey, questionsFor, stepOf } from "@/lib/quarter-golive";
import { MAX_TRIES, cleanName, domainStage, domainSummary, orderStep, stageWords, type Order } from "@/lib/quarter-domain";
import { invoiceKind, invoiceLine, paidWords, usd } from "@/lib/quarter-invoice";
import { InvoiceTopupInput, topupNaira } from "../rails/credit-topup";
import { invoicePdf, plain } from "../rails/invoice-pdf";

const full = { party: "company", legal_name: "Acme Technologies Limited", reg_number: "RC 1234567", about: "We lend to market traders in Enugu.", address_line: "12 Allen Avenue", city: "Ikeja", state: "Lagos", director_name: "Ada Okafor", phone: "0803 000 0000", customers: "100_1000", domain_way: "later", confirmed: true };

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

  it("names the exact answer that stops the form, so the page can lead the person to it", () => {
    expect(openKey("place", { ...full, city: "" } as never)).toBe("city");
    expect(openKey("person", { ...full, phone: "12" } as never)).toBe("phone");
    expect(openKey("number", { ...full, reg_number: "none" } as never)).toBe("reg_number");
    expect(openKey("place", full as never)).toBeNull();
  });

  it("asks a registered company for its certificate, status report and memorandum, and a person for nothing", () => {
    expect(requiredDocs("company", "RC 1234567")).toEqual(["certificate", "status_report", "memorandum"]);
    expect(offeredDocs("company", "RC 1234567")).toEqual(["certificate", "status_report", "memorandum", "address_proof", "licence"]);
    expect(missingDocs("company", "RC 1234567", ["certificate", "address_proof", "licence"])).toEqual(["status_report", "memorandum"]);
    expect(requiredDocs("individual")).toEqual([]);
    expect(offeredDocs("individual")).toEqual([]);
    expect(questionsFor("individual").map((q) => q.id)).not.toContain("documents");
    expect(questionsFor("company").map((q) => q.id).at(-2)).toBe("documents");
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
    const me = { domain_way: "later", party: "individual", legal_name: "Ada Ngozi Okafor", about: "I run a savings group for traders.", address_line: "4 Park Lane", city: "Enugu", state: "Enugu", phone: "0803 000 0000", customers: "under_100", confirmed: true };
    expect(Answers.safeParse(me).success).toBe(true);
    expect(questionsFor("individual").map((q) => q.id)).toEqual(["party", "name", "about", "place", "person", "customers", "website", "domain"]);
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

describe("going live in two steps, with the domain name", () => {
  const docs = ["certificate", "status_report", "memorandum"];
  it("is the business first, then its domain name", () => {
    expect(STEPS).toEqual(["business", "domain"]);
    expect(stepOf("documents")).toBe("business");
    expect(stepOf("domain")).toBe("domain");
    // A business adding Quarter to its own product is not asked for a domain name; the other two are.
    expect(asksDomain("embed")).toBe(false);
    expect(asksDomain("launch")).toBe(true);
    expect(asksDomain("build")).toBe(true);
    const { domain_way: _none, ...business } = full;
    expect(firstOpen(cleanDraft(business), docs)).toBe("domain");
  });

  it("is sent only with a name the business has, a name to buy, or a choice to decide later", () => {
    const { domain_way: _none, ...business } = full;
    expect(Answers.safeParse(business).success).toBe(false);
    expect(Answers.safeParse({ ...business, domain_way: "later" }).success).toBe(true);
    expect(Answers.safeParse({ ...business, domain_way: "own" }).success).toBe(false);
    expect(Answers.safeParse({ ...business, domain_way: "own", domain: "not a name" }).success).toBe(false);
    expect(Answers.safeParse({ ...business, domain_way: "own", domain: "akawo.ng" }).success).toBe(true);
    expect(Answers.safeParse({ ...business, domain_way: "buy", domain: "acme.com" }).success).toBe(true);
  });

  it("keeps a typed name as it will be used, and drops it when the owner decides later", () => {
    expect(cleanName("https://WWW.Akawo.ng/")).toBe("akawo.ng");
    expect(cleanName("akawo")).toBeNull();
    expect(cleanName("a b.com")).toBeNull();
    expect(cleanDraft({ domain_way: "own", domain: "HTTPS://www.Acme.com/home" })).toEqual({ domain_way: "own", domain: "acme.com" });
    expect(cleanDraft({ domain_way: "later", domain: "acme.com" })).toEqual({ domain_way: "later" });
    expect(domainSummary("buy", "acme.com")).toBe("acme.com (buying through Quarter)");
  });

  const order = (o: Partial<Order>): Order => ({ way: "own", state: "waiting", tries: 0, claimed_at: null, dns_at: null, app_dns_at: null, ...o });
  const facts = { live: true, paid: true, built: true, host: null, nowMs: Date.parse("2027-01-01T10:00:00Z") };
  it("does nothing with a domain name until the business is live and has paid for its own address", () => {
    expect(orderStep(order({}), { ...facts, live: false })).toEqual({ do: "wait" });
    expect(orderStep(order({}), { ...facts, paid: false })).toEqual({ do: "wait" });
    expect(orderStep(order({ way: "buy", state: "paid" }), { ...facts, live: false })).toEqual({ do: "wait" });
  });

  it("connects a name the business has, and never over one its owner already set", () => {
    expect(orderStep(order({}), facts)).toEqual({ do: "connect" });
    expect(orderStep(order({}), { ...facts, host: "other.com" })).toEqual({ do: "close" });
    expect(orderStep(order({ state: "connected" }), facts)).toEqual({ do: "wait" });
  });

  it("registers a bought name only once it is paid for, and only looks up an ask with no answer", () => {
    expect(orderStep(order({ way: "buy" }), facts)).toEqual({ do: "wait" });
    expect(orderStep(order({ way: "buy", state: "invoiced" }), facts)).toEqual({ do: "wait" });
    expect(orderStep(order({ way: "buy", state: "paid" }), facts)).toEqual({ do: "register" });
    expect(orderStep(order({ way: "buy", state: "registering", claimed_at: "2027-01-01T09:59:30Z" }), facts)).toEqual({ do: "wait" });
    expect(orderStep(order({ way: "buy", state: "registering", claimed_at: "2027-01-01T09:55:00Z" }), facts)).toEqual({ do: "lookup" });
    expect(orderStep(order({ way: "buy", state: "registered" }), facts)).toEqual({ do: "point" });
    expect(orderStep(order({ way: "buy", state: "problem" }), facts)).toEqual({ do: "wait" });
    expect(orderStep(order({ way: "buy", state: "registered", tries: MAX_TRIES }), facts)).toEqual({ do: "stuck" });
  });

  it("tells the owner where the name stands: to pay, on its way, records to add, or live", () => {
    expect(domainStage(order({}), { paid: false, host: null, hostLive: false })).toBe("fee");
    expect(domainStage(order({ way: "buy" }), { paid: true, host: null, hostLive: false })).toBe("pay");
    expect(domainStage(order({ way: "buy", state: "paid" }), { paid: true, host: null, hostLive: false })).toBe("registering");
    expect(domainStage(order({ state: "connected" }), { paid: true, host: "app.acme.com", hostLive: false })).toBe("records");
    expect(domainStage(order({ way: "buy", state: "connected" }), { paid: true, host: "app.acme.com", hostLive: false })).toBe("connecting");
    expect(domainStage(order({ state: "connected" }), { paid: true, host: "app.acme.com", hostLive: true })).toBe("live");
    expect(domainStage(null, { paid: true, host: "app.acme.com", hostLive: false })).toBe("records");
    expect(domainStage(null, { paid: true, host: null, hostLive: false })).toBeNull();
    expect(domainStage(order({ way: "buy", state: "problem" }), { paid: true, host: null, hostLive: false })).toBe("problem");
    expect(stageWords("pay", "acme.com", "$14.99", "$199.99").line).toBe("$14.99 for the first year. We register and connect it for you.");
  });

  it("invoices a bought name as its own line, and paying it promises only what follows", () => {
    expect(invoiceKind("name")).toBe("name");
    expect(invoiceLine("name", "14.99", "acme.com").title).toBe("Domain name: acme.com");
    expect(paidWords("name", "14.99", "Acme", false).title).toBe("Paid. Thank you.");
  });
});

