import { describe, expect, it } from "vitest";
import { filterRows, gemRateLimitDays, outOfDateCount, setFreshnessRows, sourceState, type FreshSetInput } from "./setFreshness";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const set = (o: Partial<FreshSetInput> & { code: string }): FreshSetInput => ({
  name: o.code, lang: "en", release_date: "2024-01-01", tracked: 10,
  pricecharting_at: daysAgo(1), fanatics_at: daysAgo(1), psa_pop_at: daysAgo(1), cgc_pop_at: daysAgo(1), ...o,
});

describe("setFreshness", () => {
  it("lists every tracked set of the chosen language once, with four sources (R16)", () => {
    const rows = setFreshnessRows([set({ code: "sv1" }), set({ code: "jp-sv1", lang: "ja" }), set({ code: "sv2" }), set({ code: "sv1" }), set({ code: "sv9", tracked: 0 })], "en", NOW);
    expect(rows.map((r) => r.code).sort()).toEqual(["sv1", "sv2"]);
    expect(Object.keys(rows[0].cells)).toEqual(["pricecharting", "fanatics", "psa_pop", "cgc_pop"]);
  });

  it("judges gem rates by the set's age, and says never (R17)", () => {
    const twoMonths = new Date(NOW - 61 * 86_400_000).toISOString().slice(0, 10);
    const twoYears = "2024-12-01";
    expect(gemRateLimitDays(twoMonths, NOW)).toBe(8);
    expect(gemRateLimitDays("2026-06-01", NOW)).toBe(30);
    expect(gemRateLimitDays(twoYears, NOW)).toBe(90);
    expect(gemRateLimitDays(null, NOW)).toBe(30);
    const [young] = setFreshnessRows([set({ code: "a", release_date: twoMonths, psa_pop_at: daysAgo(10) })], "en", NOW);
    expect(young.cells.psa_pop.state).toBe("stale");
    const [old] = setFreshnessRows([set({ code: "b", release_date: twoYears, psa_pop_at: daysAgo(10), cgc_pop_at: null })], "en", NOW);
    expect(old.cells.psa_pop.state).toBe("fresh");
    expect(old.cells.cgc_pop.state).toBe("never");
    expect(sourceState(daysAgo(9), 8, NOW)).toBe("stale");
    expect(sourceState(daysAgo(7), 8, NOW)).toBe("fresh");
  });

  it("puts the most stale sets first and counts those out of date (R18)", () => {
    const rows = setFreshnessRows([
      set({ code: "fresh" }),
      set({ code: "one", fanatics_at: daysAgo(20) }),
      set({ code: "three", pricecharting_at: daysAgo(20), fanatics_at: null, cgc_pop_at: daysAgo(200) }),
    ], "en", NOW);
    expect(rows.map((r) => r.code)).toEqual(["three", "one", "fresh"]);
    expect(outOfDateCount(rows)).toBe(2);
    expect(filterRows(rows, true, "").map((r) => r.code)).toEqual(["three", "one"]);
    expect(filterRows(rows, false, "fanatics").map((r) => r.code)).toEqual(["three", "one"]);
    expect(filterRows(rows, false, "pricecharting").map((r) => r.code)).toEqual(["three"]);
  });
});
