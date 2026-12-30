/**
 * Unfinished work a signed-in person has on a screen: what they chose or typed but have not submitted yet. It is
 * kept against their account as they go (and mirrored in their browser), so the screen comes back as they left it
 * after a reload, a new sign-in or on another device. Never put a password, card detail, PIN or code in here.
 */
import { START_PATHS, isStartPath, type StartPath } from "./quarter-plan";
import { IDEA_MAX } from "./quarter-idea";

/** A screen's name. One business's screen ends with its id, e.g. `studio-idea:<business id>`. */
export const PLACE = /^[a-z0-9][a-z0-9:_-]{1,79}$/;
/** The most one screen may keep, as JSON text. */
export const PROGRESS_MAX_CHARS = 12_000;
/** How long after the last change the account copy is written. */
export const PROGRESS_SAVE_MS = 500;

export type Kept<T> = { data: T; at: number };

/** Of the browser's copy and the account's copy, the one changed last; the account's when they tie. */
export function latest<T>(local: Kept<T> | null, account: Kept<T> | null): Kept<T> | null {
  if (!local) return account;
  if (!account) return local;
  return local.at > account.at ? local : account;
}

/** The browser's copy as it was stored, or null when it is missing or broken. */
export function readKept(raw: string | null): Kept<unknown> | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { data?: unknown; at?: unknown };
    return typeof v.at === "number" && v.data !== undefined && v.data !== null ? { data: v.data, at: v.at } : null;
  } catch { return null; }
}

/** The setup screen a new account sees before it has a business. */
export type SetupProgress = { path: StartPath; picked: boolean; open: StartPath | ""; name: string; marketing: boolean; idea: string };
export const SETUP_PLACE = "setup";
export const SETUP_START: SetupProgress = { path: "launch", picked: false, open: "", name: "", marketing: false, idea: "" };

export function cleanSetup(raw: unknown): SetupProgress | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const path = v["path"];
  if (!isStartPath(path)) return null;
  const open = v["open"];
  return {
    path, picked: v["picked"] === true,
    open: isStartPath(open) && (START_PATHS as readonly string[]).includes(open) ? open : "",
    name: typeof v["name"] === "string" ? v["name"].slice(0, 120) : "",
    marketing: v["marketing"] === true,
    idea: typeof v["idea"] === "string" ? v["idea"].slice(0, IDEA_MAX) : "",
  };
}
/** Nothing chosen or typed yet: there is nothing worth keeping. */
export const setupUntouched = (v: SetupProgress): boolean => !v.picked && !v.name.trim() && !v.marketing && !v.idea.trim();

/** Words typed into a box and not sent yet. */
export type TextProgress = { text: string };
export function cleanText(raw: unknown): TextProgress | null {
  const text = raw && typeof raw === "object" ? (raw as Record<string, unknown>)["text"] : null;
  return typeof text === "string" && text.trim() ? { text: text.slice(0, 4000) } : null;
}
export const textUntouched = (v: TextProgress): boolean => !v.text.trim();
