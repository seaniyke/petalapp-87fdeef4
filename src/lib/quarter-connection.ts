/** Presentation follows delivery evidence, never payment alone. */
export function connectionView(input: { status: string; usedKey: boolean; productState: string | null; productUrl: string | null }) {
  const built = input.productState === "ready" && Boolean(input.productUrl);
  // Connected means the product really called Quarter; an address saved for alerts is a setting, not a connection.
  const connected = input.usedKey;
  return { built, connected, showPrompt: !built && !connected, live: input.status === "active" };
}