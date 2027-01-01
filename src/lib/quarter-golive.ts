/**
 * Going live, as pure rules shared by the page and the server: what a business tells Quarter in its application,
 * where a review stands, and what approval leads to. No I/O.
 *
 * A business builds and tests without paying. "Go live" opens the application; Quarter reviews it within
 * REVIEW_HOURS while the business keeps testing. On approval a ready-made bank goes live free, and a built
 * product gets an invoice and goes live the moment it is paid (owner decisions, 22 Dec 2026).
 */
import { isProductPrice } from "./quarter-product-price";
import { z } from "zod";
import { missingDocs } from "./quarter-documents";
import { cleanName, domainAnswered, domainWay, DOMAIN_WAYS, type DomainWay } from "./quarter-domain";

/** The longest a review takes, as every screen and email promises it. */
export const REVIEW_HOURS = 48;

export const STATUSES = ["draft", "submitted", "changes", "approved", "declined"] as const;
export type GoLiveStatus = (typeof STATUSES)[number];

export const CUSTOMER_BANDS = ["under_100", "100_1000", "1000_10000", "over_10000"] as const;
export type CustomerBand = (typeof CUSTOMER_BANDS)[number];
export const BAND_WORDS: Record<CustomerBand, string> = { under_100: "Under 100", "100_1000": "100 to 1,000", "1000_10000": "1,000 to 10,000", over_10000: "More than 10,000" };

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
export const PARTIES = ["company", "individual"] as const;
export type ApplicantKind = (typeof PARTIES)[number];
/** Every answer on its own. Which ones a business must give depends on whether it is a company or a person. */
const Fields = z.object({
  party: z.enum(PARTIES),
  legal_name: text(2, 120),
  reg_number: z.string().trim().regex(/^[A-Za-z]{0,3}[\s-]?\d{4,10}$/),
  about: text(10, 600),
  address_line: text(3, 160),
  city: text(2, 80),
  state: text(2, 80),
  director_name: text(3, 120),
  phone: z.string().trim().regex(/^\+?\d[\d\s]{7,16}$/),
  customers: z.enum(CUSTOMER_BANDS),
  website: z.string().trim().max(200).optional(),
  /** The domain name to go live on: one the business has, one to buy through Quarter, or none yet. */
  domain_way: z.enum(DOMAIN_WAYS),
  domain: z.string().trim().max(253).optional(),
  confirmed: z.literal(true),
});
/**
 * A full application, as it must be to send. A person with no company gives no CAC number and no director:
 * they are the one applying (owner decision, 22 Dec 2026).
 */
export const Answers = z.discriminatedUnion("party", [
  Fields.extend({ party: z.literal("company") }),
  Fields.omit({ reg_number: true, director_name: true }).extend({ party: z.literal("individual") }),
]).refine((a) => domainAnswered(a.domain_way, a.domain), { path: ["domain"], message: "Choose a domain name, or decide later." });
export type GoLiveAnswers = z.infer<typeof Answers>;
export type AnswerKey = keyof z.infer<typeof Fields>;
export type Draft = Partial<Record<Exclude<AnswerKey, "confirmed" | "party" | "domain_way">, string>> & { party?: ApplicantKind; confirmed?: boolean; domain_way?: DomainWay };

const KEYS = ["legal_name", "reg_number", "about", "address_line", "city", "state", "director_name", "phone", "customers", "website"] as const;
/** What was typed so far, kept as it is: only known answers, trimmed to a safe length. Nothing is judged yet. */
export function cleanDraft(input: unknown): Draft {
  const from = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const out: Draft = {};
  for (const key of KEYS) {
    const value = from[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 600);
  }
  if (from["party"] === "company" || from["party"] === "individual") out.party = from["party"];
  // What an individual does not give is dropped, so a switch from company leaves nothing behind.
  if (out.party === "individual") { delete out.reg_number; delete out.director_name; }
  // The domain name is kept as it will be used, and only with the way that needs one.
  const way = domainWay(from["domain_way"]), name = cleanName(from["domain"]);
  if (way) out.domain_way = way;
  if (name && way !== "later") out.domain = name;
  if (from["confirmed"] === true) out.confirmed = true;
  return out;
}

