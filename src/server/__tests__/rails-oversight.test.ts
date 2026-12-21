import { describe, expect, it } from "vitest";
import { customerFilter, pageOf, paymentFilter, searchWords } from "@/server/rails/oversight";

describe("the owner's search across every business", () => {
  it("takes out anything that could change what a filter means", () => {
    expect(searchWords("ada),status.eq.active,(x")).toBe("ada status.eq.active x");
    expect(customerFilter("a,b)(*%")).not.toMatch(/[()%]|,b/);
    expect(paymentFilter('ref"),id.neq.(1')).toBe("provider_ref.ilike.*ref id.neq. 1*,idempotency_key.ilike.*ref id.neq. 1*".replace(/ /g, ""));
  });
  it("shows everyone when nothing is typed", () => {
    expect([customerFilter(""), customerFilter(undefined), paymentFilter("  ")]).toEqual([null, null, null]);
  });
  it("finds a customer by name, email, phone or exact account number", () => {
    expect(customerFilter("Ada Obi")).toContain("first_name.ilike.*Ada*Obi*");
    expect(customerFilter("ada@x.ng")).toContain("email.ilike.*ada@x.ng*");
    expect(customerFilter("0123456789")).toContain("safehaven_account_number.eq.0123456789");
    expect(customerFilter("ada")).not.toContain("safehaven_account_number");
  });
  it("finds a payment by its own id, its customer or a reference", () => {
    const id = "3f2c1a10-1111-4222-8333-444455556666";
    expect(paymentFilter(id)).toBe(`id.eq.${id},customer_id.eq.${id}`);
    expect(paymentFilter("QTR-991")).toBe("provider_ref.ilike.*QTR-991*,idempotency_key.ilike.*QTR-991*");
  });
  it("never reads a page that does not exist", () => {
    expect([pageOf(3), pageOf(0), pageOf(-1), pageOf(1.5), pageOf("2"), pageOf(99999)]).toEqual([3, 1, 1, 1, 1, 1]);
  });
});
