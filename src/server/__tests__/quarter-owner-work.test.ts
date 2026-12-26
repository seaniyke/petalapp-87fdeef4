import { beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({ adminConnect: vi.fn(), from: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  let validator = (d: unknown) => d;
  const chain = { middleware: () => chain, inputValidator: (v: (d: unknown) => unknown) => { validator = v; return chain; }, handler: (h: (v: unknown) => unknown) => (v: { data?: unknown }) => h({ ...v, data: validator(v.data) }) };
  return chain;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: fake.from } }));
vi.mock("@/server/rails/connect.server", () => ({ adminConnect: fake.adminConnect }));
import { quarterOwnerConnect, quarterOwnerConnectResolve, quarterOwnerRequests } from "@/lib/quarter-owner.functions";
const call = async (fn: unknown, admin: boolean, data?: unknown) => (fn as (v: unknown) => Promise<any>)({ data, context: { userId: "owner", supabase: { rpc: vi.fn(async () => ({ data: admin })) } } });
const id = "a9379a65-a273-4d32-8b66-3bba565dbe67";
beforeEach(() => vi.clearAllMocks());
describe("Quarter owner work", () => {
  it("refuses another business owner before reading private requests or payments", async () => {
    expect((await call(quarterOwnerRequests, false, { page: 1 })).ok).toBe(false);
    expect((await call(quarterOwnerConnect, false)).ok).toBe(false);
    expect((await call(quarterOwnerConnectResolve, false, { kind: "refunds", id, status: "successful" })).ok).toBe(false);
    expect(fake.from).not.toHaveBeenCalled();
    expect(fake.adminConnect).not.toHaveBeenCalled();
  });
  it("reads review lists only through the existing Connect handler", async () => {
    fake.adminConnect.mockResolvedValue(new Response(JSON.stringify({ payouts: [{ id }], refunds: [], reviews: [] })));
    expect((await call(quarterOwnerConnect, true)).payouts).toEqual([{ id }]);
    expect(fake.adminConnect.mock.calls[0]?.slice(1)).toEqual(["GET", ["admin", "connect"]]);
  });
  it("records the confirmed bank result without resending money", async () => {
    fake.adminConnect.mockResolvedValue(new Response("{}"));
    expect((await call(quarterOwnerConnectResolve, true, { kind: "refunds", id, status: "failed" })).ok).toBe(true);
    const args = fake.adminConnect.mock.calls[0];
    expect(args?.slice(1)).toEqual(["PATCH", ["admin", "connect", "refunds", id]]);
    expect(await args?.[0].json()).toEqual({ status: "failed" });
  });
  it("requires a bank result and rejects unknown actions", async () => {
    await expect(call(quarterOwnerConnectResolve, true, { kind: "refunds", id })).rejects.toThrow();
    await expect(call(quarterOwnerConnectResolve, true, { kind: "send", id, status: "successful" })).rejects.toThrow();
    expect(fake.adminConnect).not.toHaveBeenCalled();
  });
});
