import { describe, expect, it } from "vitest";
import type { GradeProfit, ProfitCard } from "./api";
import { gradeProfitPath } from "./api";
import {
  aCardsText, graderText, loadProfitPrefs, parseProfitPrefs, profitableCount, saveProfitPrefs, sortBySuggestion, splitCombined, tierCellText, usd,
} from "./gradeProfit";

// Synthetic cards only.
const gp = (tier: GradeProfit["suggested_tier"], profit?: number, extra: Partial<GradeProfit> = {}): GradeProfit => ({
  payout: "cash", ship_mode: "single", ship: { cents: 400, basis: "default", note: "" }, graders: [], reason: "", graded_copies: 100,
  suggested_tier: tier, best: profit == null ? undefined : { grader: "psa", profit_cents: profit }, ...extra,
});
const card = (k: string, p: GradeProfit): ProfitCard => ({ display_key: k, name: k, number: "1", set_code: "x", set_name: "X", profit: p });

describe("gradeProfit", () => {
  it("orders by suggested tier, then profit (the live-data check's order)", () => {
    const list = [card("c", gp("C", 9000)), card("none", gp(undefined, 50000)), card("a2", gp("A", 3000)), card("s", gp("S", 6000)), card("a1", gp("A", 4000)), card("blank", gp("B"))];
    expect(sortBySuggestion(list).map((c) => c.display_key)).toEqual(["s", "a1", "a2", "blank", "c", "none"]);
  });

  it("puts cheap cards in the combined-order list only (R17)", () => {
    const { singles, combinedOnly } = splitCombined([card("a", gp("B", 100)), card("cheap", gp("C", 50, { combined_only: true }))]);
    expect(singles.map((c) => c.display_key)).toEqual(["a"]);
    expect(combinedOnly.map((c) => c.display_key)).toEqual(["cheap"]);
  });

  it("remembers the switches, falling back to cash and single", () => {
    const m = new Map<string, string>();
    const kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(loadProfitPrefs(kv)).toEqual({ payout: "cash", ship: "single", route: "direct" });
    saveProfitPrefs({ payout: "fancash", ship: "combined", route: "direct" }, kv);
    expect(loadProfitPrefs(kv)).toEqual({ payout: "fancash", ship: "combined", route: "direct" });
    expect(parseProfitPrefs("{bad")).toEqual({ payout: "cash", ship: "single", route: "direct" });
    expect(parseProfitPrefs('{"payout":"bitcoin"}')).toEqual({ payout: "cash", ship: "single", route: "direct" });
  });

  it("sends the switches to the API in the warm-list order", () => {
    expect(gradeProfitPath("cash", "single")).toBe("/v1/admin/grade-profit?payout=cash&ship=single");
    expect(gradeProfitPath("fancash", "combined", "sv8")).toBe("/v1/admin/grade-profit?payout=fancash&ship=combined&set=sv8");
  });

  it("shows the suggestion beside Phil's own tier, never replacing it", () => {
    expect(tierCellText(gp("A", 1), "C")).toBe("A (yours: C)");
    expect(tierCellText(gp(undefined), "S")).toBe("— (yours: S)");
    expect(tierCellText(gp("B", 1))).toBe("B");
  });

  it("labels an estimated CGC grader and formats blanks", () => {
    expect(graderText(gp(undefined, 5, { best: { grader: "cgc", service_tier: "Bulk", estimate: true, profit_cents: 5 } }))).toBe("CGC Bulk (estimate)");
    expect(graderText(gp(undefined))).toBe("—");
    expect(aCardsText(undefined)).toBe("—");
    expect(aCardsText(3.25)).toBe("3.3");
    expect(usd(-1234)).toBe("−$12.34");
    expect(usd(undefined)).toBe("—");
  });

  it("counts cards with profit above $0", () => {
    expect(profitableCount([card("a", gp("A", 1)), card("b", gp(undefined, 0)), card("c", gp(undefined))])).toBe(1);
  });
});

describe("grade profit settings", () => {
  it("accepts the defaults and rejects out-of-range values", async () => {
    const { DEFAULT_GRADE_PROFIT, gradeProfitError } = await import("./gradeProfit");
    expect(gradeProfitError(DEFAULT_GRADE_PROFIT)).toBeNull();
    expect(gradeProfitError({ ...DEFAULT_GRADE_PROFIT, chance_cap: 1.2 })).toMatch(/Chance cap/);
    expect(gradeProfitError({ ...DEFAULT_GRADE_PROFIT, tier_b: { ...DEFAULT_GRADE_PROFIT.tier_b, min_chance: 2 } })).toMatch(/tier rule/);
  });
});
