/**
 * Quarter's service agreement, as pure rules shared by the page, the server and the PDF: who the two sides are,
 * the words they agree to, and what a signature must look like. No I/O.
 *
 * One agreement serves a registered company and a person with no company; only the lines that name the other
 * side differ (owner decision, 22 Dec 2026). The words name no provider and are written to be read once.
 * A signed agreement keeps its own copy of these words, so changing them here never changes what was signed.
 */
import { z } from "zod";
import { creditsForPurchase } from "./credit-units";
import { TOPUP_MIN_USD } from "./topup-limits";

/** The first credits a business buys before it goes live, and the smallest purchase: $20. */
export const FIRST_CREDITS = creditsForPurchase(TOPUP_MIN_USD);
export const AGREEMENT_VERSION = "2026.3";
export const QUARTER_PARTY = {
  company: "HashIT App Limited",
  trading: "Quarter",
  address: "56 Chime Avenue, New Haven, Enugu State, Nigeria",
  email: "hello@usequarter.com",
} as const;
/** Who signs for Quarter on every agreement (owner, 22 Dec 2026). No job title was given, so none is printed. */
export const QUARTER_SIGNER = { name: "Dr. Ike Madu", title: "For HashIT App Limited" } as const;

/**
 * What credits are used for, in the figures the agreement and the handover page print. They repeat Quarter's
 * price rules (a test keeps the two equal), so a price change here needs a new AGREEMENT_VERSION.
 */
export const CREDIT_USE = { app_day: "0.7", lookup_naira: "100", id_check: "7.5", assistant_free: 5 } as const;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
export const REG_NUMBER = /^[A-Za-z]{0,3}[\s-]?\d{4,10}$/;
/** The other side of the agreement: a registered company, or a person signing for themselves. */
export const Party = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("company"), legal_name: text(2, 120), reg_number: z.string().trim().regex(REG_NUMBER), address: text(8, 260), signer_name: text(3, 120), signer_title: text(2, 80) }),
  z.object({ kind: z.literal("individual"), legal_name: text(3, 120), address: text(8, 260) }),
]);
export type AgreementParty = z.infer<typeof Party>;
export type PartyKind = AgreementParty["kind"];
export type PartyDraft = { kind?: PartyKind; legal_name?: string; reg_number?: string; address?: string; signer_name?: string; signer_title?: string };

/** The name written under the signature, and in what role. */
export function signerOf(party: AgreementParty): { name: string; title: string } {
  return party.kind === "company" ? { name: party.signer_name, title: `${party.signer_title}, ${party.legal_name}` } : { name: party.legal_name, title: "Signing for themselves" };
}

/** The box a signature is drawn in. Every point is a whole number inside it. */
export const PAD = { width: 1000, height: 320 } as const;
const MIN_POINTS = 12, MAX_POINTS = 6000;
const Stroke = z.array(z.number().int().min(0).max(PAD.width)).min(4).max(4000).refine((s) => s.length % 2 === 0);
/**
 * A signature: the lines the person drew, or their name set in script when they chose to type it.
 * A drawn one must be a real mark, not a dot, and stays small enough to keep.
 */
export const Signature = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("drawn"), strokes: z.array(Stroke).min(1).max(200) }),
  z.object({ kind: z.literal("typed") }),
]).refine((s) => {
  if (s.kind !== "drawn") return true;
  const points = s.strokes.reduce((a, x) => a + x.length / 2, 0);
  return points >= MIN_POINTS && points <= MAX_POINTS && s.strokes.every((x) => x.every((v, i) => i % 2 === 0 || v <= PAD.height));
});
export type AgreementSignature = z.infer<typeof Signature>;

export type AgreementBody = {
  title: string;
  version: string;
  quarter: { name: string; lines: string[] };
  you: { name: string; lines: string[] };
  opening: string[];
  sections: { heading: string; clauses: string[] }[];
};

