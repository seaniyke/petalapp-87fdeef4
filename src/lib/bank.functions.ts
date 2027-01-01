import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, getRequest, setCookie, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";

/**
 * A business's standalone bank and the payments on any hosted page. The customer is known either by the session
 * link in the page address (`token`, opened by the business) or by the sign-in cookie they got from an emailed
 * code on the business's banking address. Money never moves without the customer's PIN.
 */
// The shapes are checked again, with the full rules, on the server (src/server/rails/bank.ts).
const Email = z.string().trim().toLowerCase().email().max(200);
const Code = z.string().regex(/^\d{6}$/);
const Pin = z.string().regex(/^\d{4}$/);
const Slug = z.object({ slug: z.string().max(60).optional() });
const Tok = z.object({ token: z.string().min(1).max(80).optional() });

async function open() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { servedHost } = await import("@/server/rails/bank");
  const req = getRequest(), at = new URL(req.url);
  // On a business's own domain name the page arrives through Quarter's edge router, which names the address asked for.
  const host = servedHost(at.host, req.headers.get("x-forwarded-host"));
  const url = host === at.hostname.toLowerCase() ? req.url : `https://${host}${at.pathname}${at.search}`;
  return { sb: supabaseAdmin as any, url, host };
}
/** The session to act for: the link's token when the page has one, otherwise the signed-in customer's cookie. */
async function tokenOf(given: string | undefined): Promise<string> {
  if (given) return given;
  const { SESSION_COOKIE } = await import("@/server/rails/bank");
  return getCookie(SESSION_COOKIE) ?? "";
}

function cookieOptions(host: string, maxAge: number) {
  // The editor's preview shows the page inside a frame, where only a cross-site cookie is kept.
  const framed = /(^|\.)lovable\.(app|dev)$/.test(host.split(":")[0] ?? "") || host.startsWith("localhost");
  return { httpOnly: true, secure: true, sameSite: framed ? ("none" as const) : ("lax" as const), path: "/", maxAge };
}

/** The first screen of a business's bank: its name and colour, and the customer's account when they are signed in. */
export const getBank = createServerFn({ method: "POST" })
  .inputValidator((d) => Slug.parse(d))
  .handler(async ({ data }) => {
    const { sb, host } = await open();
    const { siteFor, publicSite, customerSession } = await import("@/server/rails/bank.server");
    const site = await siteFor(sb, data.slug ? { slug: data.slug } : { host });
    if (!site) return { site: null, wallet: null };
    // A business whose app now lives on its own domain name: its short link on Quarter's address leads there.
    const { movedTo } = await import("@/server/rails/bank");
    const moved = data.slug ? movedTo(site, host) : null;
    if (moved) return { site: null, wallet: null, moved };
    const token = await tokenOf(undefined);
    if (!(await customerSession(sb, token, site))) {
      // A business still testing shows a practice version of its app: the real levels and the parts it switched on, no customers and no money.
      if (site.status !== "testing") {
        // Whether the sign-up asks for a friend's invite code: only when this business rewards invites.
        const { data: program } = await sb.from("rails_reward_programs").select("enabled, referral").eq("partner_id", site.id).maybeSingle();
        return { site: publicSite(site), wallet: null, invites: program?.enabled === true && (program.referral as { on?: unknown } | null)?.on === true };
      }
      const { practiceSetupFor } = await import("@/server/rails/bank.server");
      return { site: publicSite(site), wallet: null, practice: await practiceSetupFor(sb, site) };
    }
    const { hostedPage } = await import("@/server/rails/hosted.server");
    const { forwardToPartner } = await import("@/server/rails/router.server");
    const page = await hostedPage(token, sb, forwardToPartner);
    return { site: publicSite(site), wallet: page.kind === "wallet" ? page.wallet : null };
  });

// An email address or a username; which one, and whether it is well formed, is decided on the server (signInId).
const Who = z.string().trim().min(3).max(200);

