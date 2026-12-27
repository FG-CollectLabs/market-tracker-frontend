import type { SalesDropRules } from "./api";

// Weekly sales alert (Developer status page): a source warns when its last
// full week sold more than drop_pct below the median of the baseline_weeks
// before it. Sources that usually sell under min_weekly_sales aren't checked.
// Same defaults and ranges as the backend (tracked.SalesDropRules).
export const DEFAULT_SALES_DROP: SalesDropRules = { drop_pct: 0.5, baseline_weeks: 4, min_weekly_sales: 500 };

export function salesDropError(r: SalesDropRules): string | null {
  if (!(r.drop_pct > 0 && r.drop_pct < 1)) return "Weekly sales drop must be above 0% and under 100%";
  if (!Number.isInteger(r.baseline_weeks) || r.baseline_weeks < 1 || r.baseline_weeks > 26) return "Usual weekly sales must use 1 to 26 weeks";
  if (!Number.isInteger(r.min_weekly_sales) || r.min_weekly_sales < 0) return "Minimum usual weekly sales must be a whole number, 0 or more";
  return null;
}
