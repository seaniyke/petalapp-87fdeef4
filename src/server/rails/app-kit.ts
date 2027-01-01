/**
 * The files of a built product that are Quarter's and not the builder's: the helper (`src/lib/quarter.ts`, the
 * only code that talks to Quarter) and Quarter's own in-app parts (`src/components/quarter/index.tsx`: signing
 * in, opening an account, the PIN, approving a change and the identity check). They are written as given on
 * every turn and again at delivery, so nothing the builder did to them is ever shipped, and they are never read
 * as the builder's own work by the checks.
 *
 * The parts are kept as a text file beside this one, because they are a built product's code, not this app's:
 * they import the product's own `@/lib/quarter` and are drawn only with its theme's tokens.
 */
import { HELPER_PATH, KIT_PATH, helperSource } from "@/lib/quarter-app-catalogue";
import PARTS from "./app-kit/quarter.tsx.txt?raw";

export type SealedFile = { path: string; content: string };

/** Quarter's own in-app parts, as they ship. */
export const kitSource = (): string => PARTS;

/** Both sealed files for one business. `api` is empty while the product is being written: the address is written in at delivery. */
export function sealedFiles(cfg: { site: string; api: string }): SealedFile[] {
  return [{ path: HELPER_PATH, content: helperSource(cfg) }, { path: KIT_PATH, content: kitSource() }];
}