export const bankRequestCode = createServerFn({ method: "POST" })
  .inputValidator((d) => Slug.extend({ id: Who }).parse(d))
  .handler(async ({ data }) => {
    const { sb, host, url } = await open();
    const { siteFor, requestSignIn, emailOrigin } = await import("@/server/rails/bank.server");
    const { signInId } = await import("@/server/rails/bank");
    const site = await siteFor(sb, data.slug ? { slug: data.slug } : { host });
    const id = signInId(data.id);
    if (!id) return { ok: false, shape: true };
    if (!site) return { ok: false };
    return requestSignIn(sb, site, id, emailOrigin(url));
  });

export const bankVerifyCode = createServerFn({ method: "POST" })
  .inputValidator((d) => Slug.extend({ id: Who, code: Code }).parse(d))
  .handler(async ({ data }) => {
    const { sb, host } = await open();
    const { siteFor, verifySignIn } = await import("@/server/rails/bank.server");
    const { signInId } = await import("@/server/rails/bank");
    const site = await siteFor(sb, data.slug ? { slug: data.slug } : { host });
    const id = signInId(data.id);
    const made = site && id ? await verifySignIn(sb, site, id, data.code) : null;
    if (!made) return { ok: false as const };
    // No account with this email yet: the confirmed email carries on into opening one.
    if ("signup" in made) return { ok: true as const, signup: made.signup };
    const { SESSION_COOKIE } = await import("@/server/rails/bank");
    setCookie(SESSION_COOKIE, made.token, cookieOptions(host, made.maxAge));
    return { ok: true as const, signup: null };
  });

/** Signing in with Google on Quarter's own address: the page hands over the Google sign-in it just completed, and the server checks it. */
export const bankGoogle = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ slug: z.string().min(1).max(60), access_token: z.string().min(20).max(6000) }).parse(d))
  .handler(async ({ data }) => {
    const { sb, host } = await open();
    const { siteFor, googleSignIn } = await import("@/server/rails/bank.server");
    const site = await siteFor(sb, { slug: data.slug });
    const made = site ? await googleSignIn(sb, site, data.access_token) : null;
    if (!made) return { ok: false as const };
    if ("signup" in made) return { ok: true as const, signup: made.signup, first: made.first, last: made.last };
    const { SESSION_COOKIE } = await import("@/server/rails/bank");
    setCookie(SESSION_COOKIE, made.token, cookieOptions(host, made.maxAge));
    return { ok: true as const, signup: null, first: "", last: "" };
  });

/** The signed-in customer chooses or changes their username. */
export const bankSetUsername = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ username: z.string().trim().min(1).max(30) }).parse(d))
  .handler(async ({ data }) => {
    const { sb } = await open();
    const { setUsername } = await import("@/server/rails/bank.server");
    return setUsername(sb, await tokenOf(undefined), data.username);
  });

const Signup = Slug.extend({ signup: z.string().regex(/^qn_[A-Za-z0-9]{40}$/), details: z.record(z.string(), z.unknown()) });

/** Opening an account, step two: name, phone and BVN or NIN. The bank texts its own code to the phone it holds. */
export const bankSignupDetails = createServerFn({ method: "POST" })
  .inputValidator((d) => Signup.parse(d))
  .handler(async ({ data }) => {
    const { sb, host, url } = await open();
    const { siteFor } = await import("@/server/rails/bank.server");
    const { signupIdentity } = await import("@/server/rails/bank-signup.server");
    const site = await siteFor(sb, data.slug ? { slug: data.slug } : { host });
    return site ? signupIdentity(sb, site, data.signup, data.details, url) : { ok: false as const, message: "There's no bank at this address." };
  });

/** Opening an account, step three: the bank's code opens the account and signs the new customer in. */
export const bankSignupFinish = createServerFn({ method: "POST" })
  .inputValidator((d) => Signup.parse(d))
  .handler(async ({ data }) => {
    const { sb, host, url } = await open();
    const { siteFor } = await import("@/server/rails/bank.server");
    const { signupFinish } = await import("@/server/rails/bank-signup.server");
    const site = await siteFor(sb, data.slug ? { slug: data.slug } : { host });
    if (!site) return { ok: false as const, message: "There's no bank at this address." };
    const r = await signupFinish(sb, site, data.signup, data.details, url);
    if (!r.ok) return r;
    const { SESSION_COOKIE } = await import("@/server/rails/bank");
    setCookie(SESSION_COOKIE, r.token, cookieOptions(host, r.maxAge));
    return { ok: true as const };
  });

