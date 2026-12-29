import { z } from "zod";
const text = z.string().max(6000), required = text.min(1), optional = text.nullable();
export const ProductBrief = z.object({
  product_name: required, summary: required, problem: optional,
  product_type: z.enum(["digital_bank", "business_banking", "payments", "marketplace_payouts", "cards", "bills", "crypto", "community_finance", "payroll", "remittance", "savings", "lending", "other"]),
  audience: required, countries: z.array(required).min(1).max(30),
  features: z.array(z.object({ name: required, detail: required })).min(1).max(100),
  money_in: required, money_out: required, pricing: required, brand_direction: optional,
  existing_product: optional, launch_scope: required, later: z.array(text).max(100),
  success_measure: optional, target_launch: optional, open_questions: z.array(text).max(100),
});
export const ApprovedBrief = z.object({ schema: z.literal("custard.product_brief.v1"), brief_id: z.string().min(1).max(200), version: z.number().int().positive(), approved_at: z.string().datetime({ offset: true }), brief: ProductBrief });
export const VentureNotice = ApprovedBrief.extend({ event: z.literal("custard.venture.brief_approved"), sent_at: z.string().datetime({ offset: true }), workspace_id: z.string().uuid(), external_id: z.string().uuid(), workspace_name: text });
export type ApprovedProductBrief = z.infer<typeof ApprovedBrief>;
/** Aspirations are not new capabilities. Only the website story enters the existing, bounded product builder. */
export function buildBrief(b: ApprovedProductBrief): string {
  const p = b.brief;
  const excluded = new Set([...p.open_questions, ...p.later].map((s) => s.trim().toLowerCase()));
  return [`Product: ${p.product_name}`, `Summary: ${p.summary}`, `Audience: ${p.audience}`, `Countries: ${p.countries.join(", ")}`,
    `Requested features (website narrative only, not a promise of implementation): ${p.features.filter((f) => !excluded.has(f.name.trim().toLowerCase()) && !excluded.has(f.detail.trim().toLowerCase())).map((f) => `${f.name}: ${f.detail}`).join("; ")}`,
    `Money in: ${p.money_in}`, `Money out: ${p.money_out}`, `Pricing: ${p.pricing}`, `Launch scope: ${p.launch_scope}`, p.brand_direction ? `Brand direction: ${p.brand_direction}` : "",
    "Create only the supported marketing website connected to the existing Quarter financial app. Do not implement new financial services, interest, lending, order management or other unsupported features from this brief. Services remain the partner's explicit selection."].filter(Boolean).join("\n");
}
