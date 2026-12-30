// Profit per graded copy and suggested S/A/B/C tiers: the switches Phil
// keeps in the browser, ordering, the combined-order split and the text the
// watchlist and set pages show. Suggestions never change Phil's own tier.

import type { GradeProfit, GradeProfitRules, Payout, ProfitCard, Route, ShipMode } from "./api";

export interface ProfitPrefs { payout: Payout; ship: ShipMode; route: Route }

const KEY = "fg:grade-profit-v1";
export const DEFAULT_PROFIT_PREFS: ProfitPrefs = { payout: "cash", ship: "single", route: "direct" };

interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void }
const store = (): KV | null => (typeof localStorage === "undefined" ? null : localStorage);

export function parseProfitPrefs(raw: string | null): ProfitPrefs {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<ProfitPrefs>) : {};
    return {
      payout: v.payout === "fancash" ? "fancash" : "cash",
      ship: v.ship === "combined" ? "combined" : "single",
      route: v.route === "fanatics" ? "fanatics" : "direct",
    };
  } catch {
    return { ...DEFAULT_PROFIT_PREFS };
  }
}

export function loadProfitPrefs(kv: KV | null = store()): ProfitPrefs {
  try {
    return parseProfitPrefs(kv?.getItem(KEY) ?? null);
  } catch {
    return { ...DEFAULT_PROFIT_PREFS };
  }
}

export function saveProfitPrefs(p: ProfitPrefs, kv: KV | null = store()) {
  try {
    kv?.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

const RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };
export const suggestionRank = (p?: GradeProfit) => (p?.suggested_tier ? RANK[p.suggested_tier] : 4);

// By suggested tier (S, A, B, C, none), then profit, highest first; cards
// without a profit last within their tier.
export function sortBySuggestion<T extends { profit: GradeProfit }>(cards: T[]): T[] {
  return cards
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const r = suggestionRank(a.c.profit) - suggestionRank(b.c.profit);
      if (r) return r;
      const pa = a.c.profit.best?.profit_cents, pb = b.c.profit.best?.profit_cents;
      if (pa == null || pb == null) return pa == null && pb == null ? a.i - b.i : pa == null ? 1 : -1;
      return pb - pa || a.i - b.i;
    })
    .map((x) => x.c);
}

// Cards under the combined-only price go in their own list (never as singles).
export function splitCombined(cards: ProfitCard[]): { singles: ProfitCard[]; combinedOnly: ProfitCard[] } {
  const singles: ProfitCard[] = [], combinedOnly: ProfitCard[] = [];
  for (const c of cards) (c.profit.combined_only ? combinedOnly : singles).push(c);
  return { singles, combinedOnly };
}

export const usd = (c?: number | null) =>
  c == null ? "—" : `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pct = (v?: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);

// "how many average A-tier cards the same money buys": "—" with none.
export const aCardsText = (n?: number | null) => (n == null ? "—" : n.toFixed(1));

export const confidenceText = (c?: string) => (c ? c[0].toUpperCase() + c.slice(1) : "—");

// What the grader cell says: the grader used, and an estimate's label.
export function graderText(p: GradeProfit): string {
  const g = p.best;
  if (!g) return "—";
  const name = g.grader.toUpperCase() + (g.service_tier ? ` ${g.service_tier}` : "");
  return g.estimate ? `${name} (estimate)` : name;
}

export function shipText(p: GradeProfit): string {
  const s = p.ship;
  return `${usd(s.cents)} ${s.consigner_label ? `· ${s.consigner_label}` : "· default"}`;
}

// The tier cell: the suggestion beside Phil's own tier (his always wins).
export function tierCellText(p: GradeProfit, own?: string | null): string {
  const sug = p.suggested_tier ?? "—";
  return own ? `${sug} (yours: ${own})` : sug;
}

// Phil's test: cards with profit above $0.
export const profitableCount = (cards: ProfitCard[]) => cards.filter((c) => (c.profit.best?.profit_cents ?? 0) > 0).length;

// The backend's defaults (gradeprofit.go DefaultGradeProfit), for Settings
// before a saved document has the section.
export const DEFAULT_GRADE_PROFIT: GradeProfitRules = {
  reject_rate: 0.25, screen_lift: 1.15, chance_cap: 0.95, prior_weight: 20, ship_default_cents: 400, stress_pct: 0.2,
  pay_up_min_return: 0.25, pay_up_max_pct: 1.25,
  combined_only_under_cents: 150, down_one_over_cents: 10000, big_ticket_over_cents: 25000, small_sample_under: 50, weekly_sale_weeks: 8,
  tier_s: { min_profit_cents: 5000, min_return: 0.6, min_confidence: "high", min_graded: 75, min_chance: 0.5 },
  tier_a: { min_profit_cents: 2500, min_return: 0.35, min_confidence: "medium", min_chance: 0.3 },
  tier_b: { min_profit_cents: 1000, min_return: 0.15, min_chance: 0.25 },
  tier_c: { min_profit_cents: 0, min_return: 0, min_chance: 0 },
  cash_graded_avenue: "fanatics_buy_now", cash_raw_avenue: "ebay_self",
  fancash_graded_avenue: "fanatics_fancash", fancash_raw_avenue: "ebay_self",
  selling_days: 14,
  billed_when: { psa_direct: "graded", psa_fanatics: "graded", cgc_direct: "sent", cgc_fanatics: "graded" },
  roc_min_profit_cents: 1000, thin_sales_under: 10,
  tier_s_cash: { on: false, min_profit_cents: 2500, min_return_on_cash: 3, min_chance: 0.5, min_graded: 75, need_stress: true },
};

// Settings' checks, as the backend validates them (null: fine).
export function gradeProfitError(g: GradeProfitRules): string | null {
  if (g.reject_rate < 0 || g.reject_rate >= 1 || g.stress_pct < 0 || g.stress_pct >= 1) return "Reject rate and the 10s drop must be 0 to under 100%";
  if (g.screen_lift < 0.5 || g.screen_lift > 3) return "Screening lift must be 0.5 to 3";
  if (g.chance_cap <= 0 || g.chance_cap > 1) return "Chance cap must be above 0%, at most 100%";
  if (g.pay_up_max_pct < 0.5 || g.pay_up_max_pct > 5) return "Pay-up price limit must be 50% to 500%";
  if (g.weekly_sale_weeks < 1 || g.weekly_sale_weeks > 52) return "Weekly-sale window must be 1 to 52 weeks";
  for (const r of [g.tier_s, g.tier_a, g.tier_b, g.tier_c]) {
    if (r.min_profit_cents < 0 || r.min_chance < 0 || r.min_chance > 1 || (r.min_graded ?? 0) < 0) return "A tier rule is out of range";
  }
  if (g.selling_days != null && (g.selling_days < 0 || g.selling_days > 90)) return "Selling days must be 0 to 90";
  if (g.billed_when && Object.values(g.billed_when).some((v) => v !== "sent" && v !== "graded")) return "Each fee is billed when sent or when graded";
  if (g.roc_min_profit_cents != null && (g.roc_min_profit_cents < 0 || g.roc_min_profit_cents > 1000000)) return "Return-on-cash minimum profit must be $0 to $10,000";
  if (g.thin_sales_under != null && (g.thin_sales_under < 0 || g.thin_sales_under > 1000)) return "Thin-data sales must be 0 to 1000";
  const c = g.tier_s_cash;
  if (c && (c.min_profit_cents < 0 || c.min_return_on_cash < 0 || c.min_return_on_cash > 100 || c.min_chance < 0 || c.min_chance > 1 || c.min_graded < 0))
    return "An S: works my cash number is out of range";
  return null;
}
