import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthFrame } from "@/components/quarter/SignIn";
import { QUARTER_LINKS } from "@/components/quarter/brand";
import { useAuth } from "@/lib/auth";

const TITLE = "Signing in | Quarter";
const DESCRIPTION = "Completing your Quarter sign-in and opening your dashboard.";
const NEXT_KEY = "quarter-auth-next";

export const Route = createFileRoute("/auth_/callback")({
  head: () => ({
    links: QUARTER_LINKS,
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AuthCallbackPage,
});

function safeNext(): string {
  try {
    const raw = window.sessionStorage.getItem(NEXT_KEY);
    window.sessionStorage.removeItem(NEXT_KEY);
    if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  } catch { /* ignore private browsing */ }
  return "/dashboard";
}

function AuthCallbackPage() {
  const { user, isReady } = useAuth();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") || params.get("error_description")) {
      setFailed(true);
      return;
    }
    if (user) {
      void navigate({ to: safeNext(), replace: true });
      return;
    }
    if (!isReady) return;
    const timer = window.setTimeout(() => setFailed(true), 2500);
    return () => window.clearTimeout(timer);
  }, [user, isReady, navigate]);

  return (
    <AuthFrame
      title={failed ? "Sign-in did not finish." : "Signing you in…"}
      sub={failed
        ? "Google sign-in could not be completed. Go back to the sign-in screen and try again."
        : "Finishing your sign-in and opening your Quarter workspace."}
    >
      {failed ? (
        <Link to="/dashboard" className="q-button q-button-white q-auth-wide">Back to sign in</Link>
      ) : (
        <p role="status" className="q-auth-note">One moment while we restore your session…</p>
      )}
    </AuthFrame>
  );
}