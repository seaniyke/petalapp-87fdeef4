import { afterEach, describe, expect, it, vi } from "vitest";
import { sendCustomerMail } from "../rails/customer-mail.server";
import { emailCustomerAlert } from "../rails/customer-alert.server";

const mocks = vi.hoisted(() => ({ sendOwn: vi.fn(), render: vi.fn() }));
vi.mock("../rails/partner-email.server", () => ({ hasOwnSender: (p: any) => Boolean(p.email_key && p.email_from), sendOwn: mocks.sendOwn }));
vi.mock("@react-email/components", () => ({ render: mocks.render }));
vi.mock("@/lib/email-templates/registry", () => ({ TEMPLATES: { "customer-alert": { component: () => null, subject: "Receipt" }, "customer-sign-in-code": { component: () => null, subject: "Code" } } }));
const logo = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/petal-images/quarter/0c619308-f625-4ceb-9fa3-b3173d524aff/logo-842bbdffa1653964.png";
const partner = { id: "p1", name: "Monex", logo_url: logo };
const mail = { to: "customer@example.test", templateName: "customer-alert", templateData: { logoUrl: "https://untrusted.example/logo.png" }, reference: "test-receipt", kind: "bill" as const };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("removing the sender key still sends through Quarter with the saved logo", async () => {
  vi.stubEnv("BUILDER_SHARED_SECRET", "test-internal-only");
  const fetch = vi.fn().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);
  expect(await sendCustomerMail(partner, mail, "http://localhost:8080")).toBe(true);
  const data = JSON.parse(fetch.mock.calls[0]?.[1].body);
  expect(data.templateData.logoUrl).toBe(logo);
  expect(mocks.sendOwn).not.toHaveBeenCalled();
});

it("does not pass caller-chosen logos when the business has no saved logo", async () => {
  vi.stubEnv("BUILDER_SHARED_SECRET", "test-internal-only");
  const fetch = vi.fn().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);
  await sendCustomerMail({ id: "p1", name: "Monex" }, mail, "http://localhost:8080");
  expect(JSON.parse(fetch.mock.calls[0]?.[1].body).templateData.logoUrl).toBe(null);
});

it.each(["customer-alert", "customer-sign-in-code"])("passes the saved logo to the own-sender renderer for %s", async (templateName) => {
  vi.stubEnv("BUILDER_SHARED_SECRET", "test-internal-only");
  mocks.render.mockResolvedValue("rendered email");
  mocks.sendOwn.mockResolvedValue({ ok: true, id: "provider-test-id" });
  expect(await sendCustomerMail({ ...partner, email_key: "test-encrypted-placeholder", email_from: "hello@example.test" }, { ...mail, templateName }, "http://localhost:8080")).toBe(true);
  expect(mocks.render.mock.calls[0]?.[0].props.logoUrl).toBe(logo);
});

describe("the partner switch, independent of sender keys", () => {
  it("silences a successful airtime receipt before reaching either mail sender", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const sb = { from: (table: string) => {
      const query: any = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: table === "rails_partners" ? { ...partner, customer_alerts_enabled: false } : { id: "c1", email: "customer@example.test", pooled: false } }) };
      return query;
    } };
    expect(await emailCustomerAlert(sb, { id: "tx1", partner_id: "p1", customer_id: "c1", kind: "vas_airtime", status: "successful", currency: "ngn", amount: "100", fee: "0" })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.sendOwn).not.toHaveBeenCalled();
  });
});
