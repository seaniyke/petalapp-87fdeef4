import { describe, expect, it } from "vitest";
import { linkRequestBody, linkedPartner, openingRequest, readLinkAsk, readOpening } from "../rails/custard";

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

describe("linking a business whose owner already has a Custard AI account", () => {
  it("asks only for a confirmed owner email, with Quarter's own id as the reference", () => {
    expect(linkRequestBody({ id: ID, email: " Amara@LumenPay.example.com ", emailConfirmed: true })).toEqual({ owner: { email: "amara@lumenpay.example.com" }, external_id: ID, websites: ["usequarter.com"], reserve: true });
    expect(linkRequestBody({ id: ID, email: "amara@lumenpay.example.com", emailConfirmed: false })).toBeNull();
    expect(linkRequestBody({ id: "not-an-id", email: "amara@lumenpay.example.com", emailConfirmed: true })).toBeNull();
    expect(linkRequestBody({ id: ID, email: "nobody", emailConfirmed: true })).toBeNull();
  });
  it("reads an open request as asked, already linked as linked, and everything else as try later", () => {
    expect(readLinkAsk(201, { ok: true, created: true, request: { status: "pending" } })).toEqual({ kind: "asked" });
    expect(readLinkAsk(200, { ok: true, created: false, request: { status: "pending" } })).toEqual({ kind: "asked" });
    expect(readLinkAsk(409, { ok: false, error: "already_linked" })).toEqual({ kind: "linked" });
    expect(readLinkAsk(429, { ok: false, error: "declined_recently" })).toEqual({ kind: "later", code: "declined_recently" });
    expect(readLinkAsk(200, { ok: true, request: { status: "approved", workspace_id: WS } })).toEqual({ kind: "later", code: "status_200" });
    expect(readLinkAsk(null, null)).toEqual({ kind: "later", code: "unreached" });
  });
  it("counts a link only when Custard AI's list names this very business once", () => {
    const row = { workspace_id: WS.toUpperCase(), external_id: ID, mode: "default", staff: [{ id: "11111111-1111-4222-8333-444455556666", role: "support" }, { id: STAFF, role: "receptionist" }] };
    expect(linkedPartner({ partners: [row] }, ID)).toEqual({ workspace: WS, staff: STAFF, mode: "default" });
    expect(linkedPartner({ partners: [{ ...row, staff: [{ id: STAFF, role: "support" }] }] }, ID)).toEqual({ workspace: WS, staff: STAFF, mode: "default" });
    expect(linkedPartner({ partners: [{ ...row, staff: undefined }] }, ID)).toEqual({ workspace: WS, staff: null, mode: "default" });
    expect(linkedPartner({ partners: [{ ...row, external_id: "someone-else" }] }, ID)).toBeNull();
    expect(linkedPartner({ partners: [{ ...row, workspace_id: "abc" }] }, ID)).toBeNull();
    expect(linkedPartner({ partners: [row, { ...row, workspace_id: STAFF }] }, ID)).toBeNull();
    expect(linkedPartner(null, ID)).toBeNull();
  });
});
