// Sets › Data freshness: per tracked set, how old its newest data is per
// source and whether that's fresh, stale or never pulled. The limits are
// the set page's (backend staleAfter / gemRateStaleAfter): 8 days for
// PriceCharting and Fanatics; gem rates 8 days in a set's first 3 months,
// 30 up to a year, 90 after (30 when the release date is unknown).

export type FreshSource = "pricecharting" | "fanatics" | "psa_pop" | "cgc_pop";
export const FRESH_SOURCES: FreshSource[] = ["pricecharting", "fanatics", "psa_pop", "cgc_pop"];
export const FRESH_LABELS: Record<FreshSource, string> = {
  pricecharting: "PriceCharting",
  fanatics: "Fanatics",
  psa_pop: "PSA gem rate",
  cgc_pop: "CGC gem rate",
};
export type SourceState = "fresh" | "stale" | "never";

const DAY = 86_400_000;
const MONTH_DAYS = 30.44;

export interface FreshSetInput {
  code: string;
  name: string;
  lang: string;
  release_date: string | null;
  tracked: number;
  pricecharting_at: string | null;
  fanatics_at: string | null;
  psa_pop_at: string | null;
  cgc_pop_at?: string | null;
}

export function gemRateLimitDays(releaseDate: string | null | undefined, now = Date.now()): number {
  if (!releaseDate) return 30;
  const rel = Date.parse(`${releaseDate}T00:00:00Z`);
  if (!Number.isFinite(rel)) return 30;
  const months = (now - rel) / DAY / MONTH_DAYS;
  return months < 3 ? 8 : months < 12 ? 30 : 90;
}

export function limitDays(src: FreshSource, releaseDate: string | null | undefined, now = Date.now()): number {
  return src === "psa_pop" || src === "cgc_pop" ? gemRateLimitDays(releaseDate, now) : 8;
}

// Stale once older than the limit (as the set page: age > limit).
export function sourceState(iso: string | null | undefined, limit: number, now = Date.now()): SourceState {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "never";
  return now - t > limit * DAY ? "stale" : "fresh";
}

export interface FreshCell { at: string | null; state: SourceState; limit: number; ageDays: number | null }
export interface FreshRow { code: string; name: string; release_date: string | null; cells: Record<FreshSource, FreshCell>; outOfDate: number }

const atOf = (s: FreshSetInput, src: FreshSource): string | null =>
  src === "pricecharting" ? s.pricecharting_at : src === "fanatics" ? s.fanatics_at : src === "psa_pop" ? s.psa_pop_at : s.cgc_pop_at ?? null;

// One row per tracked set in the language, most out-of-date sources first,
// then the oldest data, then newest set.
export function setFreshnessRows(sets: FreshSetInput[], lang: string, now = Date.now()): FreshRow[] {
  const seen = new Set<string>();
  const rows: FreshRow[] = [];
  for (const s of sets) {
    if (s.lang !== lang || s.tracked <= 0 || seen.has(s.code)) continue;
    seen.add(s.code);
    const cells = {} as Record<FreshSource, FreshCell>;
    let out = 0;
    for (const src of FRESH_SOURCES) {
      const at = atOf(s, src);
      const limit = limitDays(src, s.release_date, now);
      const state = sourceState(at, limit, now);
      const t = at ? Date.parse(at) : NaN;
      cells[src] = { at, state, limit, ageDays: Number.isFinite(t) ? Math.floor((now - t) / DAY) : null };
      if (state !== "fresh") out++;
    }
    rows.push({ code: s.code, name: s.name, release_date: s.release_date, cells, outOfDate: out });
  }
  return sortRows(rows);
}

// Missing counts as older than anything.
const oldest = (r: FreshRow) => Math.max(...FRESH_SOURCES.map((s) => (r.cells[s].state === "never" ? Infinity : r.cells[s].ageDays ?? 0)));

export function sortRows(rows: FreshRow[]): FreshRow[] {
  return [...rows].sort((a, b) => b.outOfDate - a.outOfDate || oldest(b) - oldest(a) || (b.release_date ?? "").localeCompare(a.release_date ?? ""));
}

export const outOfDateCount = (rows: FreshRow[]) => rows.filter((r) => r.outOfDate > 0).length;

// "Only out of date" and / or one source's stale or missing sets.
export function filterRows(rows: FreshRow[], onlyOut: boolean, src: FreshSource | ""): FreshRow[] {
  return rows.filter((r) => (!onlyOut || r.outOfDate > 0) && (!src || r.cells[src].state !== "fresh"));
}
