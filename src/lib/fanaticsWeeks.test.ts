import { describe, expect, it } from "vitest";
import type { FanaticsHistoryWeek } from "./api";
import { NO_DATA_TEXT, avgWeeklySold, countText, knownSum, noDataNote, soldTotals } from "./fanaticsWeeks";

const week = (d: string, over: Partial<FanaticsHistoryWeek> = {}): FanaticsHistoryWeek => ({
  week_start_date: d, group: "PSA 10", sold: 0, auctions: 0, buy_now: 0, avg_cents: null, median_cents: null,
  min_cents: null, max_cents: null, listed: null, auction_median_cents: null, buy_now_median_cents: null, ...over,
});
const WEEKS = ["2026-01-05", "2026-01-12", "2026-01-19", "2026-01-26", "2026-02-02", "2026-02-09", "2026-02-16", "2026-02-23"];

describe("countText (R5)", () => {
  it("null is 'no data', a real 0 is '0'", () => {
    expect(NO_DATA_TEXT).toBe("no data");
    expect(countText(null)).toBe("no data");
    expect(countText(undefined)).toBe("no data");
    expect(countText(0)).toBe("0");
    expect(countText(12)).toBe("12");
  });
});

describe("knownSum (R6)", () => {
  it.each([
    [[null, null], null],
    [[], null],
    [[3, null, 4], 7],
    [[0, null], 0],
    [[1, 2, 3], 6],
  ])("%j -> %j", (vals, want) => expect(knownSum(vals)).toBe(want));
});

describe("noDataNote (R7)", () => {
  it.each([
    [{ no_data_days: 3 }, "3 no-data days"],
    [{ no_data_days: 1 }, "1 no-data day"],
    [{ no_data_days: 6 }, "6 no-data days"],
    [{ no_data_days: 0 }, null],
    [{ no_data_days: 7 }, null],
    [{}, null],
  ])("%j -> %j", (r, want) => expect(noDataNote(r)).toBe(want));
});

describe("avgWeeklySold (R6)", () => {
  it("leaves null weeks out of sum and count; no NaN", () => {
    const rows = [
      week(WEEKS[0], { sold: 6 }), week(WEEKS[1], { sold: 6 }),
      week(WEEKS[2], { sold: null }), week(WEEKS[3], { sold: null }),
      week(WEEKS[4], { sold: 0 }), week(WEEKS[5], { sold: 0 }), week(WEEKS[6], { sold: 0 }), week(WEEKS[7], { sold: 0 }),
    ];
    expect(avgWeeklySold(rows, "PSA 10", WEEKS)).toBe(2);
  });
  it("weeks with no row count as 0 sold", () => {
    expect(avgWeeklySold([week(WEEKS[0], { sold: 8 })], "PSA 10", WEEKS)).toBe(1);
  });
  it("is null when every week is no data", () => {
    const rows = WEEKS.map((w) => week(w, { sold: null }));
    expect(avgWeeklySold(rows, "PSA 10", WEEKS)).toBeNull();
  });
  it("ignores other groups", () => {
    const rows = [week(WEEKS[0], { sold: 8, group: "PSA 9" })];
    expect(avgWeeklySold(rows, "PSA 10", WEEKS)).toBe(0);
  });
});

describe("soldTotals (R6)", () => {
  it("ignores null weeks, counts them, weights avg by sold", () => {
    const t = soldTotals([
      week(WEEKS[0], { sold: 2, avg_cents: 1000 }),
      week(WEEKS[1], { sold: 6, avg_cents: 2000 }),
      week(WEEKS[2], { sold: null, avg_cents: null }),
    ]);
    expect(t.sold).toBe(8);
    expect(t.avgCents).toBe(1750);
    expect(t.noDataWeeks).toBe(1);
  });
  it("all no data: sold 0, no avg, no NaN", () => {
    const t = soldTotals([week(WEEKS[0], { sold: null })]);
    expect(t.sold).toBe(0);
    expect(t.avgCents).toBeNull();
    expect(t.noDataWeeks).toBe(1);
  });
});
