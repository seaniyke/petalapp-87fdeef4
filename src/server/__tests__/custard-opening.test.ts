import { describe, expect, it } from "vitest";
import { openingRequest, readOpening } from "../rails/custard";

const ID = "7b0c1f6e-0f0a-4c57-9a55-0d6c6b8f2a11", WS = "a36ca2de-1111-4222-8333-444455556666", STAFF = "0fe9f05f-1111-4222-8333-444455556666";
const founder = { id: ID, name: "Lumen Pay", brief: "A savings app for market traders", email: "Amara@LumenPay.example.com", emailConfirmed: true, ownerName: "Amara Diallo" };

describe("opening a new founder's business in Custard AI", () => {
  it("sends the business, its confirmed owner, what they are building and Quarter's own id as the reference", () => {
    expect(openingRequest(founder)).toEqual({
      name: "Lumen Pay", owner: { email: "amara@lumenpay.example.com", name: "Amara Diallo" }, external_id: ID, brief: "A savings app for market traders",
      country: "NG", timezone: "Africa/Lagos", language: "en", websites: ["usequarter.com"], reserve: true,
    });
  });
  it("sends nothing for an email nobody confirmed, a business that has not said what it is building, or no name", () => {
    expect(openingRequest({ ...founder, emailConfirmed: false })).toBeNull();
    expect(openingRequest({ ...founder, brief: null })).toBeNull();
    expect(openingRequest({ ...founder, name: " " })).toBeNull();
    expect(openingRequest({ ...founder, email: "not-an-email" })).toBeNull();
  });
  const ok = { ok: true, created: true, partner: { workspace_id: WS, external_id: ID }, executive: { id: STAFF, name: "John" }, staff: [{ id: STAFF, name: "Abigail", role: "receptionist" }] };
  it("counts a business as opened on a new answer and on a repeat of the same request", () => {
    expect(readOpening(201, ok, ID)).toEqual({ kind: "opened", workspace: WS, staff: STAFF });
    expect(readOpening(200, { ...ok, created: false, staff: [] }, ID)).toEqual({ kind: "opened", workspace: WS, staff: null });
  });
  it("never links an answer that names another business or a malformed workspace", () => {
    expect(readOpening(201, { ...ok, partner: { workspace_id: WS, external_id: "someone-else" } }, ID).kind).toBe("later");
    expect(readOpening(201, { ...ok, partner: { workspace_id: "abc", external_id: ID } }, ID).kind).toBe("later");
    expect(readOpening(201, { ...ok, ok: false }, ID).kind).toBe("later");
  });
  it("treats an owner who already has a Custard AI account as waiting to be linked, and anything else as try later", () => {
    expect(readOpening(409, { error: "owner_has_account" }, ID)).toEqual({ kind: "has_account" });
    expect(readOpening(409, { error: "external_id_in_use" }, ID)).toEqual({ kind: "later", code: "external_id_in_use" });
    expect(readOpening(404, null, ID)).toEqual({ kind: "later", code: "status_404" });
    expect(readOpening(null, null, ID)).toEqual({ kind: "later", code: "unreached" });
  });
});
