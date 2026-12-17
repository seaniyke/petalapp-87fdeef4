import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { quarterSignUp } from "@/lib/quarter-console.functions";
import { QuarterSignIn } from "@/components/quarter/SignIn";
import { field, primaryBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Dashboard — Quarter";
const DESCRIPTION = "Your Quarter business dashboard: earnings, customers, page settings and keys.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/dashboard")({
  head: () => ({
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
  return <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">{children}</main>;
}

const TABS = [
  { to: "/dashboard", label: "Earnings", exact: true },
  { to: "/dashboard/customers", label: "Customers", exact: false },
  { to: "/dashboard/install", label: "Add to your app", exact: false },
  { to: "/dashboard/settings", label: "Page settings", exact: false },
  { to: "/dashboard/developers", label: "Keys", exact: false },
] as const;
/** Shown to the platform owner only. */
const OWNER_TAB = { to: "/dashboard/businesses", label: "Businesses", exact: false } as const;

function DashboardLayout() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const c = useQuarterConsole();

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
        <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-7 text-center">
          <h1 className="font-display text-xl font-semibold text-foreground">We could not load your dashboard</h1>
          <p className="mt-2 text-sm text-muted-foreground">Check your connection and try again.</p>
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
    <div className="min-h-[100dvh] bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold tracking-tight text-muted-foreground">Quarter</p>
            {!partner ? <h1 className="truncate font-display text-lg font-semibold text-foreground">No business yet</h1> : access.partners.length > 1 ? (
              <label className="mt-1 block">
                <span className="sr-only">Business</span>
                <select
                  className="h-9 max-w-full rounded-lg border border-input bg-background px-2 font-display text-base font-semibold text-foreground"
                  value={partner.id}
                  onChange={(e) => { void navigate({ to: ".", search: { partner: e.target.value } }); }}
                >
                  {access.partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "active" ? "" : ` (${p.status === "testing" ? "test mode" : p.status})`}</option>)}
                </select>
              </label>
            ) : <h1 className="truncate font-display text-lg font-semibold text-foreground">{partner.name}</h1>}
          </div>
          <button type="button" className="shrink-0 text-sm font-medium text-muted-foreground hover:text-foreground" onClick={() => { void signOut(); }}>Sign out</button>
        </div>
        <nav aria-label="Dashboard" className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 sm:px-6">
          {tabs.map((t) => (
            <Link
              key={t.to} to={t.to} search={c.scope} activeOptions={{ exact: t.exact, includeSearch: false }}
              className="shrink-0 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground"
              activeProps={{ className: "shrink-0 border-b-2 border-primary px-3 py-2.5 text-sm font-semibold text-foreground" }}
            >{t.label}</Link>
          ))}
        </nav>
      </header>
      {!partner ? null : partner.status === "testing" ? (
        <p role="status" className="border-b border-border bg-muted px-4 py-3 text-center text-sm text-foreground">
          <strong className="font-semibold">Test mode.</strong> You can set up your pages and keys now. Real customers and money open once Quarter approves this business.
        </p>
      ) : partner.status !== "active" ? (
        <p role="status" className="border-b border-border bg-muted px-4 py-3 text-center text-sm text-foreground">This business is switched off. Contact Quarter to turn it back on.</p>
      ) : null}
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {!partner ? <p className="mb-6 text-sm text-muted-foreground">There are no businesses yet. Add the first one in <Link to="/dashboard/businesses" className="font-medium text-foreground underline underline-offset-4">Businesses</Link>.</p> : null}
        <Outlet />
      </main>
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
    <Centered>
      <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-7">
        <p className="font-display text-lg font-semibold tracking-tight text-foreground">Quarter</p>
        <h1 className="mt-5 font-display text-xl font-semibold text-foreground">Register your business</h1>
        <p className="mt-2 text-sm text-muted-foreground">You start in test mode, where you can set up your pages and keys. Real customers and money open once Quarter approves your business.</p>
        <form onSubmit={(e) => { void submit(e); }} className="mt-6 space-y-3">
          <label className="block text-sm text-foreground">Business name
            <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1`} />
          </label>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>{busy ? "Registering…" : "Register"}</button>
        </form>
        <p className="mt-6 text-xs text-muted-foreground">Signed in as {email}. <button type="button" className="font-medium text-primary underline-offset-4 hover:underline" onClick={onSignOut}>Sign out</button></p>
      </section>
    </Centered>
  );
}