/** A brand-new customer's first PIN, minutes after their account opened. */
export const bankSetFirstPin = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ pin: Pin }).parse(d))
  .handler(async ({ data }) => {
    const { sb } = await open();
    const { setFirstPin } = await import("@/server/rails/bank.server");
    return setFirstPin(sb, await tokenOf(undefined), data.pin);
  });

/** Bills, cards, crypto and dollars: one door, with each action checked on the server (src/server/rails/bank-actions.server.ts). */
export const bankAct = createServerFn({ method: "POST" })
  .inputValidator((d) => Tok.extend({ slug: z.string().max(60).optional(), action: z.string().regex(/^[a-z]+\.[a-z_]+$/).max(40), input: z.record(z.string(), z.unknown()).optional() }).parse(d))
  .handler(async ({ data }): Promise<any> => {
    setResponseHeader("Cache-Control", "no-store");
    const { sb, url } = await open();
    const { bankAction } = await import("@/server/rails/bank-actions.server");
    const { trustedAppOrigin } = await import("@/server/public-origin");
    const { siteSlug } = await import("@/server/rails/bank");
    const slug = data.slug ? siteSlug(data.slug) : null;
    const back = data.token ? `${trustedAppOrigin(url)}/embed/${encodeURIComponent(data.token)}` : `${trustedAppOrigin(url)}/bank${slug ? `/${slug}` : ""}`;
    return bankAction(sb, await tokenOf(data.token), data.action, data.input ?? {}, url, back);
  });

export const bankSignOut = createServerFn({ method: "POST" }).handler(async () => {
  const { sb, host } = await open();
  const { endSession } = await import("@/server/rails/bank.server");
  const { SESSION_COOKIE } = await import("@/server/rails/bank");
  await endSession(sb, getCookie(SESSION_COOKIE));
  deleteCookie(SESSION_COOKIE, cookieOptions(host, 0));
  return { ok: true };
});

/** Starts the next level check for a customer who signed in themselves, and brings them back to their bank after it. */
export const bankStartUpgrade = createServerFn({ method: "POST" })
  .inputValidator((d) => Slug.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { startHostedUpgrade } = await import("@/server/rails/hosted.server");
    const { forwardToPartner } = await import("@/server/rails/router.server");
    const { trustedAppOrigin } = await import("@/server/public-origin");
    const { siteSlug } = await import("@/server/rails/bank");
    const slug = data.slug ? siteSlug(data.slug) : null;
    return startHostedUpgrade(await tokenOf(undefined), `${trustedAppOrigin(url)}/bank${slug ? `/${slug}` : ""}`, sb, forwardToPartner);
  });

export const hostedSendPinCode = createServerFn({ method: "POST" })
  .inputValidator((d) => Tok.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { sendPinCode, emailOrigin } = await import("@/server/rails/bank.server");
    return sendPinCode(sb, await tokenOf(data.token), emailOrigin(url));
  });

export const hostedSetPin = createServerFn({ method: "POST" })
  .inputValidator((d) => Tok.extend({ code: Code, pin: Pin }).parse(d))
  .handler(async ({ data }) => {
    const { sb } = await open();
    const { setPin } = await import("@/server/rails/bank.server");
    return setPin(sb, await tokenOf(data.token), data.code, data.pin);
  });

export const hostedBanks = createServerFn({ method: "POST" })
  .inputValidator((d) => Tok.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { listBanks } = await import("@/server/rails/bank.server");
    return listBanks(sb, await tokenOf(data.token), url);
  });

const Payment = Tok.extend({ payment: z.record(z.string(), z.unknown()) });

export const hostedPreviewTransfer = createServerFn({ method: "POST" })
  .inputValidator((d) => Payment.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { previewTransfer } = await import("@/server/rails/bank.server");
    return previewTransfer(sb, await tokenOf(data.token), data.payment, url);
  });

export const hostedSendMoney = createServerFn({ method: "POST" })
  .inputValidator((d) => Payment.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { sendMoney } = await import("@/server/rails/bank.server");
    return sendMoney(sb, await tokenOf(data.token), data.payment, url);
  });

export const hostedAirtimeNetworks = createServerFn({ method: "POST" })
  .inputValidator((d) => Tok.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { airtimeNetworks } = await import("@/server/rails/bank.server");
    return airtimeNetworks(sb, await tokenOf(data.token), url);
  });

