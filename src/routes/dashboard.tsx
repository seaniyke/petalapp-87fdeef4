import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Building2, House, LogOut, MessageSquare, Mic, SlidersHorizontal, Users, Wallet, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { quarterActivity, quarterCofounder, quarterCofounderSetup, quarterCredit, quarterCustomer, quarterCustomers, quarterEarnings, quarterEmailReport, quarterSignUp } from "@/lib/quarter-console.functions";
import { isMonth, isPeriod, isService, type When } from "@/lib/quarter-earnings";
import { customerFigures, customerName, earningsFigures, paymentsFigures, type Customer } from "@/lib/quarter-report";
import { AuthFrame, QuarterSignIn } from "@/components/quarter/SignIn";
import { Copilot } from "@/components/quarter/Ask";
import { Cofounder } from "@/components/quarter/Cofounder";
import { QUARTER_AGENT, toolNames, type Tell } from "@/lib/guide-bridge";
import { PARTS, planFromBrief, programFromBrief, programOf, shows, type Program } from "@/lib/quarter-plan";
import { clearIdea, readIdea } from "@/lib/quarter-idea";
import { isStaff, pathAllowed, roleMay } from "@/lib/quarter-team";
import { useGuideBridge, type First } from "@/lib/use-guide-bridge";
import { useAssistant } from "@/lib/custard-widget";
import { DeskGuideProvider, DeskTalkProvider, type DeskTalk, type Proposal } from "@/components/quarter/desk-guide";
import { QUARTER_LINKS } from "@/components/quarter/brand";
import { useSlider } from "@/components/quarter/Shell";
import { primaryBtn, useQuarterConsole } from "@/components/quarter/use-console";

const TITLE = "Dashboard | Quarter";
const DESCRIPTION = "Your Quarter business dashboard: earnings, customers, connecting your financial services and settings.";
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

