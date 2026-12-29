import { describe, expect, it } from "vitest";
import { DEFAULT_NO_DATA, noDataError, noDataRules } from "./noData";

// R2: defaults match the backend; partial saved values merge over them.
describe("noDataRules (R2)", () => {
  it("defaults are 0.5 / 0.7 / 20 / 14 / 2 and pass", () => {
    expect(DEFAULT_NO_DATA).toEqual({ failed_run_share: 0.5, zero_share: 0.7, min_cards: 20, lookback_days: 14, scan_hour_utc: 2 });
    expect(noDataError(DEFAULT_NO_DATA)).toBeNull();
  });
  it.each([[undefined], [null], [{}]])("%j gives the defaults", (saved) => {
    expect(noDataRules(saved)).toEqual(DEFAULT_NO_DATA);
  });
  it("keeps the other fields when partial", () => {
    expect(noDataRules({ min_cards: 50 })).toEqual({ ...DEFAULT_NO_DATA, min_cards: 50 });
  });
});

// R3: same ranges as the backend.
describe("noDataError (R3)", () => {
  it.each([
    [{ failed_run_share: 0 }, false],
    [{ failed_run_share: 0.01 }, true],
    [{ failed_run_share: 0.99 }, true],
    [{ failed_run_share: 1 }, false],
    [{ zero_share: 0 }, false],
    [{ zero_share: 0.01 }, true],
    [{ zero_share: 1 }, true],
    [{ zero_share: 1.01 }, false],
    [{ min_cards: 0 }, false],
    [{ min_cards: 1 }, true],
    [{ min_cards: 100000 }, true],
    [{ min_cards: 100001 }, false],
    [{ min_cards: 2.5 }, false],
    [{ lookback_days: 0 }, false],
    [{ lookback_days: 1 }, true],
    [{ lookback_days: 60 }, true],
    [{ lookback_days: 61 }, false],
    [{ lookback_days: 1.5 }, false],
    [{ scan_hour_utc: -1 }, false],
    [{ scan_hour_utc: 0 }, true],
    [{ scan_hour_utc: 23 }, true],
    [{ scan_hour_utc: 24 }, false],
    [{ scan_hour_utc: 1.5 }, false],
    [{ failed_run_share: NaN }, false],
    [{ zero_share: NaN }, false],
    [{ min_cards: NaN }, false],
    [{ lookback_days: NaN }, false],
    [{ scan_hour_utc: NaN }, false],
  ])("%j valid=%s", (patch, ok) => {
    const err = noDataError({ ...DEFAULT_NO_DATA, ...patch });
    expect(err === null).toBe(ok);
    if (!ok) expect(err).toBeTruthy();
  });
});
