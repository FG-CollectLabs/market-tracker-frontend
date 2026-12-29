import type { NoDataRules } from "./api";

// No-data days (collectibles-hq#154): when the daily check marks a source day
// as an outage or a false zero. Same defaults and ranges as the backend
// (tracked.NoDataRules).
export const DEFAULT_NO_DATA: NoDataRules = { failed_run_share: 0.5, zero_share: 0.7, min_cards: 20, lookback_days: 14, scan_hour_utc: 2 };

// The saved values over the defaults (a missing group or field reads as the default).
export function noDataRules(saved?: Partial<NoDataRules> | null): NoDataRules {
  return { ...DEFAULT_NO_DATA, ...(saved ?? {}) };
}

const whole = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;

export function noDataError(r: NoDataRules): string | null {
  if (!(r.failed_run_share > 0 && r.failed_run_share < 1)) return "Failed-run share must be above 0% and under 100%";
  if (!(r.zero_share > 0 && r.zero_share <= 1)) return "Zero share must be above 0% and at most 100%";
  if (!whole(r.min_cards, 1, 100000)) return "Minimum cards checked must be a whole number from 1 to 100,000";
  if (!whole(r.lookback_days, 1, 60)) return "Lookback must be a whole number of days from 1 to 60";
  if (!whole(r.scan_hour_utc, 0, 23)) return "Scan hour must be a whole hour from 0 to 23 (UTC)";
  return null;
}