type Question = { id: "party" | "name" | "number" | "about" | "place" | "person" | "customers" | "website" | "documents" | "domain"; keys: ReadonlyArray<Exclude<AnswerKey, "confirmed">> };
const ALL: ReadonlyArray<Question> = [
  { id: "party", keys: ["party"] },
  { id: "name", keys: ["legal_name"] },
  { id: "number", keys: ["reg_number"] },
  { id: "about", keys: ["about"] },
  { id: "place", keys: ["address_line", "city", "state"] },
  { id: "person", keys: ["director_name", "phone"] },
  { id: "customers", keys: ["customers"] },
  { id: "website", keys: ["website"] },
  // A company's CAC papers: files, not typed answers, so there is nothing here to parse.
  { id: "documents", keys: [] },
  // The second step: the domain name to go live on, judged by `domainAnswered`.
  { id: "domain", keys: [] },
];
export type QuestionId = Question["id"];
/** The questions, in the order they are asked. A person with no company is not asked for a CAC number, a director or documents. */
export function questionsFor(party: ApplicantKind | undefined): ReadonlyArray<Question> {
  if (party !== "individual") return ALL;
  return ALL.filter((q) => q.id !== "number" && q.id !== "documents").map((q) => (q.id === "person" ? { id: q.id, keys: ["phone"] as const } : q));
}

/** Whether one question is answered well enough to move on. `docs` is the kinds of document already uploaded. */
export function answered(id: QuestionId, draft: Draft, docs: ReadonlyArray<string> = []): boolean {
  const q = questionsFor(draft.party).find((x) => x.id === id);
  if (!q) return false;
  if (q.id === "documents") return missingDocs(draft.party, draft.reg_number, docs).length === 0;
  if (q.id === "domain") return domainAnswered(draft.domain_way, draft.domain);
  return q.keys.every((key) => Fields.shape[key].safeParse(draft[key]).success);
}

/** The first answer of a question that still needs attention, so the page can lead the person straight to it. */
export function openKey(id: QuestionId, draft: Draft): string | null {
  const q = questionsFor(draft.party).find((x) => x.id === id);
  return q?.keys.find((key) => !Fields.shape[key].safeParse(draft[key]).success) ?? null;
}

/** Going live is two steps: the business itself, then its domain name. */
export const STEPS = ["business", "domain"] as const;
export type Step = (typeof STEPS)[number];
/** A business adding Quarter to its own product keeps its own address: it is asked about the business only. */
export const asksDomain = (path: string): boolean => path !== "embed";
export const stepOf = (id: QuestionId): Step => (id === "domain" ? "domain" : "business");

/** The first question still to answer, or null when the application is ready to send. */
export function firstOpen(draft: Draft, docs: ReadonlyArray<string> = []): QuestionId | null {
  return questionsFor(draft.party).find((q) => !answered(q.id, draft, docs))?.id ?? null;
}

/**
 * What approving a business leads to. A business with no built product signs and goes live once its first credits are paid (`free` here means no launch invoice); a built product that is ready and not
 * yet paid is invoiced at its own price; one still being built cannot be approved yet.
 */
export function approvalOutcome(product: { state?: unknown; price_usd?: unknown; paid_at?: unknown } | null | undefined): { kind: "free" } | { kind: "invoice"; amount: string } | { kind: "wait" } {
  if (!product || (typeof product.paid_at === "string" && product.paid_at)) return { kind: "free" };
  return product.state === "ready" && isProductPrice(product.price_usd) ? { kind: "invoice", amount: product.price_usd } : { kind: "wait" };
}
