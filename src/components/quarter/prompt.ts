/** The AI coding tools the prompt is written for, in the order they are named everywhere. */
export const AI_TOOLS = ["Claude Code", "Cursor", "Lovable", "Bolt", "Windsurf"] as const;
export const toolList = () => `${AI_TOOLS.slice(0, -1).join(", ")} or ${AI_TOOLS[AI_TOOLS.length - 1] ?? ""}`;

/**
 * The one prompt a business pastes into its AI coding tool. With no details it asks for the bank address first
 * (front page); with them it is ready to paste as it is (dashboard). It never carries a key.
 */
export function quarterPrompt(mine?: { name: string; bank: string; color?: string | null }): string {
  const intro = mine
    ? `Add ${mine.name} banking to my product with Quarter.\n\nMy bank is already running at ${mine.bank}. It carries my name and colour.`
    : "Add Quarter banking to my product.\n\nFirst ask me for my bank address. I copy it from the Connect screen of my Quarter dashboard. That address is my whole bank, under my name and colour.";
  const where = mine ? mine.bank : "my bank address";
  return `${intro} It includes accounts, transfers, naira and dollar cards, crypto buying and sending, bills, dollar accounts and a helper my customers talk or type to.

What to build
1. Add a Banking entry where it fits my navigation, styled like the rest of my product${mine?.color ? ` (my colour is ${mine.color})` : ""}.
2. On the web, open ${where} from that entry. In a phone app, show it in a full-screen web view that keeps cookies and storage, so customers stay signed in.
3. Keep my existing design and sign-in exactly as they are.

Do not build a banking backend, invent endpoints or collect card or account details yourself. Everything happens on that address.

Only if I ask for customers who are already signed in to my product to skip the bank's sign-in: ask me for a Quarter key, create the session on my server and never put the key in browser or app code.`;
}
