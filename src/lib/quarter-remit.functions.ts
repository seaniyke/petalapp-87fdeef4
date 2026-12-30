import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * The public page of a money-from-abroad link. Nobody signs in here: a sender can read who they are paying,
 * where to send the dollars, and whether they have arrived. Nothing else about the business or the person is returned.
 */
const Id = z.string().max(64);

export const remitPage = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ id: Id }).parse(d))
  .handler(async ({ data }) => {
    const { senderPage } = await import("@/server/rails/remit.server");
    return { page: await senderPage(data.id, false) };
  });

export const remitCheck = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ id: Id }).parse(d))
  .handler(async ({ data }) => {
    const { senderPage } = await import("@/server/rails/remit.server");
    return { page: await senderPage(data.id, true) };
  });
