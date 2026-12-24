import { describe, expect, it } from "vitest";
import { settingsDiff } from "./settingsDiff";

// R13: saved Settings next to the code's defaults. Read-only; nothing applied.
// Synthetic, loosely typed settings: the function takes plain objects.

const tier = (name: string, fee: number, max = 50000) => ({ name, fee_cents: fee, max_value_cents: max, turnaround_days: 30 });
const defaults = () => ({
  graders: { psa: { name: "PSA", ship_cents: 500, tiers: [tier("Bulk", 3199), tier("Value", 4999), tier("Express", 14999, 250000)] } },
  sell_fee_pct: 0.06, fancash_fee_pct: 0, cash_out_fee_pct: 0.06, sourcing_pct: 0.1,
  auto_prep: { enabled: true, min_roi: 0.2 },
  updated_at: "2026-01-01", updated_by: "a",
});

describe("settingsDiff (R13)", () => {
  it("lists a saved-only 'Value Bulk' tier and a 0% fee next to the defaults", () => {
    const saved = defaults();
    saved.graders.psa.tiers = [tier("Value Bulk", 2500), ...saved.graders.psa.tiers];
    saved.sell_fee_pct = 0;
    const d = settingsDiff(saved as never, defaults() as never);
    const tierRow = d.find((r) => JSON.stringify(r).includes("Value Bulk"));
    expect(tierRow).toBeTruthy();
    expect(JSON.stringify(tierRow)).toMatch(/saved only/i);
    const fee = d.find((r) => r.path.endsWith("sell_fee_pct"));
    expect(fee?.saved).toBe(0);
    expect(fee?.default).toBe(0.06);
    // unchanged values are not listed
    expect(d.find((r) => r.path.endsWith("cash_out_fee_pct"))).toBeUndefined();
  });

  it("lists a default-only tier", () => {
    const saved = defaults();
    saved.graders.psa.tiers = saved.graders.psa.tiers.filter((t) => t.name !== "Value");
    const d = settingsDiff(saved as never, defaults() as never);
    expect(JSON.stringify(d.find((r) => JSON.stringify(r).includes("Value")))).toMatch(/default only/i);
  });

  it("compares fields of tiers present in both, and nested objects", () => {
    const saved = defaults();
    saved.graders.psa.tiers[0].fee_cents = 2999;
    saved.auto_prep.min_roi = 0.5;
    const d = settingsDiff(saved as never, defaults() as never);
    expect(d.some((r) => r.saved === 2999 && r.default === 3199)).toBe(true);
    expect(d.some((r) => r.path.includes("auto_prep") && r.saved === 0.5 && r.default === 0.2)).toBe(true);
  });

  it("gives an empty list for equal settings, ignoring updated_at / updated_by", () => {
    const saved = defaults();
    saved.updated_at = "2026-12-01";
    saved.updated_by = "someone";
    expect(settingsDiff(saved as never, defaults() as never)).toEqual([]);
  });

  it("does not mutate either input", () => {
    const saved = defaults();
    saved.sell_fee_pct = 0;
    const a = JSON.stringify(saved), b = JSON.stringify(defaults());
    settingsDiff(saved as never, defaults() as never);
    expect(JSON.stringify(saved)).toBe(a);
    expect(JSON.stringify(defaults())).toBe(b);
  });
});
