/**
 * The one file of a Quarter-built product that is Quarter's and not the builder's: `src/lib/quarter.ts`, the only
 * way its customer app reaches Quarter. The builder is given it so its imports and types resolve; the addresses
 * inside are written when the product goes online (`postBuildToRailway`), where the file is replaced again, so
 * nothing the builder did to it is ever shipped.
 *
 * Runs on the build server too, where only the project's own `quarter_products` row can be read.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { HELPER_PATH, helperSource } from "@/lib/quarter-app-catalogue";

export type SealedFile = { path: string; content: string };

/** The sealed files of a project, or null when it is not a Quarter product built with its own customer app. */
export async function quarterAppKit(projectId: string): Promise<SealedFile[] | null> {
  try {
    const { data, error } = await supabaseAdmin.from("quarter_products").select("partner_id, app").eq("project_id", projectId).maybeSingle();
    if (error || !data || data.app !== true || typeof data.partner_id !== "string") return null;
    return [{ path: HELPER_PATH, content: helperSource({ site: data.partner_id, api: "", sealed: "" }) }];
  } catch {
    return null;
  }
}
