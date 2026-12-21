import { describe, expect, it } from "vitest";
import { breaksEven, compareMissingLast } from "./gradeEvCompare";
import { DEFAULT_GRADING, cgcMath } from "./grading";

describe("gradeEvCompare", () => {
  it("marks a CGC 10 breaking even at exactly cost after fees, not one cent less (R21)", () => {
    const s = { ...DEFAULT_GRADING, feeCents: 1100, extraCents: 50, sellFeePct: 0 };
    const base = { rawCents: 2000, pristineCents: null, nineCents: 600, nineFromFloor: true, gem: 1, pristine: 0, nine: 0, total: 4 };
    const even = cgcMath({ ...base, tenCents: 3150 }, s); // 20 + 11 + 0.50
    expect(even.prem10Cents).toBe(0);
    expect(breaksEven(even.prem10Cents)).toBe(true);
    const short = cgcMath({ ...base, tenCents: 3149 }, s);
    expect(short.prem10Cents).toBe(-1);
    expect(breaksEven(short.prem10Cents)).toBe(false);
    expect(breaksEven(null)).toBe(false);
  });

  it("sorts missing values last in both directions (R22)", () => {
    const vals = [5, null, 9, undefined, -2];
    expect([...vals].sort((a, b) => compareMissingLast(a, b))).toEqual([9, 5, -2, null, undefined]);
    expect([...vals].sort((a, b) => compareMissingLast(a, b, "asc")).slice(0, 3)).toEqual([-2, 5, 9]);
  });
});
