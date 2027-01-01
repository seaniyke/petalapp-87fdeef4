/**
 * The files of a Quarter-built product that are Quarter's and not the builder's: `src/lib/quarter.ts`, the only
 * way its customer app reaches Quarter, and `src/components/quarter/index.tsx`, Quarter's own in-app parts for
 * signing in, the PIN and approvals. The builder is given them so its imports and types resolve; the address
 * inside is written when the product goes online (`postBuildToRailway`), where the files are replaced again, so
 * nothing the builder did to them is ever shipped.
 *
 * Runs on the build server too, where only the project's own `quarter_products` row can be read.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sealedFiles, type SealedFile } from "@/server/rails/app-kit";

export type { SealedFile };

/** The sealed files of a project, or null when it is not a Quarter product built with its own customer app. */
export async function quarterAppKit(projectId: string): Promise<SealedFile[] | null> {
  try {
    const { data, error } = await supabaseAdmin.from("quarter_products").select("partner_id, app").eq("project_id", projectId).maybeSingle();
    if (error || !data || data.app !== true || typeof data.partner_id !== "string") return null;
    return sealedFiles({ site: data.partner_id, api: "" });
  } catch {
    return null;
  }
}
