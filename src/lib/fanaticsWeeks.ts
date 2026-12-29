import type { FanaticsHistoryWeek } from "./api";

// Fanatics history weeks with no-data days (collectibles-hq#154). A null
// count means the source had no data that week: it is never shown or summed
// as 0. Weeks with 1-6 no-data days keep their real sales and get a note.

export const NO_DATA_TEXT = "no data";

// The sum of the known values; null when none is known.
export function knownSum(vals: (number | null | undefined)[]): number | null {
  let sum: number | null = null;
  for (const v of vals) if (v != null) sum = (sum ?? 0) + v;
  return sum;
}

// "3 no-data days" for a partial week (1-6); null otherwise.
export function noDataNote(r: { no_data_days?: number }): string | null {
  const n = r.no_data_days ?? 0;
  if (n < 1 || n > 6) return null;
  return `${n} no-data day${n === 1 ? "" : "s"}`;
}

export function countText(n: number | null | undefined): string {
  return n == null ? NO_DATA_TEXT : String(n);
}

// Average copies sold a week in one group over `weeks`. Weeks with no row
// count as 0 sold; weeks whose sold is null are left out of both the sum and
// the count. Null when every week is no data.
export function avgWeeklySold(rows: FanaticsHistoryWeek[], group: string, weeks: string[]): number | null {
  const byWeek = new Map(rows.filter((r) => r.group === group).map((r) => [r.week_start_date, r]));
  let sum = 0;
  let n = 0;
  for (const w of weeks) {
    const r = byWeek.get(w);
    if (r && r.sold == null) continue;
    sum += r?.sold ?? 0;
    n++;
  }
  return n ? sum / n : null;
}

// Copies sold and the sold-weighted average price over the weeks with
// figures; noDataWeeks counts the weeks left out.
export function soldTotals(rows: FanaticsHistoryWeek[]): { sold: number; avgCents: number | null; noDataWeeks: number } {
  let sold = 0;
  let weighted = 0;
  let noDataWeeks = 0;
  for (const r of rows) {
    if (r.sold == null) {
      noDataWeeks++;
      continue;
    }
    sold += r.sold;
    weighted += (r.avg_cents ?? 0) * r.sold;
  }
  return { sold, avgCents: sold ? weighted / sold : null, noDataWeeks };
}
