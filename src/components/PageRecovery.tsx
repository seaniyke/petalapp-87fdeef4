import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { isNewVersionError, reloadForNewVersion } from "@/lib/page-recovery";

type Props = {
  error: unknown;
  reset: () => void;
  /** Words for an ordinary failure on this page. */
  title?: string;
  body?: string;
  /** Offer the front page as a second way forward. */
  home?: boolean;
};

const button = "inline-flex h-11 items-center justify-center rounded-md bg-foreground px-5 text-sm font-semibold text-background transition-opacity hover:opacity-90";
const quiet = "inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";

/**
 * The one screen shown when a page cannot be drawn. It never raises an alarm: a new
 * version reloads by itself, a lost connection waits and continues, and anything else
 * says plainly what to tap next.
 */
export function PageRecovery({ error, reset, title = "This page did not load", body = "Nothing was lost. Try again.", home = false }: Props) {
  const router = useRouter();
  const fresh = isNewVersionError(error);
  // "updating" draws nothing but a quiet line, so a new version never flashes a message.
  const [state, setState] = useState<"updating" | "ready" | "offline" | "failed">(fresh ? "updating" : "failed");

  useEffect(() => {
    console.error("[PageRecovery]", error);
    if (!fresh) return;
    if (window.navigator.onLine === false) { setState("offline"); return; }
    if (!reloadForNewVersion()) setState("ready");
  }, [fresh, error]);

  useEffect(() => {
    if (state !== "offline") return;
    const back = () => { if (!reloadForNewVersion()) window.location.reload(); };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [state]);

  const again = () => {
    if (fresh) { window.location.reload(); return; }
    void router.invalidate().then(() => reset());
  };

  if (state === "updating") {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-background px-5" aria-busy="true" data-testid="page-updating">
        <p role="status" className="text-sm text-muted-foreground">Getting the latest version…</p>
      </main>
    );
  }

  const words = state === "ready"
    ? { title: "A newer version is ready", body: "Continue to pick up where you were.", action: "Continue" }
    : state === "offline"
      ? { title: "You're offline", body: "This continues by itself when your connection is back.", action: "Try again" }
      : { title, body, action: "Try again" };

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background px-5" data-testid="page-recovery" data-state={state}>
      <div className="w-full max-w-sm text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{words.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{words.body}</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={again} className={button}>{words.action}</button>
          {home && state === "failed" ? <a href="/" className={quiet}>Go to the front page</a> : null}
        </div>
      </div>
    </main>
  );
}
