import { describe, expect, it } from "vitest";
import { tickerOf } from "../rails/router.server";

describe("Quidax ticker shape", () => {
  it("reads the ticker nested under the pair name", () => {
    const d = { data: { usdtngn: { ticker: { last: 1447.99, buy: 1446.5, sell: 1447.99 }, at: 1 } } };
    expect(tickerOf(d, "usdtngn").last).toBe(1447.99);
  });
  it("still reads the older flat shape", () => {
    expect(tickerOf({ data: { ticker: { last: "5" } } }, "btcngn").last).toBe("5");
  });
});
