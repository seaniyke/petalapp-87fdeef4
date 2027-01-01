import { describe, expect, it } from "vitest";
import { CUSTOM_FLOOR, PRICE_CAP, PRICE_FLOOR, STANDARD_CAP, customQuote, includedModules, isProductPrice, launchPricing, moduleLocked, modulesOn, standardPrice, standardPriced, upgradeModules, upgradePrice } from "@/lib/quarter-product-price";
import { catalogueFor, offersOf } from "@/lib/quarter-app-catalogue";

describe("the standard launch price", () => {
  it("is $199.99 for the standard app of one kind of product with no added service", () => {
    for (const kind of [null, "akawo", "thrift", "savings", "wallet", "remittance", "crypto"]) expect(standardPrice([], kind)).toBe("199.99");
    expect(PRICE_FLOOR).toBe("199.99");
  });
  it("is $699.99 with everything together", () => {
    expect(standardPrice(["cards", "dollars", "crypto", "rewards"], "wallet")).toBe("699.99");
    expect(STANDARD_CAP).toBe("699.99");
  });
  it("adds each service switched on, and only those", () => {
    expect(standardPrice(["cards"], "akawo")).toBe("349.99");
    expect(standardPrice(["cards", "rewards"], "thrift")).toBe("399.99");
    expect(standardPrice(["cards", "dollars"], "thrift")).toBe("499.99");
    expect(standardPrice(["rewards"], null)).toBe("249.99");
    expect(standardPrice(["cards", "cards", "nonsense"], null)).toBe("349.99");
  });
  it("never charges a crypto or remittance product for the crypto it cannot work without", () => {
    expect(includedModules("crypto")).toEqual(["crypto"]);
    expect(standardPrice(["crypto"], "crypto")).toBe("199.99");
    expect(standardPrice(["crypto"], "remittance")).toBe("199.99");
    expect(standardPrice(["crypto"], "thrift")).toBe("349.99");
    expect(standardPrice(["cards", "dollars", "crypto", "rewards"], "crypto")).toBe("549.99");
  });
  it("reads what is switched on: nothing saved for parts means every part", () => {
    expect(modulesOn({ parts: null, rewards: false })).toEqual(["cards", "dollars", "crypto"]);
    expect(modulesOn({ parts: [], rewards: false })).toEqual([]);
    expect(modulesOn({ parts: ["cards"], rewards: true })).toEqual(["cards", "rewards"]);
    expect(launchPricing({ parts: [], rewards: false, product_type: "akawo" }).price).toBe("199.99");
    expect(launchPricing({ parts: null, rewards: true, product_type: null }).price).toBe("699.99");
    expect(launchPricing({ parts: ["cards"], rewards: true, product_type: "thrift" }).charged.map((c) => [c.module, c.usd])).toEqual([["cards", "150.00"], ["rewards", "50.00"]]);
  });
  it("is paid on Launch and Build, not by a business adding Quarter to its own product", () => {
    expect([standardPriced("launch"), standardPriced("build"), standardPriced("embed"), standardPriced(null)]).toEqual([true, true, false, false]);
  });
});

describe("adding a service after going live", () => {
  it("costs only what was not paid for", () => {
    expect(upgradeModules([], ["cards"], "akawo")).toEqual(["cards"]);
    expect(upgradePrice(upgradeModules([], ["cards"], "akawo"))).toBe("150.00");
    expect(upgradeModules(["cards"], ["cards", "rewards"], "akawo")).toEqual(["rewards"]);
    expect(upgradePrice(upgradeModules(["cards"], ["cards", "dollars", "crypto", "rewards"], "akawo"))).toBe("350.00");
    // Starting at $199.99 and adding everything later comes to the same $699.99.
    expect(199.99 + Number(upgradePrice(upgradeModules([], ["cards", "dollars", "crypto", "rewards"], "wallet")))).toBeCloseTo(699.99, 2);
  });
  it("owes nothing for what the product's kind includes, or when it went live before services were priced", () => {
    expect(upgradeModules([], ["crypto"], "crypto")).toEqual([]);
    expect(upgradeModules(null, ["cards", "dollars", "crypto", "rewards"], null)).toEqual([]);
  });
  it("locks an unpaid service only for a live business that paid a launch price", () => {
    expect(moduleLocked({ status: "active", launch_scope: [], product_type: "akawo" }, "cards")).toBe(true);
    expect(moduleLocked({ status: "active", launch_scope: ["cards"], product_type: "akawo" }, "cards")).toBe(false);
    expect(moduleLocked({ status: "testing", launch_scope: [], product_type: "akawo" }, "cards")).toBe(false);
    expect(moduleLocked({ status: "active", launch_scope: null, product_type: null }, "cards")).toBe(false);
    expect(moduleLocked({ status: "active", launch_scope: [], product_type: "crypto" }, "crypto")).toBe(false);
  });
});

describe("a custom app's quote", () => {
  it("starts at $299.99 and never passes $2,999.99", () => {
    expect([0, 5, 12].map(customQuote)).toEqual(["299.99", "299.99", "299.99"]);
    expect(customQuote(10_000)).toBe("2999.99");
    expect([CUSTOM_FLOOR, PRICE_CAP]).toEqual(["299.99", "2999.99"]);
  });
  it("rises with what the app has to show and do, never falls, and always ends in 9.99", () => {
    let last = 0;
    for (let n = 0; n <= 80; n++) {
      const q = customQuote(n);
      expect(isProductPrice(q)).toBe(true);
      expect(Number(q)).toBeGreaterThanOrEqual(last);
      last = Number(q);
    }
    expect(Number(customQuote(16))).toBeGreaterThan(Number(customQuote(12)));
  });
  it("quotes more for a product with more in it", () => {
    const parts = (p: Parameters<typeof offersOf>[0], rewards = false) => { const c = catalogueFor(offersOf(p, rewards)); return c.reads.length + c.asks.length; };
    const akawo = Number(customQuote(parts({ parts: [], akawo: true, product_type: "akawo" })));
    const everything = Number(customQuote(parts({ parts: null, thrift: true, savings: true, akawo: true, product_type: "wallet" }, true)));
    expect(akawo).toBeGreaterThanOrEqual(299.99);
    expect(everything).toBeGreaterThan(akawo);
    expect(everything).toBeLessThanOrEqual(2999.99);
  });
  it("gives no quote when what it has to do is not known", () => {
    expect([null, undefined, "12", -1, Number.NaN].map(customQuote)).toEqual(Array(5).fill(null));
  });
});
