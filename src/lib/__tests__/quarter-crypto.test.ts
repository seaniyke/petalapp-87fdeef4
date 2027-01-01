import { describe, expect, it } from "vitest";
import { cryptoWorth, holdings, wantsCrypto } from "../quarter-crypto";
import { archetype, archetypeOf, includedLine } from "../quarter-archetypes";
import { leadOf } from "../quarter-thrift";
import { wantsRemit } from "../quarter-remit";
import { productPrompt } from "@/server/rails/product";
import { offersOf } from "../quarter-app-catalogue";

describe("crypto exchange product type", () => {
  it("is recognised from a founder's own words and opens on the wallet", () => {
    const starter = "I want to build a crypto app where customers buy and sell USDT and USDC with naira, receive crypto, and auto-convert to their bank account. Help me build it with Quarter.";
    expect(wantsCrypto(starter)).toBe(true);
    expect(wantsRemit(starter)).toBe(false);
    expect(archetypeOf(starter)?.key).toBe("crypto");
    expect(wantsCrypto("A digital bank for traders in Aba")).toBe(false);
    expect(archetype("crypto")?.built).toBe(true);
    expect(leadOf({ product_type: "crypto" })).toBe("crypto");
    expect(includedLine({ product_type: "crypto" })).toContain("crypto wallet");
  });
  it("values only the coins that have a price, and never counts naira as crypto", () => {
    const list = holdings([{ coin: "usdt", balance: "100" }, { coin: "btc", balance: "0.002" }, { coin: "ngn", balance: "5000" }, { coin: "eth", balance: "0" }, { coin: "sol", balance: "2" }],
      [{ coin: "usdt", buy: "1560", sell: "1500" }, { coin: "btc", buy: "160000000", sell: "150000000" }]);
    expect(list.map((h) => h.coin)).toEqual(["btc", "usdt", "sol"]);
    expect(list.find((h) => h.coin === "sol")?.naira).toBeNull();
    expect(cryptoWorth(list)).toBe(450000);
    expect(cryptoWorth(holdings(null, []))).toBe(0);
  });
  it("the website is told what the product does and what it must never promise", () => {
    const p = productPrompt({ name: "Coinly", brief: "A crypto exchange", parts: ["crypto"], bank: "https://usequarter.com/bank/coinly", crypto: true, offers: offersOf({ product_type: "crypto", parts: ["crypto"] }) });
    expect(p).toContain("crypto wallet");
    expect(p).toContain("Never promise a price, a profit or a time");
  });
});
