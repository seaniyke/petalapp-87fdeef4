/**
 * What a visitor typed on Quarter's front page before signing up. It stays in their own browser, so the
 * conversation can carry on in their dashboard. Nothing is sent anywhere until they are signed in.
 */
const KEY = "quarter-idea";
/** An idea older than this is forgotten. */
export const IDEA_DAYS = 7;
export const IDEA_MAX = 600;
/** The fewest letters that say what to build: the front page and the dashboard ask for the same. */
export const IDEA_MIN = 12;

/** The idea in a saved value, or null when it is empty, broken or too old. */
export function freshIdea(raw: string | null, now: number): string | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof saved.text !== "string" || typeof saved.at !== "number") return null;
    if (now - saved.at > IDEA_DAYS * 86_400_000 || now < saved.at) return null;
    const text = saved.text.trim().slice(0, IDEA_MAX);
    return text.length > 1 ? text : null;
  } catch { return null; }
}

/** Keeps what the visitor typed. Typing nothing keeps nothing. */
export function keepIdea(text: string): void {
  const idea = text.trim().slice(0, IDEA_MAX);
  try {
    if (idea.length > 1) window.localStorage.setItem(KEY, JSON.stringify({ text: idea, at: Date.now() }));
  } catch { /* private browsing: they simply start again in the dashboard */ }
}

export function readIdea(): string | null {
  try { return freshIdea(window.localStorage.getItem(KEY), Date.now()); } catch { return null; }
}

export function clearIdea(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing kept */ }
}
