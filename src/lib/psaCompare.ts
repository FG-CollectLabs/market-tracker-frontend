import type { PsaCompareItem, PsaCompareLine, PsaTotals } from "./api";

// PSA auction vs Buy Now (Settings › Sell avenues): parsing the pasted list,
// the recommendation, totals and the premium setting. The backend's psaPick
// uses the same rule; the page re-ranks here when the premium changes, so no
// new request is needed.

export interface PsaLineError { line: number; text: string; error: string }

const GRADE_RE = /^(psa|cgc|bgs|tag|pcg|sgc)-/;

// One card per line, as in "Sort a list": card key, grade (psa-10, psa-9,
// ...), optional market price ($150 or 150). Lines without a PSA grade are
// errors.
export function parsePsaLines(text: string): { items: PsaCompareLine[]; errors: PsaLineError[] } {
  const items: PsaCompareLine[] = [];
  const errors: PsaLineError[] = [];
  text.split("\n").forEach((raw, i) => {
    const l = raw.trim();
    if (!l) return;
    if (items.length >= 500) {
      errors.push({ line: i + 1, text: l, error: "over 500 cards: left out" });
      return;
    }
    let key = "";
    let grade = "";
    let market: number | undefined;
    for (const p of l.split(/[\s,]+/).filter(Boolean)) {
      const lp = p.toLowerCase();
      if (/^\$?\d+(\.\d+)?$/.test(p)) market = Math.round(parseFloat(p.replace("$", "")) * 100);
      else if (GRADE_RE.test(lp) || lp === "raw") grade = lp;
      else if (!key) key = p;
    }
    if (!grade.startsWith("psa-")) {
      errors.push({ line: i + 1, text: l, error: grade ? `${grade}: needs a PSA grade, e.g. psa-10` : "needs a PSA grade, e.g. psa-10" });
      return;
    }
    if (!key) {
      errors.push({ line: i + 1, text: l, error: "needs a card key" });
      return;
    }
    const it: PsaCompareLine = { item_id: String(i + 1), display_key: key, grade_key: grade };
    if (market !== undefined) it.market_cents = market;
    items.push(it);
  });
  return { items, errors };
}

export interface PsaPick { pick: "auction" | "bin"; diff_cents: number; diff_pct: number }

// Auction when its net beats the BIN net by at least premium (a share of the
// BIN net); else BIN. diff_pct is 0 when BIN nets nothing.
export function pick(auc: number, bin: number, premium: number): PsaPick {
  const diff = auc - bin;
  if (bin <= 0) return { pick: auc > bin ? "auction" : "bin", diff_cents: diff, diff_pct: 0 };
  const pct = diff / bin;
  return { pick: auc > bin && pct >= premium - 1e-9 ? "auction" : "bin", diff_cents: diff, diff_pct: pct };
}

type TotalsItem = Pick<PsaCompareItem, "error"> & { auction?: { net_cents: number }; bin?: { net_cents: number } };

// Cards and net each way at the given premium, and the whole list all at
// auction or all as BIN. Error lines are left out.
export function totals(items: TotalsItem[], premium: number): PsaTotals {
  const t: PsaTotals = { auction: { items: 0, net_cents: 0 }, bin: { items: 0, net_cents: 0 }, all_auction_net_cents: 0, all_bin_net_cents: 0, errors: 0 };
  for (const it of items) {
    if (it.error) {
      t.errors++;
      continue;
    }
    if (!it.auction || !it.bin) continue;
    const a = it.auction.net_cents;
    const b = it.bin.net_cents;
    t.all_auction_net_cents += a;
    t.all_bin_net_cents += b;
    if (pick(a, b, premium).pick === "auction") {
      t.auction.items++;
      t.auction.net_cents += a;
    } else {
      t.bin.items++;
      t.bin.net_cents += b;
    }
  }
  return t;
}

const PREMIUM_KEY = "fg:psa-premium-v1";
export const DEFAULT_PREMIUM = 0.05;

const clampPremium = (p: number) => Math.min(1, Math.max(0, p));

export function loadPremium(): number {
  try {
    const raw = localStorage.getItem(PREMIUM_KEY);
    if (raw == null || raw.trim() === "") return DEFAULT_PREMIUM;
    const v = Number(raw);
    return Number.isFinite(v) ? clampPremium(v) : DEFAULT_PREMIUM;
  } catch {
    return DEFAULT_PREMIUM;
  }
}

export function savePremium(p: number): void {
  try {
    localStorage.setItem(PREMIUM_KEY, String(Number.isFinite(p) ? clampPremium(p) : DEFAULT_PREMIUM));
  } catch {
    // storage off: the setting lasts for this page only
  }
}

// Days a copy has been listed; copies up since the tracker's first scan of
// the seller are a minimum.
export function fmtDays(days: number, atLeast: boolean): string {
  const d = `${Math.round(days)} day${Math.round(days) === 1 ? "" : "s"}`;
  return atLeast ? `at least ${d}` : d;
}

// The limits of the consigner format and Buy Now figures (R13), shown on the
// PSA tab and the Channels page when the API doesn't send its own.
export const PSA_LIMITS = [
  "Sold data comes from PriceCharting and CompsAPI, matched to eBay listings the tracker saw, not from eBay directly.",
  "\"Ended, no sale seen\" may be a sale we didn't capture, or a listing that was pulled.",
  "When the last scan of a consigner's store was incomplete (eBay returns at most 10,000 results), its live counts are marked \"partial\".",
];