/** The whole agreement for one business, in the order it is read. */
export function agreementBody(party: AgreementParty): AgreementBody {
  const company = party.kind === "company";
  const name = party.legal_name;
  return {
    title: "Service Agreement",
    version: AGREEMENT_VERSION,
    quarter: { name: QUARTER_PARTY.company, lines: [`Trading as ${QUARTER_PARTY.trading}`, QUARTER_PARTY.address, QUARTER_PARTY.email] },
    you: { name, lines: company ? [`Registered company, ${party.reg_number.toUpperCase()}`, party.address] : ["An individual, signing for themselves", party.address] },
    opening: [
      `This agreement is between ${QUARTER_PARTY.company}, a company registered in Nigeria that trades as ${QUARTER_PARTY.trading}, of ${QUARTER_PARTY.address} ("Quarter", "we", "us"), and ${company ? `${name}, a company registered in Nigeria under number ${party.reg_number.toUpperCase()}, of ${party.address}` : `${name}, a person signing for themselves and not for a company, of ${party.address}`} ("you").`,
      "It starts on the day you sign it and stays in place until one of us ends it.",
    ],
    sections: [
      { heading: "What this agreement covers", clauses: [
        "Quarter gives you the software and the licensed financial services behind it, so you can offer money services to your own customers under your own name.",
        "That includes customer accounts and transfers, cards, bill payments, dollar and crypto services where you switch them on, identity checks, your dashboard and your customer support tools. You use only the parts you choose.",
        "We work with licensed banks and regulated partners in Nigeria to provide these services. You do not need a licence of your own to use them through Quarter.",
      ] },
      { heading: "What Quarter does", clauses: [
        "We run, host, secure and keep improving the system your customers use.",
        "We check the identity of every customer and decide what each customer may do at each level.",
        "We watch payments for fraud and unusual activity, and we act on what we find.",
        "We keep the banking, card and payment connections working, and we stay beside you for as long as this agreement runs.",
      ] },
      { heading: "What you do", clauses: [
        "You use Quarter only for lawful business in Nigeria, and never for fraud, money laundering or anything a regulator has banned.",
        "You are honest with your customers about your prices and about what you offer.",
        "You do not present yourself or Quarter as a bank, unless you hold that licence yourself.",
        "You look after your sign in details and you are responsible for the people you add to your team.",
        "You tell us quickly if you suspect abuse, or if a regulator or the police write to you about your service.",
        company ? `The person signing confirms that they are allowed to sign for ${name}.` : "You are signing as yourself, so you are personally responsible for what this agreement asks of you. If you register a company later, tell us and we will move this agreement to it.",
      ] },
      { heading: "Your customers' money", clauses: [
        "Money your customers hold belongs to them. It is kept with licensed banks. It is never yours and never Quarter's, and neither of us may use it.",
        "The protection the law gives to bank deposits applies to that money, to the extent the law provides.",
      ] },
      { heading: "Identity and compliance", clauses: [
        "Identity checks and compliance are Quarter's job. You help by sending customers through the checks and by never working around them.",
        "A customer's level, and what it unlocks, is decided from the checks they have passed. Neither of us can raise it by hand.",
        "We may hold a customer's account where the law or fraud prevention requires it. We will tell you why whenever the law lets us.",
      ] },
      { heading: "Prices and what you earn", clauses: [
        "Our price for each service is shown in your dashboard. You may add your own price on top where the dashboard lets you, and you keep all of what you add.",
        "Where we share a fee or a commission with you, your share is shown in your dashboard.",
        "What you earn is yours to cash out to your registered bank account.",
        "Anything you buy from Quarter, credits included, is invoiced and paid by bank transfer.",
        "We will email you before any of our prices change.",
      ] },
      { heading: "Credits", clauses: [
        "Your app runs on systems that Quarter pays for and looks after. Credits are how you pay for that, and for the checks and help we provide for you. You buy credits by bank transfer.",
        `You go live once your first ${FIRST_CREDITS} credits are paid for. They are yours to use, and ${FIRST_CREDITS} credits is the smallest amount you can buy.`,
        `Running your app uses ${CREDIT_USE.app_day} credits for each day your customers use it. A day when nobody signs in and no money moves costs nothing.`,
        `Looking up a customer's BVN or NIN uses ${CREDIT_USE.lookup_naira} naira worth of credits. A full check of an ID and a selfie uses ${CREDIT_USE.id_check} credits.`,
        `Your customer assistant is free for the first ${CREDIT_USE.assistant_free} times it helps a customer each month. After that it uses credits for the work it does.`,
        "Your customers' everyday banking, such as deposits, transfers, card payments and bills, never uses your credits.",
        "Credits are never taken from your customers' money. That money stays apart from anything you owe Quarter.",
        "Your dashboard shows every credit you use and what it was for. We tell you when your credits run low. If they run out, your customers are not cut off, and what you owe comes out of the next credits you buy.",
      ] },
      { heading: "How well the service runs", clauses: [
        "We keep the service working for at least 96% of every month, not counting planned maintenance.",
        "Anything that stops your customers moving money is urgent to us, and we work on it until it is fixed. You can reach us from your dashboard at any time.",
        "Time when the service is down is not paid for in money or in credits.",
      ] },
      { heading: "Customer information", clauses: [
        "We both follow the Nigeria Data Protection Act 2023.",
        "Quarter keeps and protects your customers' records. You see what you need to run and grow your service.",
        "Neither of us sells customer information or uses it for anything outside this service.",
      ] },
      { heading: "Who owns what", clauses: [
        "Quarter owns the system and everything behind it.",
        "You own your name, your logo and your brand.",
      ] },
      { heading: "Keeping things private", clauses: [
        "Each of us keeps the other's private business information to itself, during this agreement and after it ends.",
      ] },
      { heading: "Pausing the service", clauses: [
        "We pause a service only when the law, a regulator, a banking partner or fraud prevention requires it, or when an invoice stays unpaid.",
        "A pause is kept as small as the reason for it, and we tell you about it.",
      ] },
      { heading: "Ending this agreement", clauses: [
        "Either of us may end this agreement by giving the other 30 days' notice in writing. An email counts.",
        "Your customers keep access to their money. Their accounts are not closed just because this agreement ends, as far as the law allows.",
        "We help you move your customers' records where the law allows it, once anything owed between us is settled.",
        "You keep your brand and the app that carries it. The systems behind it stay with Quarter.",
      ] },
      { heading: "If something goes wrong", clauses: [
        "Neither of us is responsible to the other for indirect losses, except where there has been fraud, gross negligence or deliberate wrongdoing.",
        "Each of us covers the other for losses caused by breaking the law or breaking this agreement.",
        "Neither of us is at fault for a failure caused by something outside our control, such as a national outage, a strike, a disaster or an order of government.",
      ] },
      { heading: "Law and disagreements", clauses: [
        "This agreement follows the laws of the Federal Republic of Nigeria.",
        "If we disagree, we talk first. If talking does not settle it, the matter goes to arbitration in Nigeria.",
      ] },
      { heading: "Signing", clauses: [
        "This agreement is signed on screen. A signature made that way counts the same as one made in ink, and no witness is needed.",
        "The time of signing and where it was signed from are kept with the agreement.",
        "This is the whole agreement between us. It changes only when both of us agree in writing.",
      ] },
    ],
  };
}

/** What has to be filled in before the agreement can be signed, in the words the page shows. */
export function partyGaps(draft: PartyDraft): string | null {
  if (draft.kind !== "company" && draft.kind !== "individual") return "Choose whether you are signing for a company or for yourself.";
  const parsed = Party.safeParse(draft);
  if (parsed.success) return null;
  const field = String(parsed.error.issues[0]?.path[0] ?? "");
  const company = draft.kind === "company";
  return field === "legal_name" ? (company ? "Add your company's registered name." : "Add your full legal name.")
    : field === "reg_number" ? "That doesn't look like a CAC number. Try RC 1234567."
    : field === "address" ? (company ? "Add your company's full address." : "Add your full home address.")
    : field === "signer_name" ? "Add the full name of the person signing."
    : field === "signer_title" ? "Add the signer's role, such as Director."
    : "Check the details above.";
}

export const agreementFile = (number: string) => `Quarter-Agreement-${number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
