import { describe, expect, it } from "vitest";
import { DEFAULT_SELL_FEES, sellFees, sellFeesError } from "./sellFees";

describe("sellFees", () => {
  it("fills absent keys with the defaults", () => {
    expect(sellFees(undefined)).toEqual(DEFAULT_SELL_FEES);
    expect(sellFees({ fanatics_bin_fee_pct: 0.05 })).toEqual({ ...DEFAULT_SELL_FEES, fanatics_bin_fee_pct: 0.05 });
  });
});

describe("sellFeesError", () => {
  it("accepts the defaults", () => {
    expect(sellFeesError(DEFAULT_SELL_FEES)).toBeNull();
  });
  it.each([
    ["ebay_fee_tax_pct", 0.6],
    ["ebay_fee_tax_pct", -0.01],
    ["fanatics_bin_fee_pct", 1.1],
    ["fanatics_bin_high_fee_pct", -0.1],
    ["fanatics_bin_high_at_pct", 0.99],
    ["fanatics_bin_high_at_pct", 3.5],
    ["fanatics_auction_bonus_pct", 0.16],
    ["cgc_fanatics_grading_cents", -1],
    ["cgc_fanatics_inbound_cents", -1],
    ["cgc_fanatics_turnaround_days", -1],
  ] as const)("rejects %s = %s", (k, v) => {
    expect(sellFeesError({ ...DEFAULT_SELL_FEES, [k]: v })).not.toBeNull();
  });
  it.each([
    ["fanatics_bin_high_at_pct", 1],
    ["fanatics_bin_high_at_pct", 3],
    ["fanatics_auction_bonus_pct", 0.15],
    ["cgc_fanatics_grading_cents", 0],
  ] as const)("accepts the edge %s = %s", (k, v) => {
    expect(sellFeesError({ ...DEFAULT_SELL_FEES, [k]: v })).toBeNull();
  });
});
