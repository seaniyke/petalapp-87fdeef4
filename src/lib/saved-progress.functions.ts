import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { PLACE, PROGRESS_MAX_CHARS } from "./saved-progress";

const Place = z.string().regex(PLACE);

/** What this person left unfinished on one screen, or null. */
export const progressRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ place: Place }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase.from("quarter_saved_progress").select("data, updated_at").eq("user_id", context.userId).eq("place", data.place).maybeSingle();
    if (error) return { ok: false as const, kept: null };
    return { ok: true as const, kept: row ? { data: row.data as Json, at: Date.parse(row.updated_at) } : null };
  });

/** Keeps this person's unfinished work on one screen; `data: null` forgets it. */
export const progressKeep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ place: Place, data: z.record(z.string(), z.unknown()).nullable(), at: z.number().int().positive().optional() })
    .refine((v) => v.data === null || JSON.stringify(v.data).length <= PROGRESS_MAX_CHARS).parse(d))
  .handler(async ({ data, context }) => {
    const table = context.supabase.from("quarter_saved_progress");
    if (data.data === null) {
      const { error } = await table.delete().eq("user_id", context.userId).eq("place", data.place);
      return { ok: !error };
    }
    // The time is the moment it was typed (never ahead of now), so the newest copy wins when two devices disagree.
    const at = new Date(Math.min(data.at ?? Date.now(), Date.now())).toISOString();
    const { error } = await table.upsert({ user_id: context.userId, place: data.place, data: data.data as NonNullable<Json>, updated_at: at }, { onConflict: "user_id,place" });
    return { ok: !error };
  });
