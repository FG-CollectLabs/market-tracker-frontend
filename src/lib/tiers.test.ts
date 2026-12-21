import { describe, expect, it } from "vitest";
import { sortByTier, sortByValue, tierCounts, tierMatches, type TierKey } from "./tiers";

const card = (set_code: string, number: string, tier?: string | null) => ({ set_code, number, tier });

describe("tiers", () => {
  it("orders S, A, B, C, D, then none, across sets (R9)", () => {
    const list = [card("sv1", "1"), card("sv2", "2", "D"), card("sv1", "3", "A"), card("sv3", "4", "S"), card("sv2", "5", "C"), card("sv1", "6", "B"), card("sv3", "7", "A")];
    expect(sortByTier(list).map((c) => c.tier ?? "none")).toEqual(["S", "A", "A", "B", "C", "D", "none"]);
    // Inside a tier the by-set order is kept.
    expect(sortByTier(list).filter((c) => c.tier === "A").map((c) => c.number)).toEqual(["3", "7"]);
  });

  it("filters to several tiers and combines with a set filter (R10)", () => {
    const list = [card("sv1", "1", "S"), card("sv1", "2", "A"), card("sv1", "3", "B"), card("sv2", "4", "S"), card("sv1", "5")];
    const picked = new Set<TierKey>(["S", "A"]);
    expect(list.filter((c) => c.set_code === "sv1" && tierMatches(c.tier, picked)).map((c) => c.number)).toEqual(["1", "2"]);
    expect(list.filter((c) => tierMatches(c.tier, new Set<TierKey>(["none"])))).toHaveLength(1);
    expect(list.filter((c) => tierMatches(c.tier, new Set()))).toHaveLength(5);
    expect(tierCounts(list)).toEqual({ S: 2, A: 1, B: 1, C: 0, D: 0, none: 1 });
  });

  it("sorts by profit on a 10, highest first, missing last (R15)", () => {
    const rows = [{ k: "a", v: 500 }, { k: "b", v: undefined }, { k: "c", v: 9300 }, { k: "d", v: -100 }, { k: "e", v: null }];
    expect(sortByValue(rows, (r) => r.v).map((r) => r.k)).toEqual(["c", "a", "d", "b", "e"]);
    expect(sortByValue(rows, (r) => r.v, "asc").map((r) => r.k)).toEqual(["d", "a", "c", "b", "e"]);
  });
});
