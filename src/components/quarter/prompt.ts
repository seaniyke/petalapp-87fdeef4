import { PARTS, PART_WORDS, programOf, serviceAddress, type Part } from "@/lib/quarter-plan";

/** The AI coding tools the prompt is written for, in the order they are named everywhere. */
export const AI_TOOLS = ["Claude Code", "Cursor", "Lovable", "Bolt", "Windsurf"] as const;
export const toolList = () => `${AI_TOOLS.slice(0, -1).join(", ")} or ${AI_TOOLS[AI_TOOLS.length - 1] ?? ""}`;

type Mine = { name: string; bank: string; color?: string | null; parts?: Part[] | null; live?: boolean; float?: boolean; api?: string };

/** One connection prompt, derived from the business's saved parts. Never includes a key. */
export function quarterPrompt(mine?: Mine): string {
  const parts = mine?.parts ?? null;
  const program = programOf(parts);
  const standalone = program === "cards" || program === "wallet";
  const entry = program === "cards" ? "Cards" : program === "wallet" ? "Wallet" : "Banking";
  const where = mine ? serviceAddress(mine.bank, parts) : "my Quarter service link";
  const on = parts ?? [...PARTS];
  const intro = mine ? `Add ${mine.name} ${standalone ? entry.toLowerCase() + " services" : "banking"} to my existing product with Quarter.\n\nMy service link is ${where}. It carries my name and colour. ${mine.live === false ? "My business is in test mode. Real customers and money require Quarter approval." : "Read my business status before claiming that real money is available."}`
    : "Add the Quarter services I selected to my existing product. First ask me to copy my service link and selected services from Connect in my Quarter dashboard. Do not assume I want the full bank.";
  const services = program === "cards" ? "Offer naira cards only, with Verve and AfriGo selection, a live balance, secure details and freeze controls. Do not add crypto, dollar accounts or bills."
    : program === "wallet" ? "Offer stablecoin receiving, holding, checkout and cash-out to naira. Do not add cards, dollar accounts or bills. Identity checks and payment security are still required."
      : `Include only my selected services: ${on.map((p) => PART_WORDS[p].name).join(", ")}, alongside accounts, transfers, bills and identity checks.`;
  const api = mine?.api ?? "the API base shown in Connect";
  const direct = program === "cards" ? `If I need native card screens instead of the hosted page, integrate on MY server with ${api}: POST /customers/{id}/cardholder, POST /customers/{id}/cards (brand Verve or AfriGo, idempotency_key), GET /customers/{id}/cards, GET /cards/{id}, GET /cards/{id}/token and PATCH /cards/{id}. Read the current schema before sending each call. Show card.balance as a two-decimal string or an unavailable state, never a guessed zero. Hide Add money for funding=account. For funding=float, use POST /cards/{id}/topup with amount and idempotency_key; company float funding must be approved by Quarter first. Keep each request's original idempotency key on retry. Never put PINs or full card details in logs.`
    : program === "wallet" ? `For checkout in my own app, integrate on MY server with ${api}: POST /customers/{id}/crypto/activate, GET /customers/{id}/wallets/{coin}/address?network=NETWORK, POST /crypto/checkouts, GET /crypto/checkouts/{id}, and the customer's crypto buy/sell and orders/sales routes. Read the current schema before sending each call. A checkout requires customer_id, coin, network and idempotency_key; reference and metadata associate it with my order, settle=hold retains coins and settle=ngn requests naira settlement. Show the returned address and network together. Confirm payment from Quarter's status or signed alerts, never a screenshot or a browser claim. A pending cash-out stays being processed; keep the original reference and never resend a money movement.` : "";
  return `${intro}\n\n${services}\n\nWhat to build\n1. Add a ${entry} entry where it fits my navigation, styled like the rest of my product${mine?.color ? ` (my colour is ${mine.color})` : ""}.\n2. On the web, open ${where} from that entry. In a phone app, show it in a full-screen web view that keeps cookies and storage. Do not embed PIN entry in another website's iframe.\n3. Keep my existing design and sign-in exactly as they are. Do not replace my app or require a new website.\n\n${direct}\n\nCustomer identity, ownership, business approval and payment security stay with Quarter. ${mine?.float ? "This card program uses a company float, funded only through Quarter's collection flow." : program === "cards" ? "Confirm customer-account or approved company-float funding with Quarter. Selecting Cards is not float approval." : ""}\n\nNever invent endpoints, bypass checks or expose a Quarter key in browser or app code. Use the returned funding type and confirmed status as the truth. If I ask to skip sign-in for customers I already know, create the session on my server with my Quarter key and give only the short-lived session link to that customer's screen.`;
}
