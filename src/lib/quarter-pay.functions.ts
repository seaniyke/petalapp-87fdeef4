import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * The public pay page of a payment link. Nobody signs in here: a visitor can read a link's title and amount,
 * ask where to send the money, and ask whether it has arrived. Nothing else about the business is returned.
 */
const Slug = z.string().regex(/^[a-z0-9]{12}$/);

export const payLink = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ slug: Slug }).parse(d))
  .handler(async ({ data }) => {
    const { payPage } = await import("@/server/rails/connect.server");
    return { link: await payPage(data.slug) };
  });

export const payBegin = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({
    slug: Slug, attempt: z.string().regex(/^[A-Za-z0-9-]{16,64}$/), amount: z.string().max(20).optional(),
    payer: z.object({ name: z.string().max(80).optional(), email: z.string().max(200).optional() }).optional(),
  }).parse(d))
  .handler(async ({ data }) => {
    const { payStart } = await import("@/server/rails/connect.server");
    const payer = { ...(data.payer?.name?.trim() ? { name: data.payer.name.trim() } : {}), ...(data.payer?.email?.trim() ? { email: data.payer.email.trim() } : {}) };
    const out = await payStart(data.slug, { amount: data.amount, attempt: data.attempt, payer });
    return out.payment ? { ok: true as const, payment: out.payment } : { ok: false as const, message: String(out.error ?? "We could not open a payment just now. Nothing was taken.") };
  });

export const payCheck = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ slug: Slug, payment: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { payStatus } = await import("@/server/rails/connect.server");
    const out = await payStatus(data.slug, data.payment);
    return out ? { ok: true as const, ...out } : { ok: false as const };
  });
