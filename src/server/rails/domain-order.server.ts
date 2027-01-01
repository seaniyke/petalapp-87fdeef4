/**
 * A business's domain name while going live, with I/O. The choice made in the go-live application becomes one
 * order once the business is live: a name it already has is saved as its address (which registers it for a
 * certificate), and a name bought through Quarter is invoiced, registered with the seller once after payment,
 * pointed at Quarter and then saved the same way. Rules in `src/lib/quarter-domain.ts`.
 *
 * Rails rule "reserve before sending; reconcile, never resend": a paid order is claimed before the seller is
 * asked, and an ask with no answer is only looked up. Anything that cannot finish by itself goes to Quarter's
 * owner; the business's owner is told only that it is being sorted out.
 */
import * as React from "react";
import { DOMAIN_PRICE_USD, usd } from "@/lib/quarter-invoice";
import { cleanName, domainStage, domainWay, orderStep, type DomainView, type Order, type OrderState } from "@/lib/quarter-domain";
import { cleanDraft } from "@/lib/quarter-golive";
import { launchPaid } from "./launch";
import { within } from "./time-box";

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
type Row = Order & { id: string; partner_id: string; hostname: string; years: number; price_usd: string | null; wholesale_cents: number | null; invoice_id: string | null; problem: string | null; updated_at: string };
type Business = { id: string; status: string; site_host: string | null; site_host_status?: string | null; web_host?: string | null; web_host_status?: string | null; launch_paid_at?: string | null };
const BUSINESS = "id, name, status, site_host, site_host_status, web_host, web_host_status, launch_paid_at";
/** How long a finished connection stays on the first screen with its links. */
const SHOWN_DAYS = 14;

/** The seller's answer was an error or missing, so it says nothing about whether the name is free. */
const unanswered = (r: { tier: unknown } | null | undefined) => !r || r.tier === null;

const move = (sb: any, id: string, from: OrderState, patch: Record<string, unknown>) =>
  sb.from("quarter_domain_orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).eq("state", from).select("id").maybeSingle();

/**
 * Whether the domain seller is answering right now. Buying a name is offered only while it is, so nobody is
 * sent into a search that cannot work.
 */
export async function sellerAnswers(): Promise<boolean> {
  try {
    const { checkOne } = await import("@/server/domain-name-api.server");
    return await within(checkOne("quarter-availability-check.com").then((r) => !unanswered(r)), false, 3000);
  } catch { return false; }
}

/** The names a search offers: each with whether it can be bought and what its first year costs. At most four. */
export async function searchNames(query: string) {
  const typed = query.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/[^a-z0-9.-]/g, "");
  if (typed.replace(/\..*$/, "").length < 2) return fail("too_short", "Type at least two letters.");
  try {
    const { searchDomains } = await import("@/server/domain-name-api.server");
    const found = await searchDomains(typed);
    // A seller that did not answer says nothing about a name: never show that as "taken".
    if (found.length > 0 && found.every((r) => unanswered(r))) return fail("unavailable", "We can't search for names right now. If you own one, choose I have one; otherwise decide later and add one once you're live.");
    const names = found.filter((r) => r.tier !== "premium" && !unanswered(r)).map((r) => ({ host: r.hostname, available: r.available && r.priceCents !== null, price: r.available && r.priceCents !== null ? usd(r.priceCents / 100) : null }));
    // The name as typed leads whether or not it is free; after it, only names that can be bought.
    const exact = names.find((n) => n.host === typed), rest = names.filter((n) => n.available && n.host !== typed);
    return { ok: true as const, names: [...(exact ? [exact] : []), ...rest].slice(0, 4) };
  } catch (e) {
    const said = e instanceof Error ? e.message : "";
    if (/letters, numbers/.test(said)) return fail("invalid", "Use letters, numbers and hyphens only.");
    return fail("unavailable", "We can't search for names right now. If you own one, choose I have one; otherwise decide later and add one once you're live.");
  }
}

/** The name a live business chose in its application becomes its order, once. A later removal is never undone by this. */
export async function queueChosenDomain(sb: any, partnerId: string): Promise<boolean> {
  const [{ data: app }, { data: partner }] = await Promise.all([
    sb.from("quarter_applications").select("status, answers").eq("partner_id", partnerId).maybeSingle(),
    sb.from("rails_partners").select("status").eq("id", partnerId).maybeSingle(),
  ]);
  if (!app || app.status !== "approved" || partner?.status !== "active") return false;
  const answers = cleanDraft(app.answers), way = domainWay(answers.domain_way), hostname = cleanName(answers.domain);
  if (!hostname || (way !== "own" && way !== "buy")) return false;
  const { error } = await sb.from("quarter_domain_orders").upsert({ partner_id: partnerId, hostname, way }, { onConflict: "partner_id,hostname", ignoreDuplicates: true });
  return !error;
}

