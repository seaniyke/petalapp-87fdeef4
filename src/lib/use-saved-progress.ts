import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import { progressKeep, progressRead } from "./saved-progress.functions";
import { PROGRESS_SAVE_MS, latest, readKept, type Kept } from "./saved-progress";

/**
 * State for an unfinished screen that survives a reload, a new sign-in and another device. Works like useState;
 * every change is kept in the browser at once and against the account shortly after. `ready` is false until what
 * was kept has been looked up; `restored` says the screen was filled from an earlier visit. A value that is
 * `untouched` is forgotten instead of kept. `forget()` is for the moment the work is submitted.
 */
export function useSavedProgress<T extends Record<string, unknown>>(opts: { place: string | null; user: string | null | undefined; start: T; clean: (raw: unknown) => T | null; untouched: (v: T) => boolean }) {
  const { place, user, clean, untouched } = opts;
  const readFn = useServerFn(progressRead);
  const keepFn = useServerFn(progressKeep);
  const [value, setValue] = useState<T>(opts.start);
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const store = place && user ? `quarter-progress:${user}:${place}` : null;
  const touched = useRef(false);
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; kept: Kept<T> | null } | null>(null);
  const live = useRef({ store, place, clean, untouched, start: opts.start });
  live.current = { store, place, clean, untouched, start: opts.start };

  const flush = useCallback(() => {
    const w = waiting.current;
    const at = live.current.place;
    if (!w || !at) return;
    clearTimeout(w.timer);
    waiting.current = null;
    void keepFn({ data: { place: at, data: w.kept?.data ?? null, ...(w.kept ? { at: w.kept.at } : {}) } }).catch(() => { /* the browser copy still holds it; the next change tries again */ });
  }, [keepFn]);

  const write = useCallback((next: T | null) => {
    const { store: key, untouched: empty } = live.current;
    const kept: Kept<T> | null = next && !empty(next) ? { data: next, at: Date.now() } : null;
    if (key) { try { if (kept) window.localStorage.setItem(key, JSON.stringify(kept)); else window.localStorage.removeItem(key); } catch { /* private browsing: the account copy still keeps it */ } }
    if (!live.current.place) return;
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = { kept, timer: setTimeout(flush, PROGRESS_SAVE_MS) };
  }, [flush]);

  const set = useCallback((next: T | ((prev: T) => T)) => {
    touched.current = true;
    setValue((prev) => {
      const v = typeof next === "function" ? next(prev) : next;
      write(v);
      return v;
    });
  }, [write]);

  const forget = useCallback(() => { touched.current = true; write(null); flush(); }, [write, flush]);

  // Looked up once for each screen and person: the browser's copy and the account's, whichever changed last.
  useEffect(() => {
    touched.current = false; setReady(false); setRestored(false); setValue(live.current.start);
    if (!store || !place) { setReady(true); return; }
    let gone = false;
    const pick = (raw: Kept<unknown> | null): Kept<T> | null => { const data = raw ? live.current.clean(raw.data) : null; return raw && data ? { data, at: raw.at } : null; };
    let local: Kept<T> | null = null;
    try { local = pick(readKept(window.localStorage.getItem(store))); } catch { /* storage is off */ }
    void readFn({ data: { place } }).then((r) => (r.ok ? pick(r.kept) : null), () => null).then((account) => {
      if (gone) return;
      const found = latest(local, account);
      // Typing that began before the answer came is the newest of all and is left alone.
      if (found && !touched.current) {
        setValue(found.data); setRestored(true);
        // A copy this browser holds and the account does not (it was offline, or closed too soon) is written now.
        if (found === local && found !== account) { waiting.current = { kept: found, timer: setTimeout(flush, 0) }; }
      }
      setReady(true);
    });
    return () => { gone = true; flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, place]);

  // Leaving the page writes what is still waiting.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", flush); };
  }, [flush]);

  return { value, set, ready, restored, forget };
}
