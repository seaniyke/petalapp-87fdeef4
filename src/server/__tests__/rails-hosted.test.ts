import { describe, expect, it } from "vitest";
import {
  MAX_ACCOUNT_SESSION_MINUTES, brandColor, embedOrigin, frameAncestors, hostedAccount, hostedActivity, hostedCards, hostedHistory, onColor, sessionMinutes,
  showsWallet, supportAgent, upgradeState,
} from "../rails/hosted";
import { SessionInput } from "../rails/verification";

describe("what a hosted session may be opened for", () => {
  it("accepts viewing, support, payments (PIN-guarded) and the assistant, and nothing else", () => {
    const id = "7a1c37cb-640b-4aeb-8678-37c6a3e2a2ad";
    expect(SessionInput.safeParse({ customer_id: id, capabilities: ["identity", "account", "cards", "support"] }).success).toBe(true);
    expect(SessionInput.safeParse({ customer_id: id, capabilities: ["account", "payments", "assistant"] }).success).toBe(true);
    for (const cap of ["transfers", "bills", "withdraw", "admin"]) expect(SessionInput.safeParse({ customer_id: id, capabilities: [cap] }).success).toBe(false);
  });
  it("keeps a link that shows money to two hours at most", () => {
    expect(MAX_ACCOUNT_SESSION_MINUTES).toBe(120);
    expect(sessionMinutes(["identity"], 1440)).toBe(1440);
    expect(sessionMinutes(["identity", "account"], 1440)).toBe(120);
    expect(sessionMinutes(["cards"], 600)).toBe(120);
    expect(sessionMinutes(["account"], 30)).toBe(30);
  });
  it("keeps the identity page for identity alone and shows the wallet for anything more", () => {
    expect(showsWallet(["identity"])).toBe(false);
    expect(showsWallet(["identity", "support"])).toBe(true);
    expect(showsWallet(["support"])).toBe(true);
    expect(showsWallet(["account"])).toBe(true);
    expect(showsWallet(["cards", "identity"])).toBe(true);
    expect(showsWallet(null)).toBe(false);
  });
});

describe("a partner's look and where its pages may appear", () => {
  it("takes a six-digit colour and picks readable text for it", () => {
    expect(brandColor("#006B68")).toBe("#006b68");
    for (const bad of ["006B68", "#06B", "red", "#006B68; background:url(x)", null]) expect(brandColor(bad)).toBeNull();
    expect(onColor("#006b68")).toBe("#ffffff");
    expect(onColor("#ffe066")).toBe("#111111");
  });
  it("allows framing only by exact https websites the partner listed", () => {
    expect(embedOrigin("https://app.getmonex.app")).toBe("https://app.getmonex.app");
    for (const bad of ["http://app.getmonex.app", "https://app.getmonex.app/wallet", "https://*.getmonex.app", "https://user:pw@getmonex.app", "javascript:alert(1)", "*", 7]) expect(embedOrigin(bad)).toBeNull();
    expect(frameAncestors([])).toBe("frame-ancestors 'none'");
    expect(frameAncestors(null)).toBe("frame-ancestors 'none'");
    expect(frameAncestors(["*", "http://x.example"])).toBe("frame-ancestors 'none'");
    expect(frameAncestors(["https://a.example", "https://a.example", "*", "https://b.example; script-src *"])).toBe("frame-ancestors https://a.example");
  });
  it("accepts a plain Custard agent ID only", () => {
    expect(supportAgent(" agent_42 ")).toBe("agent_42");
    for (const bad of ['a"><script>', "", "has space", null]) expect(supportAgent(bad)).toBeNull();
  });
});

