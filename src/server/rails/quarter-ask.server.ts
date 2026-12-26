/** Answers one front-page question. Counted against the visitor's and the day's allowance before the model is asked. */
import { ASK_PER_DAY, ASK_PER_VISITOR, askSetup, readAnswer, visitorBucket, type AskAnswer, type AskInput } from "./quarter-ask";

const BUSY = "Lots of people are asking right now. Try again in a little while, or open your dashboard to look around.";

export async function askQuarter(sb: any, ip: string | null | undefined, input: AskInput): Promise<AskAnswer> {
  try {
    const { data: mine, error: e1 } = await sb.rpc("quarter_ask_bump", { p_bucket: await visitorBucket(ip), p_max: ASK_PER_VISITOR });
    if (e1) throw new Error("counter");
    if (mine !== true) return { ok: false, message: "That's a lot of questions for one day. Create your account to keep exploring, it only takes a minute." };
    const { data: all, error: e2 } = await sb.rpc("quarter_ask_bump", { p_bucket: "all", p_max: ASK_PER_DAY });
    if (e2) throw new Error("counter");
    if (all !== true) return { ok: false, message: BUSY };

    const setup = askSetup(input.surface);
    const { streamResponse } = await import("@lovable.dev/ai-gateway");
    const stream = await streamResponse({
      model: "openai/gpt-6.1-sol",
      instructions: setup.rules,
      input: input.messages.map((m) => ({ role: m.role, content: m.content })),
      reasoning: { effort: "low" },
      text: { format: { type: "json_schema", name: "quarter_answer", schema: setup.schema, strict: true } },
    });
    let out = "";
    for await (const ev of stream) { if (ev.type === "response.output_text.delta") out += ev.delta; }
    const answer = readAnswer(out, input.surface);
    // Something asked for that Quarter does not offer is noted by its topic only, and never holds up the answer.
    if (answer?.unmet) { try { await sb.rpc("quarter_note_unmet", { p_surface: input.surface, p_topic: answer.unmet }); } catch { /* a note, not a duty */ } }
    return answer ? { ok: true, reply: answer.reply, go: answer.go } : { ok: false, message: "I couldn't answer that one. Try asking it another way." };
  } catch (e) {
    console.error("[quarter-ask]", e instanceof Error ? e.name : "error");
    return { ok: false, message: "I can't answer right now. Everything on this page still works, and your dashboard is one tap away." };
  }
}
