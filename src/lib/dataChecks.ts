// Data checks (English cards from Surging Sparks on): labels for suspect and
// estimated prices, the confidence badge, the Check price list and the sales
// collection status. Pure functions; the pages render them.

import type { Confidence, FeeNets, GemRateInfo, MarketValue, PriceCheck } from "./api";

export interface PriceFlag {
  kind: "suspect" | "estimate";
  label: string;
  title: string;
  className: string;
}

// A suspect price wins over an estimate (it's the bigger problem).
export function priceFlag(mv: (Partial<MarketValue> & { check?: Partial<PriceCheck> }) | undefined | null): PriceFlag | null {
  const c = mv?.check;
  if (!c) return null;
  if (c.suspect) {
    return { kind: "suspect", label: "suspect", title: `Suspect price, left out of EV: ${c.reason ?? "looks wrong"}`,
      className: "bg-red-900/60 text-red-200 border-red-700" };
  }
  if (c.estimate) {
    return { kind: "estimate", label: "estimate", title: `Estimate, not a sale; left out of EV: ${c.estimate_reason ?? c.estimate_method ?? ""}`.trim(),
      className: "bg-amber-900/50 text-amber-200 border-amber-700" };
  }
  return null;
}

export interface Badge {
  text: string;
  title: string;
  className: string;
}

const CONF_CLASS: Record<string, string> = {
  High: "bg-emerald-900/60 text-emerald-200 border-emerald-700",
  Medium: "bg-sky-900/50 text-sky-200 border-sky-700",
  Low: "bg-rose-900/60 text-rose-200 border-rose-700",
};

export function confidenceBadge(c: Confidence | undefined | null): Badge | null {
  if (!c) return null;
  const reasons = c.reasons ?? [];
  return {
    text: c.level,
    title: `${c.level} confidence${reasons.length ? ": " + reasons.join("; ") : ""}`,
    className: CONF_CLASS[c.level] ?? "bg-gray-800 text-gray-300 border-gray-700",
  };
}

export const CHECK_RULE_LABELS: Record<string, string> = {
  over_raw: "over 25x raw",
  nine_over_raw: "9 over 6x raw",
  above_next_grade: "above the next grade up",
};

export function checkRuleLabel(rule: string): string {
  return CHECK_RULE_LABELS[rule] ?? rule;
}

interface CheckRowLike { set_code: string; severity: number }

// Biggest problem first; a new array.
export function sortCheckRows<T extends CheckRowLike>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.severity - a.severity);
}

// One set's rows ("" = every set); a new array.
export function filterCheckRows<T extends CheckRowLike>(rows: T[], set: string): T[] {
  return set ? rows.filter((r) => r.set_code === set) : [...rows];
}

export interface CollectionInput { status: string; days_since_last_sale?: number; sales_90d: number }

// How a sales source reads: is it collecting, and did anything sell?
export function collectionStatus(s: CollectionInput): string {
  switch (s.status) {
    case "collecting":
      return s.sales_90d === 0 ? "collecting, no sales" : "collecting";
    case "not_collecting":
      return "not collecting";
    default:
      return "never";
  }
}

export function gemAgeText(info: Pick<GemRateInfo, "week" | "age_days"> | undefined | null, grader: string): string {
  const g = grader.toUpperCase();
  if (!info?.week) return `No ${g} gem rates`;
  const age = info.age_days != null ? ` (${info.age_days} days)` : "";
  return `${g} gem rates: week of ${info.week}${age}`;
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

// "Cash $X · FanCash $Y" for an EV's two nets ("" without them).
export function netsText(nets: FeeNets | undefined | null): string {
  if (!nets) return "";
  const parts: string[] = [];
  if (nets.cash?.ev_cents != null) parts.push(`Cash ${usd(nets.cash.ev_cents)}`);
  if (nets.fancash?.ev_cents != null) parts.push(`FanCash ${usd(nets.fancash.ev_cents)}`);
  return parts.join(" · ");
}
