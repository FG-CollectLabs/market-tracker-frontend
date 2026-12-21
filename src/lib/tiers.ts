// Watchlist tiers (Phil's own S–D label per card) and the Tiering columns:
// ordering, filtering, counts and sorting with missing values last.

import type { WatchTier } from "./boardEdits";

export type { WatchTier };
export const WATCH_TIERS: WatchTier[] = ["S", "A", "B", "C", "D"];
// "none" stands for a card without a tier in filters and counts.
export type TierKey = WatchTier | "none";
export const TIER_KEYS: TierKey[] = [...WATCH_TIERS, "none"];

export const TIER_HINT: Record<WatchTier, string> = {
  S: "Extremely profitable to grade",
  A: "Very profitable to grade",
  B: "Profitable to grade",
  C: "Worth grading the better copies",
  D: "Only for really promising copies",
};

export const isWatchTier = (v: unknown): v is WatchTier => typeof v === "string" && (WATCH_TIERS as string[]).includes(v);
export const tierKeyOf = (t: string | null | undefined): TierKey => (isWatchTier(t) ? t : "none");
// 0 for S … 4 for D, 5 for none.
export const tierRank = (t: string | null | undefined): number => TIER_KEYS.indexOf(tierKeyOf(t));

interface Tiered { tier?: string | null; set_release_date?: string; set_code: string; number: string }

// By tier across every set: S, A, B, C, D, then none; inside a tier newest
// set first (the by-set order), then card number.
export function sortByTier<T extends Tiered>(items: T[]): T[] {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => tierRank(a.it.tier) - tierRank(b.it.tier) || a.i - b.i)
    .map((x) => x.it);
}

export function tierCounts(items: { tier?: string | null }[]): Record<TierKey, number> {
  const out = Object.fromEntries(TIER_KEYS.map((k) => [k, 0])) as Record<TierKey, number>;
  for (const it of items) out[tierKeyOf(it.tier)]++;
  return out;
}

// An empty selection keeps every card.
export const tierMatches = (t: string | null | undefined, picked: Set<TierKey>) => picked.size === 0 || picked.has(tierKeyOf(t));

// Sort by a number, highest first (desc) or lowest first; cards without a
// value always go last.
export function sortByValue<T>(items: T[], get: (x: T) => number | null | undefined, dir: "desc" | "asc" = "desc"): T[] {
  return items
    .map((x, i) => ({ x, i, v: get(x) }))
    .sort((a, b) => {
      const an = a.v == null || !Number.isFinite(a.v), bn = b.v == null || !Number.isFinite(b.v);
      if (an || bn) return an === bn ? a.i - b.i : an ? 1 : -1;
      return (dir === "desc" ? b.v! - a.v! : a.v! - b.v!) || a.i - b.i;
    })
    .map((x) => x.x);
}
