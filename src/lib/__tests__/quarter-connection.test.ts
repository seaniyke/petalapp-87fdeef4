import { describe, expect, it } from "vitest";
import { connectionView } from "../quarter-connection";

const fresh = { status: "testing", usedKey: false, webhook: false, productState: null, productUrl: null };
describe("connected product experience", () => {
  it("keeps setup available for an unconnected product", () => {
    expect(connectionView(fresh).showPrompt).toBe(true);
  });
  it("does not make a connected business copy a prompt", () => {
    expect(connectionView({ ...fresh, status: "active", usedKey: true, webhook: true })).toEqual({ built: false, connected: true, showPrompt: false, live: true });
  });
  it("does not make a delivered Petal product copy a prompt", () => {
    expect(connectionView({ ...fresh, productState: "ready", productUrl: "https://example.com" }).showPrompt).toBe(false);
  });
  it("never calls an unpaid testing product live just because it is built", () => {
    expect(connectionView({ ...fresh, productState: "ready", productUrl: "https://example.com" }).live).toBe(false);
  });
  it("does not mistake a planned build or an unused key for a connection", () => {
    expect(connectionView({ ...fresh, webhook: true, productState: "building", productUrl: "https://example.com" }).showPrompt).toBe(true);
  });
});