import { describe, expect, it } from "vitest";
import { clampPSAPop } from "./psaPop";

// collectibles-hq#136 R23: the Settings section keeps the four PSA population values inside their ranges.
describe("clampPSAPop", () => {
  it("uses the defaults when the block is absent", () => {
    expect(clampPSAPop(undefined)).toEqual({ enabled: false, daily_cap: 40, stale_days: 14, fresh_days: 7 });
  });
  it("clamps the cap to 0..100", () => {
    expect(clampPSAPop({ enabled: true, daily_cap: 150, stale_days: 14, fresh_days: 7 }).daily_cap).toBe(100);
    expect(clampPSAPop({ enabled: true, daily_cap: -1, stale_days: 14, fresh_days: 7 }).daily_cap).toBe(0);
    expect(clampPSAPop({ enabled: true, daily_cap: 0, stale_days: 14, fresh_days: 7 }).daily_cap).toBe(0);
    expect(clampPSAPop({ enabled: true, daily_cap: 25, stale_days: 14, fresh_days: 7 }).daily_cap).toBe(25);
  });
  it("clamps both day counts to 1..365", () => {
    const r = clampPSAPop({ enabled: false, daily_cap: 40, stale_days: 0, fresh_days: 999 });
    expect(r.stale_days).toBe(1);
    expect(r.fresh_days).toBe(365);
  });
  it("keeps the switch as given", () => {
    expect(clampPSAPop({ enabled: true, daily_cap: 40, stale_days: 14, fresh_days: 7 }).enabled).toBe(true);
  });
});
