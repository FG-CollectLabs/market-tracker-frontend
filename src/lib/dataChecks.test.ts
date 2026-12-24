import { describe, expect, it } from "vitest";
import { collectionStatus, confidenceBadge, filterCheckRows, gemAgeText, netsText, priceFlag, sortCheckRows } from "./dataChecks";

// Acceptance tests for "data checks and per-card confidence" (issue #52). Synthetic data only.

const row = (o: Record<string, unknown>) => ({
  display_key: "k", name: "Card", number: "1", set_code: "sv8", set_name: "Surging Sparks",
  grade: "psa-10", price_cents: 100000, rules: ["over_raw"], reason: "r", against_grade: "raw", against_cents: 1000,
  ratio: 100, limit: 25, severity: 4, sales_90d: 0, median_90d_cents: null, ...o,
});

describe("priceFlag (R1, R4, R6)", () => {
  it("returns null for no check, a clean check, or a missing value", () => {
    expect(priceFlag(undefined)).toBeNull();
    expect(priceFlag({ cents: 100, source: "x" })).toBeNull();
    expect(priceFlag({ cents: 100, source: "x", check: { suspect: false, estimate: false } })).toBeNull();
  });
  it("labels a suspect price and keeps the reason in the title", () => {
    const f = priceFlag({ cents: 24644000, source: "x", check: { suspect: true, estimate: false, reason: "PSA 10 is 1,232x raw" } });
    expect(f?.kind).toBe("suspect");
    expect(f?.title).toContain("1,232x raw");
  });
  it("labels an estimate 'estimate'", () => {
    const f = priceFlag({ cents: 40000, source: "x", check: { suspect: false, estimate: true, estimate_reason: "40% of the PSA 10" } });
    expect(f?.kind).toBe("estimate");
    expect(f?.label.toLowerCase()).toContain("estimate");
    expect(f?.title).toContain("40% of the PSA 10");
  });
  it("shows suspect when a price is both", () => {
    expect(priceFlag({ cents: 1, source: "x", check: { suspect: true, estimate: true } })?.kind).toBe("suspect");
  });
});

describe("confidenceBadge (R14, R15)", () => {
  it.each([["High"], ["Medium"], ["Low"]] as const)("shows %s with its reasons in the title", (level) => {
    const b = confidenceBadge({ level, reasons: ["2 sales in 90 days", "gem rates 90 days old"] });
    expect(b?.text).toBe(level);
    expect(b?.title).toContain("2 sales in 90 days");
    expect(b?.title).toContain("gem rates 90 days old");
    expect(b?.className).toBeTruthy();
  });
  it("uses different styling per level", () => {
    const cls = (["High", "Medium", "Low"] as const).map((level) => confidenceBadge({ level, reasons: [] })?.className);
    expect(new Set(cls).size).toBe(3);
  });
  it("is null when the API sent none (old backend)", () => {
    expect(confidenceBadge(undefined)).toBeNull();
  });
});

describe("Check price list (R3)", () => {
  const rows = [
    row({ display_key: "a", set_code: "sv8", severity: 2 }),
    row({ display_key: "b", set_code: "me1", severity: 49 }),
    row({ display_key: "c", set_code: "sv8", severity: 7 }),
  ];
  it("sorts by the size of the problem, biggest first, without mutating", () => {
    const copy = [...rows];
    expect(sortCheckRows(rows).map((r) => r.display_key)).toEqual(["b", "c", "a"]);
    expect(rows).toEqual(copy);
  });
  it("filters by set; empty set means all", () => {
    expect(filterCheckRows(rows, "sv8").map((r) => r.display_key)).toEqual(["a", "c"]);
    expect(filterCheckRows(rows, "").length).toBe(3);
    expect(filterCheckRows(rows, "nope")).toEqual([]);
  });
});

describe("collectionStatus (R9)", () => {
  it("reads 'collecting, no sales' for a recent last sale with zero sales in 90 days", () => {
    expect(collectionStatus({ status: "collecting", days_since_last_sale: 3, sales_90d: 0 })).toBe("collecting, no sales");
  });
  it("reads 'collecting' when there are sales", () => {
    expect(collectionStatus({ status: "collecting", days_since_last_sale: 3, sales_90d: 12 })).toBe("collecting");
  });
  it("reads 'not collecting' for a source silent for 60 days", () => {
    expect(collectionStatus({ status: "not_collecting", days_since_last_sale: 60, sales_90d: 0 })).toBe("not collecting");
  });
  it("reads 'never' when no sale was ever seen", () => {
    expect(collectionStatus({ status: "never", sales_90d: 0 })).toBe("never");
  });
});

describe("gemAgeText (R8)", () => {
  it("shows the week and the age", () => {
    const t = gemAgeText({ week: "2026-10-12", age_days: 72 }, "psa");
    expect(t).toContain("2026-10-12");
    expect(t).toContain("72");
    expect(t).toContain("PSA");
  });
  it("says so when there are no gem rates", () => {
    expect(gemAgeText(undefined, "psa")).toMatch(/no/i);
  });
});

describe("netsText (R11)", () => {
  it("shows Cash and FanCash", () => {
    const t = netsText({ cash: { ev_cents: 12000 }, fancash: { ev_cents: 12800 } });
    expect(t).toContain("Cash $120.00");
    expect(t).toContain("FanCash $128.00");
  });
  it("is empty without nets", () => {
    expect(netsText(undefined)).toBe("");
  });
});