/** Quarter's own owner hears about an order that cannot finish by itself, once per order. */
async function tellQuarter(sb: any, row: Row, why: string): Promise<void> {
  try {
    await within((async () => {
      const { deliver, sent } = await import("./credit-email.server");
      const reference = `quarter-domain-stuck-${row.id}`;
      if (await sent(sb, reference)) return false;
      const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
      const { QuarterDomainStuckEmail, domainStuckSubject } = await import("@/lib/email-templates/quarter-account");
      const { data: business } = await sb.from("rails_partners").select("name").eq("id", row.partner_id).maybeSingle();
      const data = {
        businessName: typeof business?.name === "string" && business.name.trim() ? business.name.trim() : "A business", businessId: row.partner_id, host: row.hostname,
        paid: row.way === "buy" && row.price_usd ? usd(row.price_usd) : null, reason: why.replace(/_/g, " "),
        url: `${(process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "")}/dashboard/businesses`,
      };
      return await deliver(PARTNER_ALERT_RECIPIENT, row.partner_id, reference, domainStuckSubject(data), React.createElement(QuarterDomainStuckEmail, data), "account");
    })(), false);
  } catch { console.warn("quarter domain notice failed"); }
}

async function stop(sb: any, row: Row, why: string): Promise<void> {
  const { data } = await move(sb, row.id, row.state, { state: "problem", problem: why });
  if (data) await tellQuarter(sb, row, why);
}

/** Saves the name as the business's address through the one door for it. True when it is saved. */
async function connect(sb: any, row: Row, business: Business): Promise<"saved" | "refused" | "later"> {
  const { saveAddress } = await import("./console.server");
  const r = await saveAddress(sb, business, { site_host: row.hostname });
  if (r.ok) return "saved";
  return r.code === "address_taken" || r.code === "taken" || r.code === "invalid_settings" ? "refused" : "later";
}

