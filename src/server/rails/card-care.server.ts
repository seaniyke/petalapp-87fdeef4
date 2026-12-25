/**
 * What happens to a naira card after it is made (rules in card-controls.ts): its limits and where it works, the
 * payments it refused, reports about a payment, the card's sign-in step for online payments, its starting PIN by
 * text, and closing it for good. Every route is for a card the router already found for this business.
 */
import { CardCloseInput, CardControlsInput, CardDisputeInput, CardDisputeUpdate, DISPUTE_UNSETTLED, cardAuthorization, cardClosed, disputeStatus, idOf, mergeControls, plainRefusal, publicDispute, readControls, sudoControlsPayload } from "./card-controls";
import { cardAccountId, ngnSettlementAccountId, pinChanged, providerSpendable, publicCard, sudoDone, sudoFailure } from "./cards";
import { sudo } from "./providers.server";
import type { UsdCardDeps } from "./usd-cards.server";

type Deps = Pick<UsdCardDeps, "json" | "err" | "body">;
type Partner = { id: string };
const enc = encodeURIComponent;
const stamp = () => new Date().toISOString();
/** Statuses and the card maker's words with numbers and emails removed; never what was sent. */
const note = (what: string, p: Partner, card: any, r: { status: number; data?: any }) => { const f = sudoFailure(r); console.warn(`[rails] ${what}`, JSON.stringify({ partner: p.id, card: card.id, http: f.http, body_status: f.body_status, note: f.note })); return f; };

async function liveCard(card: any): Promise<any | null> {
  const r = await sudo("GET", `/cards/${enc(card.sudo_card_id)}`);
  return sudoDone(r) && r.data?.data?._id ? r.data.data : null;
}