describe("what the customer is shown", () => {
  it("shows the available balance and account, and no balance at all when it is unreadable", () => {
    expect(hostedAccount({ available_balance: "4975.00", ledger_balance: "5000.00", account_number: "5018968664", account_name: "Ada Okafor", bank: "Safe Haven MFB", can_debit: true }))
      .toEqual({ account_number: "5018968664", account_name: "Ada Okafor", bank: "Safe Haven MFB", balance: "4975.00", currency: "ngn" });
    expect(hostedAccount(null)).toBeNull();
    expect(hostedAccount({ available_balance: "abc" })).toBeNull();
  });
  it("shows ten lines of activity, with reference and balance after only for a signed-in customer, never an id or a channel", () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({ id: `t${i}`, reference: "REF", direction: i % 2 ? "debit" : "credit", amount: "100.00", narration: "", balance_after: "9.00", channel: "NIP", at: "2026-12-16T10:00:00Z" }));
    const out = hostedActivity(rows);
    expect(out).toHaveLength(10);
    expect(out[0]).toEqual({ direction: "credit", amount: "100.00", narration: "Money in", at: "2026-12-16T10:00:00Z", type: "Money in" });
    expect(hostedActivity(rows, 10, true)[0]).toEqual({ direction: "credit", amount: "100.00", narration: "Money in", at: "2026-12-16T10:00:00Z", type: "Money in", reference: "REF", balance_after: "9.00" });
    expect(JSON.stringify(hostedActivity(rows, 10, true))).not.toMatch(/t0|NIP|channel|"id"/);
    expect(JSON.stringify(out)).not.toMatch(/t0|NIP|channel|"id"/);
    expect(hostedActivity([{ direction: "debit", amount: "500.00", narration: "Airtime-08031234567", category: "airtime", at: null }])[0]).toMatchObject({ type: "Airtime" });
    expect(hostedActivity([{ direction: "credit", amount: "500.00", narration: "Returned", is_reversal: true }])[0]).toMatchObject({ type: "Reversal", reversal: true });
    expect(hostedActivity([{ direction: "debit", amount: "1.00", narration: "x", reference: null, balance_after: null }], 10, true)[0]).toEqual({ direction: "debit", amount: "1.00", narration: "x", at: null, type: "Money out" });
    expect(out[1]!.narration).toBe("Money out");
    expect(hostedActivity(undefined)).toEqual([]);
  });
  it("pages the full history by the bank's own count, with references only for a signed-in customer", () => {
    const rows = Array.from({ length: 29 }, (_, i) => ({ id: `t${i}`, reference: `REF${i}`, direction: "debit", amount: "100.00", narration: "To Ada", channel: "NIP", at: "2026-12-16T10:00:00Z" }));
    const first = hostedHistory({ data: rows, pagination: { total: 75 } }, 0, true);
    expect(first.lines).toHaveLength(29);
    expect(first.more).toBe(true);
    expect(first.lines[0]).toMatchObject({ reference: "REF0" });
    expect(hostedHistory({ data: rows, pagination: { total: 75 } }, 1, true).more).toBe(true);
    expect(hostedHistory({ data: rows, pagination: { total: 75 } }, 2, true).more).toBe(false);
    expect(hostedHistory({ data: rows }, 0, true).more).toBe(false);
    const shared = hostedHistory({ data: rows, pagination: { total: 29 } }, 0, false);
    expect(JSON.stringify(shared)).not.toMatch(/REF|t0|NIP/);
    expect(hostedHistory({ data: null }, 0, true)).toEqual({ lines: [], more: false });
  });
  it("shows a card by its masked number only", () => {
    expect(hostedCards([{ id: "c1", brand: "verve", masked_pan: "5061 **** **** 1234", currency: "NGN", status: "active", expiry_month: 4, expiry_year: 2029, sudo_card_id: "x", customer_id: "u" }]))
      .toEqual([{ brand: "verve", masked_pan: "5061 **** **** 1234", currency: "ngn", status: "active", expiry: "04/29" }]);
  });
  it("offers the upgrade only when there is a next step this page can take", () => {
    const hosted = { via: "hosted_session" };
    expect(upgradeState(null, null, false, true)).toBe("top");
    expect(upgradeState({ via: "bank_identity" }, null, false, true)).toBe("bank_first");
    expect(upgradeState(hosted, null, false, true)).toBe("available");
    expect(upgradeState(hosted, null, true, true)).toBe("declined");
    expect(upgradeState(hosted, { status: "pending" }, false, true)).toBe("in_progress");
    expect(upgradeState(hosted, { status: "in_review" }, false, true)).toBe("in_review");
    expect(upgradeState(hosted, null, false, false)).toBe("off");
    expect(upgradeState(hosted, { status: "in_review" }, false, false)).toBe("in_review");
  });
});
