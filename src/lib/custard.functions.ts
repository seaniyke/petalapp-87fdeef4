import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

/** Whether Custard AI lets this assistant's chat appear on the address the visitor is on. Public: it reveals nothing private. */
export const assistantAllowedHere = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ agent: z.string().uuid() }).parse(d))
  .handler(async ({ data }): Promise<{ allowed: boolean }> => {
    // The page's own address: browsers send it with the call; the page it came from is the fallback.
    const h = getRequest().headers;
    let origin = h.get("origin") ?? "";
    if (!origin || origin === "null") { try { origin = new URL(h.get("referer") ?? "").origin; } catch { origin = ""; } }
    const { assistantMayShow } = await import("@/server/rails/custard.server");
    return { allowed: await assistantMayShow(data.agent, origin) };
  });