/** Moves one order at most one step. Safe to call from anywhere, any number of times. */
export async function advanceOrder(sb: any, row: Row): Promise<void> {
  const { data: business } = await sb.from("rails_partners").select(BUSINESS).eq("id", row.partner_id).maybeSingle();
  if (!business) return;
  const { data: product, error: unread } = await sb.from("quarter_products").select("id").eq("partner_id", row.partner_id).maybeSingle();
  if (unread) return;
  const built = Boolean(product);
  const step = orderStep(row, { live: business.status === "active", paid: launchPaid(business), built, host: business.site_host ?? null, nowMs: Date.now() });
  const again = () => sb.from("quarter_domain_orders").update({ tries: row.tries + 1, updated_at: new Date().toISOString() }).eq("id", row.id).eq("state", row.state);

  if (step.do === "wait") return;
  if (step.do === "stuck") { await stop(sb, row, "stuck"); return; }
  if (step.do === "close") { await move(sb, row.id, row.state, { state: "closed" }); return; }
  if (step.do === "connect") {
    const done = await connect(sb, row, business);
    if (done === "saved") await move(sb, row.id, "waiting", { state: "connected" });
    else if (done === "refused") await stop(sb, row, "name_not_accepted");
    else await again();
    return;
  }
  if (step.do === "register") {
    if (!row.wholesale_cents) { await stop(sb, row, "price_missing"); return; }
    const api = await import("@/server/domain-name-api.server");
    // The seller must be answering before the order is claimed; a seller that is not says nothing about the name.
    const ahead = await api.checkOne(row.hostname).catch(() => null);
    if (unanswered(ahead)) return;
    // Claimed first: only the caller that moved it out of "paid" asks the seller.
    const { data: mine } = await move(sb, row.id, "paid", { state: "registering", claimed_at: new Date().toISOString() });
    if (!mine) return;
    const claimed = { ...row, state: "registering" as const };
    try {
      const r = await api.registerDomain({ hostname: row.hostname, expectedWholesaleCents: row.wholesale_cents, years: row.years });
      if (r.state === "succeeded" || r.state === "in_progress") await move(sb, row.id, "registering", { state: "registered", registrar_ref: r.links?.resource ?? null, expires_at: r.context?.registration?.expires_at ?? null, tries: 0 });
      else await stop(sb, claimed, `seller_${r.state}`);
    } catch (e) {
      const said = e instanceof Error ? e.message : "";
      // Only these are raised before the seller is asked to register, so nothing was bought. Any other failure
      // may have reached the seller: the order stays claimed and is only looked up.
      if (!/just taken|not registrable|confirm the price|Premium|number of years|Price changed|Registrant contact/i.test(said)) return;
      const release = () => move(sb, row.id, "registering", { state: "paid", claimed_at: null, tries: row.tries + 1 });
      if (/confirm the price|Registrant contact/i.test(said)) { await release(); return; }
      // A refusal counts only when the seller itself says so now; an answer lost on the way is tried again.
      const seen = await api.checkOne(row.hostname).catch(() => null);
      if (unanswered(seen)) await release();
      else await stop(sb, claimed, /taken/i.test(said) ? "name_taken_after_payment" : /Price/i.test(said) ? "price_changed_after_payment" : "name_not_registrable");
    }
    return;
  }
  if (step.do === "lookup") {
    try {
      const { registrationStatus } = await import("@/server/domain-name-api.server");
      const r = await registrationStatus(row.hostname);
      if (r.state === "succeeded" || r.state === "in_progress") await move(sb, row.id, "registering", { state: "registered", expires_at: r.context?.registration?.expires_at ?? null, tries: 0 });
      else await stop(sb, row, "registration_unclear");
    } catch { await stop(sb, row, "registration_unclear"); }
    return;
  }
  // Registered: its records are pointed at Quarter, each once, then it is saved as the business's address.
  try {
    const dns = await import("@/server/domain-name-api.server");
    const now = () => new Date().toISOString();
    if (!row.dns_at) {
      await dns.pointDomainAtPetal(row.hostname);
      await sb.from("quarter_domain_orders").update({ dns_at: now() }).eq("id", row.id);
    }
    if (built && !row.app_dns_at) {
      const target = process.env["CLOUDFLARE_FALLBACK_ORIGIN"];
      if (!target) throw new Error("no_target");
      if (!dns.isTestEnvironment()) await dns.addDnsRecord(row.hostname, { name: "app", type: "CNAME", ttl: 300, values: [target] });
      await sb.from("quarter_domain_orders").update({ app_dns_at: now() }).eq("id", row.id);
    }
  } catch { await again(); return; }
  if (business.site_host && business.site_host !== row.hostname && business.web_host !== row.hostname) { await stop(sb, row, "another_name_in_use"); return; }
  const done = business.site_host ? "saved" : await connect(sb, row, business);
  if (done === "saved") await move(sb, row.id, "registered", { state: "connected" });
  else if (done === "refused") await stop(sb, row, "name_not_accepted");
  else await again();
}

const ORDER = "id, partner_id, hostname, way, state, years, price_usd, wholesale_cents, invoice_id, problem, tries, claimed_at, dns_at, app_dns_at, updated_at";

/** The scheduled pass: names chosen by businesses that have since gone live are queued, and open orders move on. */
export async function sweepDomainOrders(sb: any, now = new Date()): Promise<{ moved: number }> {
  const since = new Date(now.getTime() - 60 * 86_400_000).toISOString();
  const { data: apps } = await sb.from("quarter_applications").select("partner_id").eq("status", "approved").in("answers->>domain_way", ["own", "buy"]).gte("decided_at", since).order("decided_at", { ascending: false }).limit(40);
  for (const a of apps ?? []) await queueChosenDomain(sb, String(a.partner_id)).catch(() => false);
  // Only orders that can move are read, so ones waiting on a payment never crowd the others out: every paid or
  // registered name, and a name the business has once that business is live and has paid for its own address.
  const [{ data: bought }, { data: owned }] = await Promise.all([
    sb.from("quarter_domain_orders").select(ORDER).in("state", ["paid", "registering", "registered"]).order("updated_at", { ascending: true }).limit(20),
    sb.from("quarter_domain_orders").select(`${ORDER}, rails_partners!inner(status, launch_paid_at)`).eq("state", "waiting").eq("way", "own")
      .eq("rails_partners.status", "active").not("rails_partners.launch_paid_at", "is", null).order("updated_at", { ascending: true }).limit(20),
  ]);
  let moved = 0;
  for (const row of [...(bought ?? []), ...(owned ?? [])] as Row[]) { await advanceOrder(sb, row).then(() => { moved++; }, () => undefined); }
  return { moved };
}

