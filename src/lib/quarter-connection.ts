/** Presentation follows delivery evidence, never payment alone. */
export function connectionView(input: { status: string; usedKey: boolean; webhook: boolean; productState: string | null; productUrl: string | null }) {
  const built = input.productState === "ready" && Boolean(input.productUrl);
  const connected = input.usedKey && input.webhook;
  return { built, connected, showPrompt: !built && !connected, live: input.status === "active" };
}