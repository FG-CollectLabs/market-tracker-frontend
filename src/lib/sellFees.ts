// The selling-fee keys of the tracker's sell_venues setting (eBay tax on the
// fee, the Fanatics Buy Now 6% / FanCash-at-120% rule, the auction seller
// bonus tier and CGC through Fanatics). Defaults and range checks match the
// API's (pricing_venues.go); the admin app shows them read-only.

import type { SellFees } from "./api";

export const DEFAULT_SELL_FEES: SellFees = {
  ebay_fee_tax_pct: 0.07,
  fanatics_bin_fee_pct: 0.06,
  fanatics_bin_high_fee_pct: 0.12,
  fanatics_bin_high_at_pct: 1.2,
  fanatics_auction_bonus_pct: 0,
  cgc_fanatics_grading_cents: 1100,
  cgc_fanatics_inbound_cents: 60,
  cgc_fanatics_turnaround_days: 0,
};

// sellFees: the saved keys over the defaults (settings saved before these
// keys existed have none).
export function sellFees(saved: Partial<SellFees> | undefined | null): SellFees {
  const out = { ...DEFAULT_SELL_FEES };
  for (const k of Object.keys(out) as (keyof SellFees)[]) {
    const v = saved?.[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

// sellFeesError: why the API would refuse these values, or null.
export function sellFeesError(f: SellFees): string | null {
  if (f.ebay_fee_tax_pct < 0 || f.ebay_fee_tax_pct > 0.5) return "eBay tax on the fee: between 0% and 50%";
  if (f.fanatics_bin_fee_pct < 0 || f.fanatics_bin_fee_pct > 1) return "Fanatics Buy Now cash fee: between 0% and 100%";
  if (f.fanatics_bin_high_fee_pct < 0 || f.fanatics_bin_high_fee_pct > 1) return "Fanatics Buy Now high cash fee: between 0% and 100%";
  if (f.fanatics_bin_high_at_pct < 1 || f.fanatics_bin_high_at_pct > 3) return "Fanatics Buy Now threshold: between 100% and 300% of the guide";
  if (f.fanatics_auction_bonus_pct < 0 || f.fanatics_auction_bonus_pct > 0.15) return "Auction seller bonus tier: between 0% and 15%";
  if (f.cgc_fanatics_grading_cents < 0 || f.cgc_fanatics_inbound_cents < 0 || f.cgc_fanatics_turnaround_days < 0)
    return "CGC through Fanatics: amounts and days can't be negative";
  return null;
}
