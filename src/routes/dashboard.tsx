import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { quarterSignUp } from "@/lib/quarter-console.functions";
import { AuthFrame, QuarterSignIn } from "@/components/quarter/SignIn";
import { Copilot } from "@/components/quarter/Ask";
import { actionNames } from "@/lib/guide-bridge";
import { useGuideBridge } from "@/lib/use-guide-bridge";
import { Logo, QUARTER_LINKS } from "@/components/quarter/brand";
import { primaryBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Dashboard | Quarter";
const DESCRIPTION = "Your Quarter business dashboard: earnings, customers, connecting your bank and settings.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    links: QUARTER_LINKS,
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { partner?: string } => {
    const p = s["partner"];
    return typeof p === "string" && UUID.test(p) ? { partner: p } : {};
  },
  component: DashboardRoot,
});

/** The dashboard keeps its own data cache; the rest of the app does not use one. */
function DashboardRoot() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return <QueryClientProvider client={client}><DashboardLayout /></QueryClientProvider>;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="qd flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">{children}</main>;
}

const TABS = [
  { to: "/dashboard", label: "Overview", exact: true },
  { to: "/dashboard/customers", label: "Customers", exact: false },
  { to: "/dashboard/install", label: "Connect", exact: false },
  { to: "/dashboard/settings", label: "Settings", exact: false },
] as const;
const GUIDE_IDEAS = ["Cash out my earnings", "Put the bank in my app", "Change my colour", "Set my exchange fee"] as const;
/** Where the guide's answers lead. */
const GUIDE_TO: Record<string, (typeof TABS)[number]["to"]> = { earnings: "/dashboard", customers: "/dashboard/customers", install: "/dashboard/install", settings: "/dashboard/settings", keys: "/dashboard/install" };
/** The part of a screen an answer leads to, when it is not the top. */
const GUIDE_PART: Record<string, string> = { keys: "developers" };
/** Shown to the platform owner only. */
const OWNER_TAB = { to: "/dashboard/businesses", label: "Businesses", exact: false } as const;

function DashboardLayout() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const c = useQuarterConsole();
  // A guide may open one of this business's screens, and hears whether it is really on screen.
  const hasBusiness = Boolean(c.data?.partner);
  useGuideBridge({
    surface: "dashboard", on: hasBusiness, actions: hasBusiness ? actionNames("dashboard") : [], state: { screens: Object.keys(GUIDE_TO) },
    run: async (req) => {
      const to = GUIDE_TO[req.params["screen"] ?? ""];
      if (!to) return { status: "rejected", reason: "unavailable" };
      const part = GUIDE_PART[req.params["screen"] ?? ""];
      await navigate({ to, search: c.scope, ...(part ? { hash: part } : {}) });
      return window.location.pathname === to ? { status: "shown" } : { status: "rejected", reason: "unavailable" };
    },
  });

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
  }

  if (!c.authReady) return <Centered><div role="status" aria-label="Loading" className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" /></Centered>;
  if (!c.signedIn) return <QuarterSignIn />;
  if (c.isPending) return <Centered><div role="status" aria-label="Loading your dashboard" className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" /></Centered>;
  if (c.isError || !c.data) {
    return (
      <Centered>
        <section className="w-full max-w-md rounded-[14px] bg-card p-8 text-center">
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.04em] text-foreground">We could not load your dashboard</h1>
          <p className="mt-3 text-base text-muted-foreground">Check your connection and try again.</p>
          <button type="button" className={`${primaryBtn} mt-6`} onClick={() => { void c.refetch(); }}>Try again</button>
        </section>
      </Centered>
    );
  }
  const { access, partner } = c.data;
  // The platform owner with no business yet still reaches the Businesses screen to add the first one.
  if (!partner && !access.admin) return <RegisterBusiness email={user?.email ?? ""} onSignOut={() => { void signOut(); }} />;
  const tabs = partner ? [...TABS, ...(access.admin ? [OWNER_TAB] : [])] : [OWNER_TAB];

  return (
    <div className="qd min-h-[100dvh] bg-background">
      <div className="qd-stick">
        <div className="qd-bar">
          <Link to="/" aria-label="Quarter home"><Logo tone="white" /></Link>
          <button type="button" className="qd-out" onClick={() => { void signOut(); }}>Sign out</button>
        </div>
      </div>
      <header className="qd-top">
        <div className="qd-name">
          {!partner ? <h1>No business yet</h1> : access.partners.length > 1 ? (
            <label>
              <span className="sr-only">Business</span>
              <select value={partner.id} onChange={(e) => { void navigate({ to: ".", search: { partner: e.target.value } }); }}>
                {access.partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "active" ? "" : ` (${p.status === "testing" ? "test mode" : p.status})`}</option>)}
              </select>
            </label>
          ) : <h1>{partner.name}</h1>}
        </div>
        <nav aria-label="Dashboard" className="qd-tabs">
          {tabs.map((t) => (
            <Link key={t.to} to={t.to} search={c.scope} activeOptions={{ exact: t.exact, includeSearch: false }} className="qd-tab" activeProps={{ className: "qd-tab qd-tab-on" }}>{t.label}</Link>
          ))}
        </nav>
      </header>
      {!partner ? null : partner.status === "testing" ? (
        <p role="status" className="qd-flag">
          <strong>Test mode.</strong> Set everything up now. Real customers and money open once Quarter approves you.
        </p>
      ) : partner.status !== "active" ? (
        <p role="status" className="qd-flag">This business is switched off. Contact Quarter to turn it back on.</p>
      ) : null}
      <main className="mx-auto max-w-4xl px-4 pb-28 pt-6 sm:px-6 sm:pt-10">
        {!partner ? <p className="mb-6 text-sm text-muted-foreground">There are no businesses yet. Add the first one in <Link to="/dashboard/businesses" className="font-medium text-foreground underline underline-offset-4">Businesses</Link>.</p> : null}
        <Outlet />
      </main>
      {partner ? <Copilot surface="dashboard" ideas={GUIDE_IDEAS} hint="Say what you want to do and I'll take you there." placeholder="What do you want to do?" miniLabel="Ask Quarter"
        onGo={(go) => { const to = GUIDE_TO[go], part = GUIDE_PART[go]; if (to) void navigate({ to, search: c.scope, ...(part ? { hash: part } : {}) }); }} /> : null}
    </div>
  );
}

function RegisterBusiness({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const queryClient = useQueryClient();
  const register = useServerFn(quarterSignUp);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await register({ data: { name } });
      if (r.ok) await queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
      else setError(r.message);
    } catch { setError("Your business could not be registered. Try again."); }
    setBusy(false);
  }

  return (
    <AuthFrame
      title="Name your business."
      sub="You start in test mode, where you can set up your pages and keys. Real customers and money open once Quarter approves your business."
      foot={<p className="q-auth-signed">Signed in as {email}. <button type="button" className="q-text-link" onClick={onSignOut}>Sign out</button></p>}
    >
      <form onSubmit={(e) => { void submit(e); }} className="q-auth-fields">
        <label>Business name
          <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {error ? <p role="alert" className="q-auth-error">{error}</p> : null}
        <button type="submit" disabled={busy} className="q-button q-button-white q-auth-wide">{busy ? "Registering…" : "Register"}</button>
      </form>
    </AuthFrame>
  );
}
