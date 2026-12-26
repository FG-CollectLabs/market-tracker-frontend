import { describe, expect, it } from "vitest";
import { DEFAULT_SALES_DROP, salesDropError } from "./salesDrop";

// R7/R8: same ranges as the backend. Synthetic values only.
describe("salesDropError", () => {
  it("defaults are 0.5 / 4 / 500 and pass", () => {
    expect(DEFAULT_SALES_DROP).toEqual({ drop_pct: 0.5, baseline_weeks: 4, min_weekly_sales: 500 });
    expect(salesDropError(DEFAULT_SALES_DROP)).toBeNull();
  });

  it.each([
    [{ drop_pct: 0.01 }, true],
    [{ drop_pct: 0.99 }, true],
    [{ drop_pct: 0 }, false],
    [{ drop_pct: 1 }, false],
    [{ drop_pct: 1.2 }, false],
    [{ baseline_weeks: 1 }, true],
    [{ baseline_weeks: 26 }, true],
    [{ baseline_weeks: 0 }, false],
    [{ baseline_weeks: 27 }, false],
    [{ baseline_weeks: 2.5 }, false],
    [{ min_weekly_sales: 0 }, true],
    [{ min_weekly_sales: -1 }, false],
  ])("%j valid=%s", (patch, ok) => {
    const err = salesDropError({ ...DEFAULT_SALES_DROP, ...patch });
    expect(err === null).toBe(ok);
    if (!ok) expect(err).toBeTruthy();
  });
});
