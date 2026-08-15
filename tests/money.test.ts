import { describe, expect, it } from "vitest";
import { costBasis, realizedProfit, splitInstallment } from "../lib/money";

describe("splitInstallment", () => {
  it("sums to principal with floor remainder on the last month", () => {
    const parts = splitInstallment(100_000, 3);
    expect(parts).toEqual([33_333, 33_333, 33_334]);
    expect(parts.reduce((sum, n) => sum + n, 0)).toBe(100_000);
  });

  it("keeps even splits when principal divides cleanly", () => {
    const parts = splitInstallment(93_000, 3);
    expect(parts).toEqual([31_000, 31_000, 31_000]);
    expect(parts.reduce((sum, n) => sum + n, 0)).toBe(93_000);
  });
});

describe("realizedProfit", () => {
  it("lost profit is the negative cost basis", () => {
    const deal = {
      cost_amount: 90_000,
      ship_in_amount: 3_000,
      extra_cost: 4_000,
    };
    expect(realizedProfit({ status: "lost", sell_price: 0, sell_fee: 0, ...deal })).toBe(
      -97_000,
    );
    expect(realizedProfit({ status: "lost", sell_price: 0, sell_fee: 0, ...deal })).toBe(
      0 - costBasis(deal),
    );
  });

  it("sold profit is sell minus fee minus cost basis", () => {
    expect(
      realizedProfit({
        status: "sold",
        sell_price: 120_000,
        sell_fee: 0,
        cost_amount: 90_000,
        ship_in_amount: 3_000,
        extra_cost: 4_000,
      }),
    ).toBe(23_000);
  });
});
