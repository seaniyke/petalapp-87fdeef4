import { beforeEach, describe, expect, it, vi } from "vitest";
import { signUp } from "../rails/quarter-auth.server";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../rails/quarter-resend.server", () => ({ sendQuarterEmail: send }));

function backend() {
  const generateLink = vi.fn().mockResolvedValue({ data: {
    properties: { hashed_token: "signup-proof" }, user: { id: "new-user", email_confirmed_at: null },
  }, error: null });
  const updateUserById = vi.fn().mockResolvedValue({ error: null });
  return { rpc: vi.fn().mockResolvedValue({ data: true, error: null }), auth: { admin: { generateLink, updateUserById } } };
}

describe("Quarter signup confirmation proof", () => {
  beforeEach(() => { vi.clearAllMocks(); send.mockResolvedValue({ ok: true, id: "mail-id" }); });

  it("emails only the new proof issued after the final password update", async () => {
    const sb = backend();
    sb.auth.admin.generateLink.mockResolvedValueOnce({ data: { properties: { hashed_token: "invalidated-proof" }, user: { id: "new-user", email_confirmed_at: null } }, error: null });
    expect(await signUp(sb, "founder@example.com", "signup-password", "https://usequarter.com", null)).toEqual({ ok: true });
    expect(sb.auth.admin.generateLink).toHaveBeenCalledTimes(2);
    expect(sb.auth.admin.generateLink).toHaveBeenLastCalledWith({ type: "signup", email: "founder@example.com", password: "signup-password" });
    expect(sb.auth.admin.updateUserById).toHaveBeenCalledExactlyOnceWith("new-user", { password: "signup-password" });
    expect(sb.auth.admin.updateUserById.mock.invocationCallOrder[0]).toBeLessThan(sb.auth.admin.generateLink.mock.invocationCallOrder[1]!);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ to: "founder@example.com", kind: "auth", html: expect.stringContaining("https://usequarter.com/confirm-email?token_hash=signup-proof") });
    expect(send.mock.calls[0]?.[0].html).not.toContain("invalidated-proof");
  });

  it("does not send an email when the proof cannot be generated", async () => {
    const sb = backend();
    sb.auth.admin.generateLink.mockResolvedValue({ data: null, error: { code: "weak_password", message: "Weak password" } });
    expect(await signUp(sb, "founder@example.com", "signup-password", "https://usequarter.com", null)).toEqual({ ok: false, code: "password" });
    expect(send).not.toHaveBeenCalled();
  });

  it("does not report signup success when the confirmation email is refused", async () => {
    send.mockResolvedValue({ ok: false, code: "provider_refused" });
    expect(await signUp(backend(), "founder@example.com", "signup-password", "https://usequarter.com", null)).toEqual({ ok: false, code: "unavailable" });
  });

  it("sends nothing if issuing the final proof fails", async () => {
    const sb = backend();
    sb.auth.admin.generateLink.mockResolvedValueOnce({ data: { properties: { hashed_token: "first-proof" }, user: { id: "new-user", email_confirmed_at: null } }, error: null }).mockResolvedValueOnce({ data: null, error: { message: "Unavailable" } });
    expect(await signUp(sb, "founder@example.com", "signup-password", "https://usequarter.com", null)).toEqual({ ok: false, code: "unavailable" });
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps what the visitor typed on the front page against the new, unconfirmed account", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = { ...backend(), from: vi.fn().mockReturnValue({ upsert }) };
    expect(await signUp(sb, "founder@example.com", "signup-password", "https://usequarter.com", null, "  A thrift app for market traders  ")).toEqual({ ok: true });
    expect(sb.from).toHaveBeenCalledExactlyOnceWith("quarter_saved_progress");
    expect(upsert.mock.calls[0]?.[0]).toMatchObject({ user_id: "new-user", place: "setup", data: { idea: "A thrift app for market traders", path: "build", picked: false } });
  });

  it("writes nothing to an account that is already confirmed, and a failed keep never fails the sign-up", async () => {
    const confirmed = { ...backend(), from: vi.fn() };
    confirmed.auth.admin.generateLink.mockResolvedValue({ data: { properties: { hashed_token: "proof" }, user: { id: "old-user", email_confirmed_at: "2026-12-01T00:00:00Z" } }, error: null });
    await signUp(confirmed, "founder@example.com", "signup-password", "https://usequarter.com", null, "A thrift app for market traders");
    expect(confirmed.from).not.toHaveBeenCalled();
    const broken = { ...backend(), from: vi.fn(() => { throw new Error("down"); }) };
    expect(await signUp(broken, "founder@example.com", "signup-password", "https://usequarter.com", null, "A thrift app for market traders")).toEqual({ ok: true });
  });
});
