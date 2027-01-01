/**
 * What Quarter adds to a product built with its customers' own app at the moment it is handed to the build
 * server: its own helper file with the real address and its own in-app parts (whatever the builder did to those
 * files is replaced), the
 * rule that the finished pages may talk only to Quarter and the business's assistant, and a practice sign-in for
 * the check, so the signed-in screens are opened and measured like every other page.
 */
import { APP_PATH } from "@/lib/quarter-app-catalogue";
import { sealedFiles } from "./app-kit";
import { collectRoutes, type VerifyPlan } from "@/server/verify-plan.server";

type File = { path: string; content: string };
/** Signed-in screens the check opens. */
export const REVIEW_ROUTES = 8;

/** The addresses a built product's pages may call, as a browser is told them. Pictures, fonts and styles are not narrowed. */
export function pagePolicy(quarter: string): string {
  const q = new URL(quarter).origin;
  return [
    `connect-src 'self' ${q} https://custardai.dev https://*.custardai.dev https://cloudflareinsights.com https://*.cloudflareinsights.com`,
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
}

/** The signed-in screens of what was written, the app's first screen first. */
export function appRoutes(files: File[]): string[] {
  let found: string[] = [];
  try { found = collectRoutes(files as never).filter((r) => r === APP_PATH || r.startsWith(`${APP_PATH}/`)); } catch { found = []; }
  // A screen for one thing (`/app/groups/:id`) has no address the check can open by itself.
  const plain = found.filter((r) => !/[:*$]/.test(r) && r !== APP_PATH);
  return [APP_PATH, ...plain].slice(0, REVIEW_ROUTES);
}

export type AppDelivery = { /** Quarter's own files, as they ship. */ sealed: File[]; policy: string; verify: VerifyPlan | undefined };
/**
 * Everything the delivery of an app product needs, or null when the business's sealed address or the check's
 * sign-in could not be made: such a product is not handed over, so it is never put online unchecked.
 */
export async function appDelivery(sb: any, partnerId: string, files: File[], verify: VerifyPlan | undefined): Promise<AppDelivery | null> {
  const [bank, door] = await Promise.all([import("./bank.server"), import("./app-door.server")]);
  const site = await bank.siteById(sb, partnerId);
  const quarter = door.quarterOrigin();
  const sealed = site ? door.sealedAddress(site, quarter) : null;
  if (!site || !sealed) return null;
  const own = sealedFiles({ site: site.id, api: quarter });
  if (!verify) return { sealed: own, policy: pagePolicy(quarter), verify };
  const review = await door.reviewPass(sb, site);
  if (!review) return null;
  // The product has no sign-up form of its own to try: signing in is Quarter's own part, and the check is handed a
  // practice customer instead. Guessed journeys are left out too: one that pressed "Sign in" would be asking for an
  // emailed code from a machine's own address, which is never answered, and read as a broken app.
  const { auth: _none, flows: _guessed, ...rest } = verify;
  const routes = appRoutes(files);
  return { sealed: own, policy: pagePolicy(quarter), verify: { ...rest, door: { pass: review.pass, seconds: review.seconds, routes, check: `${quarter}/api/public/quarter/app/${site.id}/read` } } };
}
