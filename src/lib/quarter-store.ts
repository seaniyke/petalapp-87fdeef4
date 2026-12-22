import { z } from "zod";
export const StoreDetails = z.object({
  platform: z.enum(["ios", "android"]),
  app_name: z.string().trim().min(1).max(30),
  description: z.string().trim().max(4000),
  support_email: z.union([z.literal(""), z.string().trim().email().max(254)]),
  privacy_url: z.union([z.literal(""), z.string().trim().url().max(500).refine((v) => v.startsWith("https://"), "Use an https address")]),
  account_ready: z.boolean(),
});
export type StoreInput = z.infer<typeof StoreDetails>;
export function storeNext(d: StoreInput, delivered: boolean) {
  if (!d.account_ready) return "account";
  if (!d.description || !d.support_email || !d.privacy_url) return "details";
  return delivered ? "review" : "package";
}
