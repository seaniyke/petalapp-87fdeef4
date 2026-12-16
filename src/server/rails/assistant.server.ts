/**
 * The built-in assistant on a hosted page. It answers from the customer's own figures and can PREPARE a payment
 * (fill in the form); it never sends one. The customer still reviews the details and types their PIN.
 *
 * Only what the page already shows the customer goes to the model: first name, balance, level and limits, recent
 * activity lines, card types and the page's own advice. Account, phone and card numbers, ids and emails never do:
 * `assistant.ts` swaps them for stand-ins on the way out and back on the way in.
 */
import { ASSISTANT_QUESTIONS_PER_SESSION } from "./bank";
import { Question, RULES, SCHEMA, modelInput, resolveAction, restore, type AssistantAnswer } from "./assistant";
import { hostedPage } from "./hosted.server";
import { publicLadder } from "./levels";
import { levelRules } from "./levels.server";
import { liveSession, type VerificationDeps } from "./verification.server";

/** One question, one answer. Counted against the sign-in's allowance before the model is asked. */
export async function askAssistant(sb: any, token: string, text: string, forward: VerificationDeps["forward"]): Promise<AssistantAnswer> {
  const q = Question.safeParse(text);
  if (!q.success) return { ok: false, message: "Type a question or what you'd like to do." };
  const s = await liveSession(token, sb);
  if (!s) return { ok: false, message: "This page has expired. Open it again." };
  const page = await hostedPage(token, sb, forward);
  if (page.kind !== "wallet" || !page.wallet.assistant) return { ok: false, message: "The assistant isn't available on this page." };
  const { data: may } = await sb.rpc("rails_assistant_use", { p_session: s.id, p_max: ASSISTANT_QUESTIONS_PER_SESSION });
  if (may !== true) return { ok: false, message: "You've asked a lot in this visit. Sign in again to carry on." };
  try {
    // Long numbers and emails never leave: the model sees stand-ins and this side puts the real ones back.
    const sent = modelInput(page.wallet, publicLadder(await levelRules(sb)), q.data);
    const { streamResponse } = await import("@lovable.dev/ai-gateway");
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      instructions: RULES,
      input: [{ role: "user", content: sent.input }],
      text: { format: { type: "json_schema", name: "assistant_answer", schema: SCHEMA, strict: true } },
    });
    let out = "";
    for await (const ev of stream) { if (ev.type === "response.output_text.delta") out += ev.delta; }
    const raw = JSON.parse(out) as { reply?: unknown; action?: unknown };
    const said = typeof raw.reply === "string" ? raw.reply.trim().slice(0, 600) : "";
    if (!said) return { ok: false, message: "The assistant couldn't answer that. Try asking another way." };
    const reply = restore(said, sent.refs);
    const a = resolveAction(raw.action, sent.refs);
    // The page only offers what this visit may actually do.
    const allowed = a && ((a.type === "send_money" || a.type === "buy_airtime" || a.type === "set_pin") ? page.wallet.payments !== null : true);
    return { ok: true, reply, action: allowed ? a : null };
  } catch (e) {
    console.error("[quarter-assistant]", e instanceof Error ? e.name : "error");
    return { ok: false, message: "The assistant isn't answering right now. You can still use the buttons above." };
  }
}
