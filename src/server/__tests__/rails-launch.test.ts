import { describe, expect, it } from "vitest";
import { LAUNCH_FEE_USD, PREVIEW_CUSTOMER_LIMIT, isPreview, launchFeeWords, launchPaid, launchRef, mayOpenCustomer, previewSlots } from "@/server/rails/launch";
import { payLaunch } from "@/server/rails/launch.server";

/**
 * Going live: the fee the owner settled on 18 Dec 2026, the ten-account preview cap, and the one charge per
 * business. These are the rules the studio, the address form and the bank's sign-up all read.
 */
describe("going live", () => {
  it("costs the fee the owner settled, with the domain's own price named as separate", () => {
    expect(LAUNCH_FEE_USD).toBe("39.99");
    expect(launchFeeWords()).toBe("$39.99 in credit, plus your domain's own price");
  });

  it("lets a preview open ten customer accounts and no more", () => {
    expect(PREVIEW_CUSTOMER_LIMIT).toBe(10);
    expect(previewSlots("testing", 0)).toBe(10);
    expect(previewSlots("testing", 9)).toBe(1);
    expect(previewSlots("testing", 10)).toBe(0);
    expect(previewSlots("testing", 40)).toBe(0);
  });

  it("puts no cap on a business that is live", () => {
    expect(previewSlots("active", 500)).toBeNull();
    expect(mayOpenCustomer("active", 500)).toBe(true);
  });

  it("refuses one more account only once the preview is full", () => {
    expect(mayOpenCustomer("testing", 9)).toBe(true);
    expect(mayOpenCustomer("testing", 10)).toBe(false);
  });

  it("treats a business with no customer count yet as empty, not full", () => {
    expect(previewSlots("testing", null)).toBe(10);
    expect(mayOpenCustomer("testing", undefined)).toBe(true);
  });

  it("marks a business paid only when the launch has a time on it", () => {
    expect(launchPaid({ launch_paid_at: null })).toBe(false);
    expect(launchPaid({})).toBe(false);
    expect(launchPaid({ launch_paid_at: "2026-12-18T18:00:00.000Z" })).toBe(true);
  });

  it("names the charge one per business, ever", () => {
    expect(launchRef("abc")).toBe("launch:abc");
    expect(launchRef("abc")).toBe(launchRef("abc"));
    expect(launchRef("abc")).not.toBe(launchRef("def"));
  });

  it("calls only a business still in test mode a preview", () => {
    expect(isPreview("testing")).toBe(true);
    expect(isPreview("active")).toBe(false);
    expect(isPreview("suspended")).toBe(false);
  });
});

/** The database settles the fee in one call; these check the studio is told the truth about each answer. */
describe("paying the launch fee", () => {
  const sbReturning = (result: unknown, error: unknown = null) => ({ rpc: async () => ({ data: result, error }) });

  it("takes the fee once and marks the business paid", async () => {
    const sb = sbReturning({ status: "paid", paid_at: "2026-12-18T18:00:00Z" });
    await expect(payLaunch(sb, { id: "abc", launch_paid_at: null })).resolves.toEqual({ ok: true, already: false, paid_at: "2026-12-18T18:00:00Z" });
  });

  it("tells a business that already paid without asking the database again", async () => {
    let called = 0;
    const sb = { rpc: async () => { called += 1; return { data: null, error: null }; } };
    await expect(payLaunch(sb, { id: "abc", launch_paid_at: "2026-12-18T18:00:00Z" })).resolves.toMatchObject({ ok: true, already: true });
    expect(called).toBe(0);
  });

  it("refuses a business whose credit cannot cover the fee, naming what it has", async () => {
    const out = await payLaunch(sbReturning({ status: "insufficient", balance: 4 }), { id: "abc", launch_paid_at: null });
    expect(out).toMatchObject({ ok: false, code: "insufficient_credit" });
    expect((out as { message: string }).message).toContain("$4.00");
  });

  it("returns the earlier result when the fee was already taken", async () => {
    await expect(payLaunch(sbReturning({ status: "already", paid_at: "2026-12-18T17:00:00Z" }), { id: "abc", launch_paid_at: null }))
      .resolves.toMatchObject({ ok: true, already: true });
  });

  it("changes nothing when the database cannot settle", async () => {
    await expect(payLaunch(sbReturning(null, { message: "boom" }), { id: "abc", launch_paid_at: null }))
      .resolves.toMatchObject({ ok: false, code: "not_charged" });
  });
});
