import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Every call checks the platform role as the signed-in caller before privileged reads or reconciliation. */
export const quarterOwnerRequests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ page: z.number().int().min(1).max(10000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (admin !== true) return { ok: false as const, rows: [], total: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: rows, error, count } = await db.from("quarter_unmet_asks")
      .select("id,topic,surface,day,asks", { count: "exact" }).order("day", { ascending: false }).order("id")
      .range((data.page - 1) * 20, data.page * 20 - 1);
    return { ok: !error, rows: (rows ?? []) as { id: string; topic: string; surface: string; day: string; asks: number }[], total: count ?? 0 };
  });

export const quarterOwnerConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (admin !== true) return { ok: false as const, payouts: [], refunds: [], reviews: [] };
    const { adminConnect } = await import("@/server/rails/connect.server");
    const result = await adminConnect(new Request("https://usequarter.com/api/public/rails/v1/admin/connect"), "GET", ["admin", "connect"]);
    const body = await result.json() as { payouts?: OwnerMovement[]; refunds?: OwnerMovement[]; reviews?: OwnerReview[] };
    return { ok: result.ok, payouts: body.payouts ?? [], refunds: body.refunds ?? [], reviews: body.reviews ?? [] };
  });

export type OwnerMovement = { id: string; partner_id: string; amount: string; updated_at: string; destination: { account_number: string; account_name: string | null }; payment_id?: string };
export type OwnerReview = { id: string; partner_id: string; reason?: string; created_at: string; payment_id?: string };

export const quarterOwnerConnectResolve = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ kind: z.enum(["payouts", "refunds", "reviews"]), id: z.string().uuid(), status: z.enum(["successful", "failed"]).optional() })
    .refine((v) => v.kind === "reviews" || v.status !== undefined, "Check the bank result first").parse(d))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (admin !== true) return { ok: false, message: "This is for Quarter’s owner." };
    const { adminConnect } = await import("@/server/rails/connect.server");
    const result = await adminConnect(new Request("https://usequarter.com/api/public/rails/v1/admin/connect", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data.status ? { status: data.status } : {}),
    }), "PATCH", ["admin", "connect", data.kind, data.id]);
    return { ok: result.ok, message: result.ok ? "Saved. No payment was sent again." : "Nothing changed. Refresh and check the bank record again." };
  });
