import { describe, expect, it } from "vitest";
import { psa10Explain } from "./psa10Explain";

// R18: say what the two PSA 10 numbers are. The Scraggy example:
// pre-grader 83% -> 76%, tracker gem rate 93% -> 90% (the one EV and max bid use).
describe("psa10Explain", () => {
  it("explains both numbers for the Scraggy example", () => {
    const t = psa10Explain({ psa10_p: 0.76, psa10_prior: 0.83 }, { p10: 0.9, population_p10: 0.93 });
    expect(t).toMatch(/83% → 76%/);
    expect(t).toMatch(/93% → 90%/);
    expect(t.toLowerCase()).toContain("max bid");
    expect(t.toLowerCase()).toContain("gem rate");
  });

  it("says so when the adjusted number equals the pre-grader's", () => {
    const t = psa10Explain({ psa10_p: 0.9, psa10_prior: 0.9 }, { p10: 0.9, population_p10: 0.9 });
    expect(t.toLowerCase()).toContain("gem rate");
    expect(t).not.toMatch(/undefined|NaN/);
  });

  it("copes with missing numbers", () => {
    expect(() => psa10Explain(undefined, undefined)).not.toThrow();
    expect(psa10Explain(undefined, undefined)).not.toMatch(/undefined|NaN/);
  });
});