/** Moves this business's own orders on now, for the moment a payment lands or its owner is looking. */
export async function advanceFor(sb: any, partnerId: string): Promise<void> {
  await queueChosenDomain(sb, partnerId).catch(() => false);
  const { data } = await sb.from("quarter_domain_orders").select(ORDER).eq("partner_id", partnerId).in("state", ["waiting", "paid", "registering", "registered"]).limit(3);
  for (const row of (data ?? []) as Row[]) await advanceOrder(sb, row).catch(() => undefined);
}

/**
 * Opens the invoice for the name a live business is buying, at the seller's price read now, and returns it to
 * be paid by bank transfer. An invoice already open for it is returned as it is.
 */
export async function payForName(sb: any, partner: Business) {
  if (partner.status !== "active") return fail("approval_required", "This opens once you're live.");
  if (!launchPaid(partner)) return fail("launch_fee_due", "Pay for your own domain name first.");
  const { data: row } = await sb.from("quarter_domain_orders").select(ORDER).eq("partner_id", partner.id).eq("way", "buy").in("state", ["waiting", "invoiced"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!row) return fail("not_found", "There is no domain name waiting to be paid for.");
  const open = async (price: number, wholesale: number) => {
    const { data, error } = await sb.rpc("quarter_open_name_invoice", { p_partner: partner.id, p_order: row.id, p_price: price, p_wholesale: wholesale });
    const done = (data ?? {}) as { status?: string; invoice_id?: string };
    // One business pays for a name at a time.
    if (error && String(error.code) === "23505") return fail("name_held", `Someone else is paying for ${row.hostname} right now. Nothing was charged. Try again later, or use another name under Set up, Domain.`);
    if (error || !done.status) return fail("unavailable", "Your invoice could not be opened just now. Nothing was charged. Try again.");
    if (done.status === "open" && typeof done.invoice_id === "string") return { ok: true as const, invoice: done.invoice_id };
    if (done.status === "already") return fail("already_paid", "That is already paid.");
    return fail("unavailable", "Your invoice could not be opened just now. Nothing was charged. Try again.");
  };
  // An invoice already open keeps its price.
  if (row.state === "invoiced" && row.price_usd && row.wholesale_cents) return open(Number(row.price_usd), Number(row.wholesale_cents));
  let found;
  try { found = await (await import("@/server/domain-name-api.server")).checkOne(row.hostname); }
  catch { return fail("unavailable", "We couldn't check that name just now. Nothing was charged. Try again."); }
  if (unanswered(found)) return fail("unavailable", "We couldn't check that name just now. Nothing was charged. Try again.");
  if (!found.available || found.priceCents === null || found.wholesaleCents === null || found.tier === "premium") {
    await move(sb, row.id, row.state, { state: "closed", problem: "name_taken" });
    return fail("name_taken", `${row.hostname} has just been taken. Nothing was charged. Choose another under Set up, Domain.`);
  }
  return open(found.priceCents / 100, found.wholesaleCents);
}

/** What the first screen shows about the business's domain name, or null when there is nothing to say. */
export async function domainFacts(sb: any, partner: Business): Promise<DomainView | null> {
  if (partner.status !== "active") return null;
  const { data: row, error } = await sb.from("quarter_domain_orders").select(ORDER).eq("partner_id", partner.id).neq("state", "closed").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) return null;
  const order = (row ?? null) as Row | null;
  const hostLive = partner.site_host_status === "active" && (!partner.web_host || partner.web_host_status === "active");
  const stage = domainStage(order, { paid: launchPaid(partner), host: partner.site_host ?? null, hostLive });
  if (!stage) return null;
  // A connection that finished a while ago is no longer news.
  if (stage === "live" && (!order || Date.now() - Date.parse(order.updated_at) > SHOWN_DAYS * 86_400_000)) return null;
  const saved = Boolean(partner.site_host) && (stage === "live" || stage === "records" || (stage === "connecting" && order?.state === "connected"));
  const host = saved ? partner.web_host ?? partner.site_host ?? "" : order?.hostname ?? partner.web_host ?? partner.site_host ?? "";
  if (!host) return null;
  return {
    host, stage, way: order?.way ?? "own",
    web: saved && partner.web_host ? `https://${partner.web_host}` : null, app: saved && partner.site_host ? `https://${partner.site_host}` : null,
    price_usd: stage === "pay" && order?.price_usd ? usd(order.price_usd) : null, invoice: stage === "pay" && order?.state === "invoiced" ? order.invoice_id : null,
  };
}

/** The one-time price of using an own domain name, as words. */
export const domainFee = () => usd(DOMAIN_PRICE_USD);
