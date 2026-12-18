import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fmtDays, loadPremium, parsePsaLines, pick, savePremium, totals } from "./psaCompare";

// Acceptance tests for market-tracker-backend#350, part D (R9–R12): the
// "PSA auction vs BIN" tab's parsing, recommendation and totals maths. The
// backend's psaPick uses the same rule and numbers.

describe("parsePsaLines (R9)", () => {
  it("reads card key, PSA grade and an optional $ price per line", () => {
    const { items, errors } = parsePsaLines("pokemon-sv8-238 psa-10\npokemon-sv3-223 psa-9 $150\npokemon-base1-4, psa-8, 412.50");
    expect(errors).toEqual([]);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ display_key: "pokemon-sv8-238", grade_key: "psa-10" });
    expect(items[0].market_cents).toBeUndefined();
    expect(items[1]).toMatchObject({ display_key: "pokemon-sv3-223", grade_key: "psa-9", market_cents: 15000 });
    expect(items[2]).toMatchObject({ display_key: "pokemon-base1-4", grade_key: "psa-8", market_cents: 41250 });
    expect(new Set(items.map((i) => i.item_id)).size).toBe(3);
  });

  it.each([
    ["a non-PSA grade", "pokemon-sv8-238 cgc-10"],
    ["no grade", "pokemon-sv8-238"],
    ["raw", "pokemon-sv8-238 raw"],
  ])("lists a line with %s as an error", (_name, line) => {
    const { items, errors } = parsePsaLines(`pokemon-sv3-223 psa-10\n${line}`);
    expect(items).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 2, text: line });
    expect(errors[0].error).toMatch(/PSA grade/i);
  });

  it("skips blank lines", () => {
    const { items, errors } = parsePsaLines("\n  \npokemon-sv8-238 psa-10\n\n");
    expect(items).toHaveLength(1);
    expect(errors).toEqual([]);
  });
});

describe("pick (R10/R11)", () => {
  it.each([
    // auction net, BIN net, premium, pick, diff cents, diff %
    [18000, 17000, 0.05, "auction", 1000, 0.0588], // acceptance: Auction, 5.9% higher
    [18000, 17000, 0.1, "bin", 1000, 0.0588], //      10% premium: BIN
    [10500, 10000, 0.05, "auction", 500, 0.05], //    exactly the premium
    [17000, 17000, 0, "bin", 0, 0], //                a tie stays BIN
    [17001, 17000, 0, "auction", 1, 0.0001], //       premium 0: any gain
    [16000, 17000, 0, "bin", -1000, -0.0588], //      signed difference
  ] as const)("auction %i vs BIN %i at %f → %s", (auc, bin, premium, want, diff, pct) => {
    const r = pick(auc, bin, premium);
    expect(r.pick).toBe(want);
    expect(r.diff_cents).toBe(diff);
    expect(r.diff_pct).toBeCloseTo(pct, 3);
  });

  it.each([
    [100, 0, "auction"],
    [0, 0, "bin"],
    [-100, -50, "bin"],
  ] as const)("BIN net of 0 or below: auction %i vs BIN %i → %s", (auc, bin, want) => {
    const r = pick(auc, bin, 0.05);
    expect(r.pick).toBe(want);
    expect(Number.isFinite(r.diff_pct)).toBe(true);
  });
});

describe("totals (R12)", () => {
  // Three priced cards and one error line (cgc-10 / unknown card).
  const items = [
    { item_id: "1", auction: { net_cents: 18000 }, bin: { net_cents: 17000 } }, // +5.9%
    { item_id: "2", auction: { net_cents: 30000 }, bin: { net_cents: 25000 } }, // +20%
    { item_id: "3", auction: { net_cents: 10000 }, bin: { net_cents: 12000 } }, // BIN
    { item_id: "4", error: "unknown_card" },
  ] as unknown as Parameters<typeof totals>[0];

  it("counts cards and net each way, plus all-auction and all-BIN", () => {
    expect(totals(items, 0.05)).toMatchObject({
      auction: { items: 2, net_cents: 48000 },
      bin: { items: 1, net_cents: 12000 },
      all_auction_net_cents: 58000,
      all_bin_net_cents: 54000,
      errors: 1,
    });
  });

  it("re-ranks when the premium changes (no new request)", () => {
    expect(totals(items, 0.1)).toMatchObject({ auction: { items: 1, net_cents: 30000 }, bin: { items: 2, net_cents: 29000 } });
    expect(totals(items, 0.25)).toMatchObject({ auction: { items: 0, net_cents: 0 }, bin: { items: 3, net_cents: 54000 } });
  });
});

describe("premium setting (R11)", () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { store[k] = String(v); },
      removeItem: (k: string) => { delete store[k]; },
      clear: () => { store = {}; },
      key: () => null,
      length: 0,
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("defaults to 5%", () => {
    expect(loadPremium()).toBe(0.05);
  });

  it("remembers a saved premium, including 0", () => {
    savePremium(0.1);
    expect(loadPremium()).toBe(0.1);
    expect(Object.keys(store)).toEqual(["fg:psa-premium-v1"]);
    savePremium(0);
    expect(loadPremium()).toBe(0);
  });

  it("falls back to the default on junk, and stays within 0–100%", () => {
    store["fg:psa-premium-v1"] = "lots";
    expect(loadPremium()).toBe(0.05);
    savePremium(5);
    const p = loadPremium();
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThanOrEqual(1);
  });
});

describe("fmtDays (R6/R10)", () => {
  it("marks copies live since the first scan as a minimum", () => {
    expect(fmtDays(12, false)).toBe("12 days");
    expect(fmtDays(12, true)).toBe("at least 12 days");
  });
});