export const hostedBuyAirtime = createServerFn({ method: "POST" })
  .inputValidator((d) => Payment.parse(d))
  .handler(async ({ data }) => {
    const { sb, url } = await open();
    const { buyAirtime } = await import("@/server/rails/bank.server");
    return buyAirtime(sb, await tokenOf(data.token), data.payment, url);
  });

export const hostedAsk = createServerFn({ method: "POST" })
  .inputValidator((d) => Tok.extend({ text: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const { sb } = await open();
    const { askAssistant } = await import("@/server/rails/assistant.server");
    const { forwardToPartner } = await import("@/server/rails/router.server");
    return askAssistant(sb, await tokenOf(data.token), data.text, forwardToPartner);
  });

// ───── A business's own built app: sign-in handed over, and changes approved, on this sealed address ─────
const Door = Slug.extend({ return: z.string().min(8).max(600), c: z.string().min(1).max(80) });
async function door(slug: string | undefined) {
  const { sb, host, url } = await open();
  const [{ siteFor }, { sealedAddress, quarterOrigin }, { PRACTICE_COOKIE }] = await Promise.all([import("@/server/rails/bank.server"), import("@/server/rails/app-door.server"), import("@/lib/quarter-app-catalogue")]);
  const site = await siteFor(sb, slug ? { slug } : { host });
  const tokens = { session: await tokenOf(undefined), practice: getCookie(PRACTICE_COOKIE) ?? null };
  return { sb, host, url, site, tokens, sealed: site ? sealedAddress(site, quarterOrigin()) ?? "" : "" };
}

/** A built app sent its visitor here to sign in: the way back with a one-time code, or what this page must show first. */
export const appEnter = createServerFn({ method: "POST" })
  .inputValidator((d) => Door.parse(d))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { sb, site, tokens } = await door(data.slug);
    if (!site) return { kind: "refused" as const };
    const { enterApp } = await import("@/server/rails/app-door.server");
    return enterApp(sb, site, tokens, { returnUrl: data.return, challenge: data.c });
  });

/** A testing business's built app: carry on as a practice customer, with practice money and nothing real. */
export const appPractice = createServerFn({ method: "POST" })
  .inputValidator((d) => Door.parse(d))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { sb, host, site } = await door(data.slug);
    if (!site) return { kind: "refused" as const };
    const { enterApp, startPractice } = await import("@/server/rails/app-door.server");
    const made = await startPractice(sb, site);
    if (!made) return { kind: "refused" as const };
    const { PRACTICE_COOKIE } = await import("@/lib/quarter-app-catalogue");
    setCookie(PRACTICE_COOKIE, made.token, cookieOptions(host, made.maxAge));
    return enterApp(sb, site, { practice: made.token }, { returnUrl: data.return, challenge: data.c });
  });

const Proposal = Slug.extend({ token: z.string().min(1).max(60) });
/** What the sealed approval screen shows for a change a built app asked for. */
export const appProposal = createServerFn({ method: "POST" })
  .inputValidator((d) => Proposal.parse(d))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { sb, url, site, tokens, sealed } = await door(data.slug);
    if (!site) return { state: "gone" as const, explained: { title: "There's no bank at this address", body: "Go back to the app and try again.", nothingMoved: true, actions: [] as never[] } };
    const { proposalView } = await import("@/server/rails/app-door.server");
    return proposalView(sb, site, tokens, data.token, url, sealed);
  });

/** The customer's answer: approve with their PIN, or cancel. */
export const appDecide = createServerFn({ method: "POST" })
  .inputValidator((d) => Proposal.extend({ approve: z.boolean(), pin: z.string().max(8).optional() }).parse(d))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { sb, url, site, tokens, sealed } = await door(data.slug);
    if (!site) return { ok: false as const, explained: { title: "There's no bank at this address", body: "Go back to the app and try again.", nothingMoved: true, actions: [] as never[] } };
    const { decide } = await import("@/server/rails/app-door.server");
    return decide(sb, site, tokens, data.token, { approve: data.approve, ...(data.pin ? { pin: data.pin } : {}) }, url, sealed);
  });