type To = "/dashboard" | "/dashboard/inbox" | "/dashboard/customers" | "/dashboard/earnings" | "/dashboard/payments" | "/dashboard/cashout" | "/dashboard/connect" | "/dashboard/cards" | "/dashboard/install" | "/dashboard/settings" | "/dashboard/businesses";
/** One entry in the menu, and the addresses that belong under it. */
type Item = { to: To; label: string; icon: LucideIcon; under: readonly string[] };
const HOME: Item = { to: "/dashboard", label: "Home", icon: House, under: ["/dashboard"] };
/** Where a business's own team answers its customers. */
const INBOX: Item = { to: "/dashboard/inbox", label: "Inbox", icon: MessageSquare, under: ["/dashboard/inbox"] };
const CUSTOMERS: Item = { to: "/dashboard/customers", label: "Customers", icon: Users, under: ["/dashboard/customers"] };
/** Earnings, every payment, cashing out, credits and Quarter's invoices. */
const MONEY: Item = { to: "/dashboard/earnings", label: "Money", icon: Wallet, under: ["/dashboard/earnings", "/dashboard/payments", "/dashboard/cashout", "/dashboard/credit", "/dashboard/invoices", "/dashboard/pay", "/dashboard/cards"] };
/** A team member in operations sees the payments only. */
const PAYMENTS: Item = { to: "/dashboard/payments", label: "Payments", icon: Wallet, under: ["/dashboard/payments"] };
/** The bank's look, prices, the team, adding it to a product, and the owner's own account. */
const SETUP: Item = { to: "/dashboard/settings", label: "Set up", icon: SlidersHorizontal, under: ["/dashboard/settings", "/dashboard/install"] };
/** Shown to the platform owner only. */
const OWNER: Item = { to: "/dashboard/businesses", label: "Businesses", icon: Building2, under: ["/dashboard/businesses", "/dashboard/prices"] };
const GUIDE_IDEAS = ["Make a payment link", "Cash out my earnings", "Connect financial services to my app", "Change my colour", "Set my exchange fee"] as const;
/** Where the guide's answers lead. */
const GUIDE_TO: Record<string, To> = { earnings: "/dashboard/cashout", getpaid: "/dashboard/connect", customers: "/dashboard/customers", install: "/dashboard/install", settings: "/dashboard/settings", keys: "/dashboard/install" };
/** The part of a screen an answer leads to, when it is not the top. */
const GUIDE_PART: Record<string, string> = { keys: "developers" };
type Place = { to: To; hash?: string };
/** Where the assistant's names for the screens lead. There is no cards screen on the dashboard. */
const ASSISTANT_TAB: Record<string, Place> = { overview: { to: "/dashboard" }, customers: { to: "/dashboard/customers" }, payouts: { to: "/dashboard/cashout", hash: "payouts-h" }, get_paid: { to: "/dashboard/connect" }, integration: { to: "/dashboard/install" }, settings: { to: "/dashboard/settings" } };
const ASSISTANT_STEP: Record<string, Place> = { copy_key: { to: "/dashboard/install", hash: "developers" }, open_custom_domain: { to: "/dashboard/install", hash: "address" }, view_payout: { to: "/dashboard/cashout", hash: "payouts-h" } };
const ASSISTANT_CHANGE: Record<Proposal["change"], Place> = { update_fee: { to: "/dashboard/settings", hash: "fee-h" }, update_brand_color: { to: "/dashboard/settings", hash: "bank-h" }, request_payout: { to: "/dashboard/cashout", hash: "out-h" }, update_payout_account: { to: "/dashboard/cashout", hash: "acct-h" }, set_part: { to: "/dashboard" }, build_product: { to: "/dashboard" } };
const SCREEN: Record<string, string> = { "/dashboard": "overview", "/dashboard/customers": "customers", "/dashboard/install": "integration", "/dashboard/settings": "settings", "/dashboard/businesses": "businesses", "/dashboard/earnings": "earnings", "/dashboard/payments": "payments", "/dashboard/credit": "credit", "/dashboard/cashout": "payouts", "/dashboard/connect": "get_paid" };
function DashboardLayout() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const c = useQuarterConsole();
  // Quarter's assistant may open one of this business's screens or fill in a change for the owner to save, and
  // hears once what really happened. It never saves anything itself.
  const business = c.data?.partner ?? null;
  // A business Custard AI has linked has a co-founder of its own, who knows only that business. Any other business
  // keeps Quarter's own assistant.
  const linked = business?.cofounder === true;
  // Someone the owner added to the team answers customers; the assistant that changes the business is the owner's.
  const role = c.data?.role ?? null, staff = isStaff(role);
  const assistant = useAssistant(business && !linked && !staff ? QUARTER_AGENT : null);
  const cofounderFn = useServerFn(quarterCofounder);
  const who = useQuery({ queryKey: ["quarter-cofounder", business?.id ?? null], queryFn: () => cofounderFn({ data: c.scope }), enabled: linked, staleTime: 120_000 });
  const cofounder = linked && who.data?.linked ? who.data : null;
  // A business that has said what it is building, and has no co-founder yet, is given its own in the background.
  const setupFn = useServerFn(quarterCofounderSetup);
  const setupAsked = useRef<string | null>(null);
  const greet = useRef<string | null>(null);
  const wantsCofounder = business && !linked && business.brief && business.has_owner ? business.id : null;
  useEffect(() => {
    if (!wantsCofounder || setupAsked.current === wantsCofounder) return;
    setupAsked.current = wantsCofounder;
    void setupFn({ data: c.scope }).then((r) => {
      // The visit that gave this business its co-founder is the one he opens on, by himself and once.
      if (r.state === "linked") greet.current = wantsCofounder;
      if (r.state === "linked" || r.state === "connecting") void queryClient.invalidateQueries({ queryKey: ["quarter-console"] });
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsCofounder]);
  const [withCofounder, setWithCofounder] = useState(false);
  const chief = useRef<Window | null>(null);
  // Wide, the co-founder's screen is the business's whole Custard AI workspace; narrow, it sits beside the page.
  const [wide, setWide] = useState(false);
  const openCofounder = useCallback(() => { setWide(false); setWithCofounder(true); }, []);
  const openWorkspace = useCallback(() => { setWide(true); setWithCofounder(true); }, []);
  const closeCofounder = useCallback(() => setWithCofounder(false), []);
  // A founder who has just said what they are building meets their co-founder straight away: he already holds
  // their words, so the conversation carries on from the front page. Closing him is respected; he never reopens.
  const greetable = cofounder && business ? business.id : null;
  useEffect(() => {
    if (!greetable || greet.current !== greetable) return;
    greet.current = null;
    setWithCofounder(true);
  }, [greetable]);
  const path = useRouterState({ select: (s) => s.location.pathname });
  // A team member only ever stands on a screen their role opens; anything else leads to the inbox.
  const offLimits = staff && !pathAllowed(role, path);
  useEffect(() => {
    if (offLimits) void navigate({ to: "/dashboard/inbox", search: c.scope, replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offLimits]);
  // Quarter's owner has a place of their own: with no business picked, the dashboard opens on Businesses.
  // Read from the address itself, so a business just picked is never mistaken for none while the screen changes.
  const bare = useRouterState({ select: (s) => (s.location.pathname.replace(/\/+$/, "") || "/dashboard") === "/dashboard" && !(s.location.search as { partner?: string }).partner });
  const adminHome = c.data?.access.admin === true && bare && !c.scope.partner;
  useEffect(() => {
    if (adminHome) void navigate({ to: "/dashboard/businesses", replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminHome]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const count = useRef(0), asked = useRef<number | null>(null);
  const readEarnings = useServerFn(quarterEarnings), findCustomers = useServerFn(quarterCustomers), readCustomer = useServerFn(quarterCustomer), readCredit = useServerFn(quarterCredit), readActivity = useServerFn(quarterActivity), readEmail = useServerFn(quarterEmailReport);
  // A report only reads: the screen opens with the same figures the assistant is told.
  const reportFor = async (p: Record<string, string | number>): Promise<First> => {
    const kind = String(p["report"]);
    const unavailable: First = { stage: "rejected", reason: "unavailable" };
    // A named month replaces the period; with neither, this month.
    const period: When = isMonth(p["month"]) ? p["month"] : isPeriod(p["period"]) ? p["period"] : "this_month";
    const about = typeof p["query"] === "string" ? p["query"] : "";
    if (kind === "email") {
      const r = await readEmail({ data: { ...c.scope, period, ...(about ? { query: about } : {}) } });
      if (!r.ok) return unavailable;
      if (r.customer_id) await navigate({ to: "/dashboard/customers", search: { ...c.scope, open: r.customer_id } });
      else await navigate({ to: "/dashboard/settings", search: c.scope, hash: "own-mail-h" });
      return { stage: "shown", figures: r.figures };
    }
    if (kind === "payments" && about) {
      // One customer's payments: their card opens, and the assistant hears how many and how the latest ended.
      const found = await findCustomers({ data: { ...c.scope, q: about, offset: 0 } });
      if (!found.ok) return unavailable;
      const only = found.rows.length === 1 ? (found.rows[0] as { id: string } & Customer) : null;
      if (!only) { await navigate({ to: "/dashboard/customers", search: { ...c.scope, q: about } }); return { stage: "shown", figures: { screen: "customers", matches: found.total ?? found.rows.length } }; }
      const a = await readActivity({ data: { ...c.scope, period, customer_id: only.id } });
      if (!a.ok) return unavailable;
      await navigate({ to: "/dashboard/customers", search: { ...c.scope, q: about, open: only.id } });
      return { stage: "shown", figures: paymentsFigures(customerName(only), a.rows, Boolean(a.next), period) };
    }
    if (kind === "earnings" || kind === "payments") {
      const service = isService(p["service"]) ? p["service"] : null;
      const r = await readEarnings({ data: { ...c.scope, period } });
      if (!r.ok) return unavailable;
      const file = p["download"] === "yes";
      // Earnings has the totals; every single payment (and its file) lives on Payments.
      await navigate({ to: kind === "payments" || file ? "/dashboard/payments" : "/dashboard/earnings", search: { ...c.scope, ...(period === "this_month" ? {} : { period }), ...(service ? { service } : {}), ...(file ? { get: "csv" as const } : {}) } });
      return { stage: "shown", figures: { ...earningsFigures(r.lines, period, service, p["breakdown"] === "service"), ...(file ? { downloaded: "started" } : {}) } };
    }
    if (kind === "customer") {
      const q = about;
      const r = await findCustomers({ data: { ...c.scope, q, offset: 0 } });
      if (!r.ok) return unavailable;
      const only = r.rows.length === 1 ? (r.rows[0] as { id: string } & Parameters<typeof customerFigures>[0]) : null;
      await navigate({ to: "/dashboard/customers", search: { ...c.scope, ...(q ? { q } : {}), ...(only ? { open: only.id } : {}) } });
      if (!only) return { stage: "shown", figures: { screen: "customers", matches: r.total ?? r.rows.length } };
      const d = await readCustomer({ data: { ...c.scope, customer_id: only.id } });
      return { stage: "shown", figures: customerFigures(only, d.ok ? { balance: d.balance, cards: d.cards } : null) };
    }
    const r = await readCredit({ data: c.scope });
    if (!r.ok) return unavailable;
    await navigate({ to: "/dashboard/credit", search: c.scope });
    return { stage: "shown", figures: { screen: "credit", ...(r.credit ? { credits: r.credit.credits } : {}), ...(r.summary ? { credits_used_month: r.summary.used_month } : {}) } };
  };
  const guide = useGuideBridge({
    surface: "partner_dashboard", on: Boolean(business) && !staff, tools: business ? toolNames("partner_dashboard") : [], frame: chief,
    state: { partner_id: business?.id, environment: business?.status === "active" ? "live" : "test", screen: SCREEN[path.replace(/\/$/, "")] ?? "overview", available_routes: Object.keys(ASSISTANT_TAB), available_reports: ["earnings", "payments", "customer", "credit", "email"], service_program: business ? programOf(business.parts) ?? "custom" : undefined, enabled_services: business ? PARTS.filter((part) => shows(business.parts, part)) : [], card_funding: business?.card_float ? "company_float" : "customer_account", onboarding_step: business?.status === "active" ? "connect_and_operate" : "test_then_apply", service_guidance: "Use only enabled services. Identity and approval are required. Do not require a new website for an existing app. Company float funding needs Quarter review. Never claim a payment is complete until confirmed." },
    run: async (req): Promise<First> => {
      const p = req.params;
      const show = async (place: Place | undefined, screen: string): Promise<First> => {
        if (!place) return { stage: "rejected", reason: "not_offered" };
        await navigate({ to: place.to, search: c.scope, ...(place.hash ? { hash: place.hash } : {}) });
        return window.location.pathname.replace(/\/$/, "") === place.to ? { stage: "shown", figures: { screen } } : { stage: "rejected", reason: "unavailable" };
      };
      if (req.tool === "quarter_partner_action") return show(ASSISTANT_TAB[String(p["tab"])], String(p["tab"]));
      if (req.tool === "partner_step") return show(ASSISTANT_STEP[String(p["step"])], String(p["step"]));
      if (req.tool === "partner_report") return reportFor(p);
      if (req.tool === "studio_part") {
        // A suggestion only: the studio shows it and the owner says yes or no.
        const part = String(p["part"]) as NonNullable<Proposal["part"]>, on = p["state"] === "on";
        const now = part === "helper" ? business?.assistant_enabled === true : shows(business?.parts ?? null, part);
        if (now === on) return { stage: "shown", figures: { screen: "overview", value: `${part} is already ${on ? "on" : "off"}` } };
        count.current += 1; asked.current = count.current;
        setProposal({ seq: count.current, change: "set_part", part, on });
        await navigate({ to: "/dashboard", search: c.scope });
        return { stage: "prepared" };
      }
      if (req.tool === "studio_build") {
        // A suggestion only: the studio shows it and the owner says yes or no.
        count.current += 1; asked.current = count.current;
        setProposal({ seq: count.current, change: "build_product" });
        await navigate({ to: "/dashboard", search: c.scope });
        return { stage: "prepared" };
      }
      const change = String(p["change"]) as Proposal["change"];
      // Only the crypto exchange fee is the business's to set; the others are Quarter's.
      if (change === "update_fee" && p["fee_type"] !== undefined && p["fee_type"] !== "crypto_exchange") return { stage: "rejected", reason: "not_offered", figures: { note: "Only the crypto exchange fee is set by the business." } };
      if ((change === "request_payout" || change === "update_payout_account") && business?.status !== "active") return { stage: "rejected", reason: "unavailable", figures: { note: "Cash-outs open once Quarter approves this business." } };
      count.current += 1; asked.current = count.current;
      setProposal({
        seq: count.current, change, ...(typeof p["value"] === "string" ? { value: p["value"] } : {}),
        ...(typeof p["amount_kobo"] === "number" ? { amount: String(p["amount_kobo"] / 100) } : {}), ...(typeof p["fee_percent"] === "number" ? { fee_percent: p["fee_percent"] } : {}),
      });
      const place = ASSISTANT_CHANGE[change];
      await navigate({ to: place.to, search: c.scope, ...(place.hash ? { hash: place.hash } : {}) });
      return { stage: "prepared" };
    },
  });
  const { closed } = guide, tellGuide = guide.report;
  const report = useCallback((seq: number, ...said: Parameters<Tell>) => { if (asked.current === seq) tellGuide(...said); }, [tellGuide]);
  const done = useCallback((seq: number) => { if (asked.current === seq) { asked.current = null; setProposal(null); closed(); } }, [closed]);
  const desk = useMemo(() => ({ proposal, report, done }), [proposal, report, done]);
  // The mic card on the first screen starts the same helper as the small button on the other screens.
  const helper = useRef<DeskTalk | null>(null);
  const talk = useMemo<DeskTalk>(() => ({
    talk: () => helper.current?.talk(), chat: (start) => helper.current?.chat(start), ask: (question) => helper.current?.ask(question) ?? false,
    cofounder: cofounder ? { name: cofounder.name, open: openCofounder, workspace: openWorkspace, activity: cofounder.activity } : null,
  }), [cofounder, openCofounder, openWorkspace]);
  // Talking goes to the business's own co-founder when it has one, else to Quarter's assistant.
  const openAssistant = assistant.open;
  const speakTo = useCallback((): boolean => { if (cofounder) { openCofounder(); return true; } return openAssistant(); }, [cofounder, openCofounder, openAssistant]);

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
  if (adminHome) return <Centered><div role="status" aria-label="Loading" className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" /></Centered>;
  const { access, partner } = c.data;
  const here = path.replace(/\/+$/, "") || "/dashboard";
  // On the owner's own screens nothing belongs to one business: the bar says Quarter and the business tools step back.
  const quarter = access.admin && OWNER.under.includes(here);
  const tenant = quarter ? null : partner;
  // The platform owner with no business yet still reaches the Businesses screen to add the first one.
  if (!partner && !access.admin) return <RegisterBusiness email={user?.email ?? ""} onSignOut={() => { void signOut(); }} />;
  const menu: Item[] = !tenant ? [OWNER]
    : staff ? [INBOX, CUSTOMERS, ...(roleMay(role, "payments") ? [PAYMENTS] : [])]
    : [HOME, INBOX, CUSTOMERS, MONEY, SETUP];
  const waiting = c.data.inbox_waiting ?? 0;
  const at = menu.find((m) => m.under.includes(here))?.to ?? (OWNER.under.includes(here) ? OWNER.to : "");
  const askName = cofounder ? `Ask ${cofounder.name}` : "Ask Quarter";
  const name = access.admin ? (
    <label>
      <span className="sr-only">Workspace</span>
      <select data-testid="workspace" value={tenant ? tenant.id : ""} onChange={(e) => {
        const id = e.target.value;
        if (!id) void navigate({ to: "/dashboard/businesses" });
        else if (quarter) void navigate({ to: "/dashboard", search: { partner: id } });
        else void navigate({ to: ".", search: { partner: id } });
      }}>
        <option value="">Quarter</option>
        {access.partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "active" ? "" : ` (${p.status === "testing" ? "test mode" : p.status})`}</option>)}
      </select>
    </label>
  ) : !partner ? <p>No business yet</p> : access.partners.length > 1 ? (
    <label>
      <span className="sr-only">Business</span>
      <select value={partner.id} onChange={(e) => { void navigate({ to: ".", search: { partner: e.target.value } }); }}>
        {access.partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "active" ? "" : ` (${p.status === "testing" ? "test mode" : p.status})`}</option>)}
      </select>
    </label>
  ) : <p>{partner.name}</p>;
  const links = (all: Item[]) => all.map((m) => (
    <Link key={m.to} to={m.to} search={c.scope} data-on={at === m.to} {...(at === m.to ? { "aria-current": "page" as const } : {})}>
      <m.icon size={20} strokeWidth={1.9} aria-hidden="true" />
      <span>{m.label}</span>
      {m.to === "/dashboard/inbox" && waiting > 0 ? <span className="qd-count">{waiting > 99 ? "99+" : waiting}<span className="sr-only"> waiting</span></span> : null}
    </Link>
  ));

  return (
    <div className="qd qd-shell bg-background" data-cofounder={withCofounder && cofounder && !wide ? "open" : undefined}>
      <aside className="qd-rail">
        <div className="qd-rail-who"><Link to="/" aria-label="Quarter home" className="qd-mark">Qtr</Link><div className="qd-name">{name}</div></div>
        <Menu label="Dashboard" at={at}>{links(access.admin && tenant ? [...menu, OWNER] : menu)}</Menu>
        <div className="qd-rail-foot">
          {tenant && !staff ? <button type="button" className="qd-rail-btn qd-rail-ask" onClick={() => helper.current?.chat()}><Mic size={18} aria-hidden="true" /><span>{askName}</span></button> : null}
          <button type="button" className="qd-rail-btn" onClick={() => { void signOut(); }}><LogOut size={18} aria-hidden="true" /><span>Sign out</span></button>
          <p className="qd-rail-mail">{user?.email ?? ""}</p>
        </div>
      </aside>
      <div className="qd-body">
        <header className="qd-top">
          <Link to="/" aria-label="Quarter home" className="qd-mark">Qtr</Link>
          <div className="qd-name">{name}</div>
          <div className="qd-top-acts">
            {tenant && !staff ? <button type="button" className="qd-icon" aria-label={askName} onClick={() => helper.current?.chat()}><Mic size={20} aria-hidden="true" /></button> : null}
            {access.admin && tenant ? <Link to="/dashboard/businesses" className="qd-icon" aria-label="Businesses"><Building2 size={20} aria-hidden="true" /></Link> : null}
            <button type="button" className="qd-icon" aria-label="Sign out" onClick={() => { void signOut(); }}><LogOut size={20} aria-hidden="true" /></button>
          </div>
        </header>
        <main className="qd-main">
          {quarter ? null : !partner ? <p className="mb-6 text-sm text-muted-foreground">There are no businesses yet. Add the first one in <Link to="/dashboard/businesses" className="font-medium text-foreground underline underline-offset-4">Businesses</Link>.</p>
            : partner.status === "testing" ? <p role="status" className="qd-flag"><i aria-hidden="true" />{staff ? "This business is in test mode." : c.data?.golive?.status === "approved" && !c.data.golive.agreement ? "You're approved. Sign your agreement to go live." : c.data?.golive?.status === "approved" ? "You're approved. Real money starts once your invoice is paid." : c.data?.golive?.status === "submitted" ? "Your application is in review. You're in test mode until then." : "You're in test mode. Real money starts once Quarter approves you."}</p>
            : partner.status !== "active" ? <p role="status" className="qd-flag"><i aria-hidden="true" />This business is switched off. Write to Quarter to turn it back on.</p> : null}
          <DeskGuideProvider value={desk}><DeskTalkProvider value={talk}>{offLimits ? null : <Outlet />}</DeskTalkProvider></DeskGuideProvider>
        </main>
      </div>
      <Menu label="Dashboard" at={at} dock>{links(menu)}</Menu>
      {tenant && !staff ? <Copilot surface="dashboard" ideas={GUIDE_IDEAS} hint="Say what you want to do and I'll take you there." placeholder="What do you want to do?" miniLabel={askName} assistant={speakTo} control={helper} quiet
        onGo={(go) => { const to = GUIDE_TO[go], part = GUIDE_PART[go]; if (to) void navigate({ to, search: c.scope, ...(part ? { hash: part } : {}) }); }} /> : null}
      {tenant && cofounder ? <Cofounder key={tenant.id} business={tenant.id} scope={c.scope} name={cofounder.name} shown={withCofounder} wide={wide} onWide={setWide} onClose={closeCofounder} frame={chief} /> : null}
    </div>
  );
}

/** The menu, with one highlight that slides to wherever the person is. */
function Menu({ label, at, dock = false, children }: { label: string; at: string; dock?: boolean; children: React.ReactNode }) {
  const ref = useSlider<HTMLElement>(at);
  return <nav aria-label={label} className={dock ? "qd-dock" : undefined} ref={ref}>{children}</nav>;
}

type StartPath = "launch" | "build" | "embed";
const START_PATHS: readonly { id: StartPath; name: string; does: string; idea: string }[] = [
  { id: "launch", name: "Launch a financial app", does: "A ready-made app under your name with accounts, transfers, bills, and more.", idea: "Launch a ready-made financial app with accounts, transfers, bills, cards, and customer support under my brand." },
  { id: "build", name: "Build a new product", does: "Start with a website and financial setup shaped around your idea.", idea: "Build a new financial product with a website and financial services shaped around my idea." },
  { id: "embed", name: "Add to my existing app", does: "Connect accounts, cards, payments, or crypto to a product you already run.", idea: "Add financial services such as accounts, cards, payments, or crypto to my existing app." },
];

function RegisterBusiness({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const queryClient = useQueryClient();
  const register = useServerFn(quarterSignUp);
  const [name, setName] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [path, setPath] = useState<StartPath>("launch");
  const [picked, setPicked] = useState(false);
  const [idea, setIdea] = useState("");
  useEffect(() => {
    const saved = readIdea();
    if (!saved) return;
    setIdea(saved);
    setPath(planFromBrief(saved).kind === "existing" ? "embed" : "build");
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const chosen = START_PATHS.find((item) => item.id === path) ?? START_PATHS[0]!;
      const keepIdea = !picked && idea.trim().length > 1;
      const program: Program = keepIdea ? programFromBrief(idea) : "bank";
      const r = await register({ data: { name, marketing, program, brief: keepIdea ? idea : chosen.idea } });
      if (r.ok) { clearIdea(); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); }
      else setError(r.message);
    } catch { setError("Your business could not be registered. Try again."); }
    setBusy(false);
  }

  return (
    <AuthFrame
      title="Set up your workspace."
      sub="Individuals and registered companies are both welcome. You start in test mode until Quarter reviews your account."
      foot={<p className="q-auth-signed">Signed in as {email}. <button type="button" className="q-text-link" onClick={onSignOut}>Sign out</button></p>}
    >
      <form onSubmit={(e) => { void submit(e); }} className="q-auth-fields">
        <fieldset className="q-programs">
          <legend>How do you want to start?</legend>
          {START_PATHS.map((item) => <label key={item.id} className="q-program" data-on={path === item.id}>
            <input type="radio" name="start-path" value={item.id} checked={path === item.id} onChange={() => { setPath(item.id); setPicked(true); }} />
            <span><strong>{item.name}</strong><small>{item.does}</small></span>
          </label>)}
        </fieldset>
        <label>Business or project name
          <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <small className="q-auth-hint">Use your brand name, or your own name if you're just starting out.</small>
        </label>
        <label className="q-auth-opt"><input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} /><span>Send me Quarter product updates and partner news. Optional; account emails always arrive.</span></label>
        {error ? <p role="alert" className="q-auth-error">{error}</p> : null}
        <button type="submit" disabled={busy} className="q-button q-button-white q-auth-wide">{busy ? "Setting up…" : "Continue"}</button>
      </form>
    </AuthFrame>
  );
}