/** Returns null for a path this file does not answer, so the router carries on. */
export async function cardCareRoute(req: Request, m: string, seg: readonly string[], p: Partner, card: any, sb: any, d: Deps): Promise<Response | null> {
  const at = (...parts: string[]) => seg.length === parts.length + 2 && parts.every((x, i) => x === "*" || x === seg[i + 2]);

  if (at("controls") && (m === "GET" || m === "PUT")) {
    const live = await liveCard(card);
    if (!live) return d.err(502, "card_unavailable", "The card could not be read. Nothing was changed.");
    const now = readControls(live);
    if (m === "GET") return d.json({ controls: now });
    if (cardClosed(live.status)) return d.err(409, "card_closed", "This card is closed.");
    const b = await d.body(req, CardControlsInput);
    if (b instanceof Response) return b;
    const next = mergeControls(now, b);
    if ("error" in next) return d.err(400, "invalid_controls", next.error);
    // The card maker asks for the card's status with every change, so the one it has now is sent back unchanged.
    const r = await sudo("PUT", `/cards/${enc(card.sudo_card_id)}`, { status: String(live.status) === "inactive" ? "inactive" : "active", spendingControls: sudoControlsPayload(next) });
    if (!sudoDone(r)) {
      const f = note("card controls not changed", p, card, r);
      return plainRefusal(r) ? d.err(422, "card_controls_refused", f.message ?? "The card's controls were not changed.") : d.err(502, "card_controls_unconfirmed", "The change could not be confirmed. Read the card's controls before trying again.");
    }
    // What is reported is what the card really has, read back rather than assumed from the request.
    const seen = r.data?.data?.spendingControls ? r.data.data : await liveCard(card);
    return seen ? d.json({ controls: readControls(seen) }) : d.json({ controls: next, live: false });
  }

  if (m === "GET" && at("authorizations")) {
    const u = new URL(req.url);
    const page = Math.max(0, Math.floor(Number(u.searchParams.get("page") ?? 0)) || 0);
    const limit = Math.min(100, Math.max(1, Math.floor(Number(u.searchParams.get("limit") ?? 25)) || 25));
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    for (const k of ["from", "to"]) { const v = u.searchParams.get(k); if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) qs.set(k === "from" ? "fromDate" : "toDate", v); }
    const r = await sudo("GET", `/cards/${enc(card.sudo_card_id)}/authorizations?${qs}`);
    if (!sudoDone(r) || !Array.isArray(r.data?.data)) return d.err(502, "card_authorizations_unavailable");
    const total = Number(r.data?.pagination?.total ?? r.data.data.length) || 0;
    return d.json({ data: (r.data.data as any[]).map((o) => cardAuthorization(o, card)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }

  if (m === "GET" && at("disputes")) {
    const { data, error } = await sb.from("rails_card_disputes").select("*").eq("partner_id", p.id).eq("card_id", card.id).order("created_at", { ascending: false }).limit(50);
    if (error) return d.err(503, "disputes_unavailable");
    const rows = await refresh(sb, data ?? []);
    return d.json({ data: rows.map(publicDispute) });
  }
  if (m === "POST" && at("disputes")) return fileDispute(req, p, card, sb, d);
  if (m === "PUT" && at("disputes", "*")) {
    const id = seg[3] ?? "";
    const b = await d.body(req, CardDisputeUpdate);
    if (b instanceof Response) return b;
    const { data: row } = /^[0-9a-f-]{36}$/i.test(id) ? await sb.from("rails_card_disputes").select("*").eq("id", id).eq("partner_id", p.id).eq("card_id", card.id).maybeSingle() : { data: null };
    if (!row) return d.err(404, "not_found");
    if (!row.sudo_dispute_id) return d.err(409, "dispute_being_submitted", "This report is still being submitted. Try again shortly.");
    const r = await sudo("PUT", `/cards/disputes/${enc(row.sudo_dispute_id)}`, { reason: b.reason, explanation: b.explanation });
    if (!sudoDone(r)) {
      const f = note("card dispute not updated", p, card, r);
      return plainRefusal(r) ? d.err(422, "dispute_refused", f.message ?? "The report was not changed.") : d.err(502, "dispute_unconfirmed", "The change could not be confirmed. Read the report before trying again.");
    }
    const { data: saved } = await sb.from("rails_card_disputes").update({ reason: b.reason, explanation: b.explanation, status: disputeStatus(r.data?.data?.status ?? row.status), updated_at: stamp() }).eq("id", row.id).select("*").single();
    return d.json({ dispute: publicDispute(saved ?? { ...row, reason: b.reason, explanation: b.explanation }) });
  }

  // The extra sign-in step for online payments. Asking again for a card that already has it changes nothing.
  if (m === "POST" && at("2fa")) {
    const r = await sudo("PUT", `/cards/${enc(card.sudo_card_id)}/enroll2fa`);
    if (sudoDone(r) && r.data?.data?.is2FAEnrolled !== false) return d.json({ two_factor_enrolled: true });
    const f = note("card 2FA not enrolled", p, card, r);
    return plainRefusal(r) ? d.err(422, "card_2fa_refused", f.message ?? "The card was not enrolled.") : d.err(502, "card_2fa_unconfirmed", "The card could not be confirmed as enrolled. Read the card before trying again.");
  }

  // The PIN the card was made with, texted to the cardholder's own phone by the card maker. Quarter never sees it.
  if (m === "POST" && at("pin", "resend")) {
    const live = await liveCard(card);
    if (!live) return d.err(502, "card_unavailable", "The card could not be read. Nothing was sent.");
    if (pinChanged(live) === true) return d.err(409, "card_pin_already_changed", "This card's PIN was changed, so the starting PIN no longer works. Change the PIN with the current one instead.");
    const r = await sudo("PUT", `/cards/${enc(card.sudo_card_id)}/send-pin`);
    if (sudoDone(r) && r.data?.data?.sent !== false) return d.json({ sent: true });
    const f = note("card PIN not texted", p, card, r);
    return plainRefusal(r) ? d.err(422, "card_pin_not_sent", f.message ?? "The PIN was not sent.") : d.err(502, "card_pin_send_unconfirmed", "The text could not be confirmed. Wait a few minutes before asking again.");
  }

  if (m === "POST" && at("close")) return closeCard(req, p, card, sb, d);
  return null;
}

/** Brings waiting reports up to date with the card maker, a few at a time; a failed read leaves a report as it was. */
async function refresh(sb: any, rows: any[]): Promise<any[]> {
  const due = rows.filter((r) => r.sudo_dispute_id && Date.now() - Date.parse(r.updated_at) > 60_000 && Date.now() - Date.parse(r.created_at) < 45 * 86_400_000).slice(0, 8);
  await Promise.all(due.map(async (row) => {
    const r = await sudo("GET", `/cards/disputes/${enc(row.sudo_dispute_id)}`).catch(() => null);
    if (!r || !sudoDone(r) || !r.data?.data?._id) return;
    const status = disputeStatus(r.data.data.status), at = stamp();
    const { error } = await sb.from("rails_card_disputes").update({ status, updated_at: at }).eq("id", row.id);
    if (!error) { row.status = status; row.updated_at = at; }
  }));
  return rows;
}

/** Finds a report the card maker already holds for a payment, so one payment is never reported twice. Undefined when its list cannot be read. */
async function findAtProvider(transactionId: string): Promise<any | null | undefined> {
  const r = await sudo("GET", "/cards/disputes?page=0&limit=100").catch(() => null);
  if (!r || !sudoDone(r) || !Array.isArray(r.data?.data)) return undefined;
  return (r.data.data as any[]).find((x) => idOf(x?.transaction) === transactionId) ?? null;
}

/**
 * POST /cards/:id/disputes. The payment must be this card's own; a row is kept before the card maker is asked, so a
 * repeat or a second caller finds the first report instead of filing another.
 */
async function fileDispute(req: Request, p: Partner, card: any, sb: any, d: Deps): Promise<Response> {
  const b = await d.body(req, CardDisputeInput);
  if (b instanceof Response) return b;
  const t = await sudo("GET", `/cards/transactions/${enc(b.transaction_id)}`);
  if (!sudoDone(t) || !t.data?.data?._id) return plainRefusal(t) ? d.err(404, "transaction_not_found", "That payment was not found on this card.") : d.err(502, "card_transactions_unavailable", "The payment could not be read. Nothing was reported.");
  if (idOf(t.data.data.card) !== card.sudo_card_id) return d.err(404, "transaction_not_found", "That payment was not found on this card.");
  if (!(Number(t.data.data.amount) < 0)) return d.err(409, "not_disputable", "Only a payment made with the card can be reported.");

  const fresh = { partner_id: p.id, customer_id: card.customer_id, card_id: card.id, sudo_transaction_id: b.transaction_id, reason: b.reason, explanation: b.explanation, status: "sending" };
  let { data: row, error } = await sb.from("rails_card_disputes").insert(fresh).select("*").single();
  if (error?.code === "23505") {
    const { data: held } = await sb.from("rails_card_disputes").select("*").eq("sudo_transaction_id", b.transaction_id).eq("partner_id", p.id).maybeSingle();
    if (!held) return d.err(409, "dispute_exists", "This payment was already reported.");
    if (!(DISPUTE_UNSETTLED as readonly string[]).includes(held.status)) return d.json({ dispute: publicDispute(held), replayed: true });
    // A report that never got a clear answer: the card maker's own list decides whether it was filed.
    if (Date.now() - Date.parse(held.updated_at) < 60_000) return d.json({ dispute: publicDispute(held), replayed: true }, 202);
    const found = await findAtProvider(b.transaction_id);
    if (found === undefined) return d.json({ dispute: publicDispute(held), replayed: true }, 202);
    if (found) {
      const { data: saved } = await sb.from("rails_card_disputes").update({ sudo_dispute_id: idOf(found), status: disputeStatus(found.status), updated_at: stamp() }).eq("id", held.id).select("*").single();
      return d.json({ dispute: publicDispute(saved ?? held), replayed: true });
    }
    // Not on the card maker's list: this caller takes the row over (only one can) and files it with the words given now.
    const { data: claimed } = await sb.from("rails_card_disputes").update({ status: "sending", reason: b.reason, explanation: b.explanation, updated_at: stamp() }).eq("id", held.id).eq("updated_at", held.updated_at).select("*").maybeSingle();
    if (!claimed) return d.json({ dispute: publicDispute(held), replayed: true }, 202);
    row = claimed; error = null;
  }
  if (error || !row) return d.err(503, "disputes_unavailable", "The report could not be saved. Nothing was sent.");

  const r = await sudo("POST", "/cards/disputes", { transactionId: b.transaction_id, reason: b.reason, explanation: b.explanation });
  if (sudoDone(r) && r.data?.data?._id) {
    const { data: saved } = await sb.from("rails_card_disputes").update({ sudo_dispute_id: String(r.data.data._id), status: disputeStatus(r.data.data.status), updated_at: stamp() }).eq("id", row.id).select("*").single();
    return d.json({ dispute: publicDispute(saved ?? { ...row, status: "submitted" }) }, 201);
  }
  const f = note("card dispute not filed", p, card, r);
  if (plainRefusal(r)) {
    // Refused outright, so nothing was filed and the payment can be reported again.
    await sb.from("rails_card_disputes").delete().eq("id", row.id);
    return d.err(422, "dispute_refused", f.message ?? "The report was not accepted.");
  }
  const { data: kept } = await sb.from("rails_card_disputes").update({ status: "unconfirmed", updated_at: stamp() }).eq("id", row.id).select("*").single();
  return d.json({ dispute: publicDispute(kept ?? { ...row, status: "unconfirmed" }), reconciliation_required: true }, 202);
}

/**
 * POST /cards/:id/close. A closed card never comes back, so a card that still holds money is refused (freeze it
 * instead) and the card is called closed only when the card maker says so.
 */
async function closeCard(req: Request, p: Partner, card: any, sb: any, d: Deps): Promise<Response> {
  const b = await d.body(req, CardCloseInput);
  if (b instanceof Response) return b;
  if (cardClosed(card.status)) return d.json({ card: { ...publicCard(card), balance: null }, closed: true, replayed: true });
  if (card.status === "pending") return d.err(409, "card_not_ready", "This card is still being made.");
  const live = await liveCard(card);
  if (!live) return d.err(502, "card_unavailable", "The card could not be read. Nothing was changed.");
  const done = async () => {
    const { data: row } = await sb.from("rails_cards").update({ status: "canceled", updated_at: stamp() }).eq("id", card.id).select("*").single();
    return d.json({ card: { ...publicCard(row ?? { ...card, status: "canceled" }), balance: null }, closed: true });
  };
  if (cardClosed(live.status)) return done();

  if (card.funding !== "account") {
    // Money on its way to the card (float or prepaid) would be owed to a card that can no longer take it.
    const { data: loading, error } = await sb.from("rails_transactions").select("id").eq("partner_id", p.id).eq("kind", "card_topup").eq("status", "pending").eq("details->>card_id", card.id).limit(1);
    if (error) return d.err(503, "balance_unavailable", "The card's balance could not be read. Nothing was changed.");
    if (loading?.length) return d.err(409, "card_load_in_progress", "Money is still on its way to this card. Close it once that has settled.");
  }
  if (card.funding === "float") {
    const { floatCardBalance } = await import("./card-float.server");
    const left = await floatCardBalance(sb, card.id);
    if (left === null) return d.err(503, "balance_unavailable", "The card's balance could not be read. Nothing was changed.");
    if (Number(left) > 0) return d.err(409, "card_has_balance", "This card still holds money. Freeze it instead, or spend what is left before closing it.");
  } else if (card.funding !== "account") {
    const account = cardAccountId(live);
    const bal = account ? await sudo("GET", `/accounts/${enc(account)}/balance`) : null;
    const left = bal && sudoDone(bal) ? providerSpendable(bal.data?.data) : null;
    if (left === null) return d.err(503, "balance_unavailable", "The card's balance could not be read. Nothing was changed.");
    if (Number(left) > 0) return d.err(409, "card_has_balance", "This card still holds money. Freeze it instead, or spend what is left before closing it.");
  }

  let credit = process.env["SUDO_DEBIT_ACCOUNT_ID"] ?? null;
  if (!credit) { const a = await sudo("GET", "/accounts?type=account&page=0&limit=50"); credit = a.ok ? ngnSettlementAccountId(a.data) : null; }
  if (!credit) return d.err(503, "cards_not_configured", "No naira settlement account found for cards.");
  const r = await sudo("PUT", `/cards/${enc(card.sudo_card_id)}`, { status: "canceled", cancellationReason: b.reason, creditAccountId: credit });
  if (sudoDone(r)) return done();
  const f = note("card not closed", p, card, r);
  if (plainRefusal(r)) return d.err(422, "card_close_refused", f.message ?? "The card was not closed.");
  // No clear answer: the card itself says whether it is closed.
  const again = await liveCard(card);
  if (again && cardClosed(again.status)) return done();
  return d.err(502, "card_close_unconfirmed", "The card could not be confirmed as closed. Read the card before trying again.");
}
