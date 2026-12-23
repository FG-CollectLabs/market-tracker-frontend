import { describe, expect, it } from "vitest";
import {
  approveMessage,
  confirmAllText,
  confidenceOf,
  groupByType,
  reasonOf,
  runMessage,
  selectedOfType,
  suggestionType,
  toggleSelected,
} from "./watchSuggestions";
import type { WatchSuggestion } from "./api";

// Acceptance tests for collectibles-hq#54. Made-up rows, no real data.
const row = (over: Partial<WatchSuggestion> & { id: number }): WatchSuggestion =>
  ({
    display_key: `k${over.id}`,
    name: `Card ${over.id}`,
    set_code: "sv0",
    rule: "raw_window",
    grade: "PSA 10",
    summary: "old summary",
    score: 1,
    targets: [],
    created_at: "2026-12-21T00:00:00Z",
    ...over,
  }) as WatchSuggestion;

describe("suggestionType (R8, R12)", () => {
  it.each([
    [{ id: 1, type: "move" }, "move"],
    [{ id: 2, rule: "tier_move" }, "move"],
    [{ id: 3, rule: "tier_remove" }, "remove"],
    [{ id: 4, rule: "tier_add" }, "add"],
    [{ id: 5, rule: "raw_window" }, "add"], // old backend row
    [{ id: 6, rule: "auction_discount" }, "add"],
  ] as const)("%j -> %s", (x, want) => {
    expect(suggestionType(row(x as never))).toBe(want);
  });
});

describe("groupByType (R8)", () => {
  it("groups in add, move, remove order and keeps server order", () => {
    const g = groupByType([
      row({ id: 1, type: "remove" }),
      row({ id: 2, type: "add" }),
      row({ id: 3, type: "move" }),
      row({ id: 4, type: "add" }),
      row({ id: 5 }),
    ]);
    expect(Object.keys(g)).toEqual(["add", "move", "remove"]);
    expect(g.add.map((x) => x.id)).toEqual([2, 4, 5]);
    expect(g.move.map((x) => x.id)).toEqual([3]);
    expect(g.remove.map((x) => x.id)).toEqual([1]);
  });
});

describe("reasonOf / confidenceOf (R7)", () => {
  it("uses reason, falls back to summary", () => {
    expect(reasonOf(row({ id: 1, reason: "Move B → A: because" }))).toBe("Move B → A: because");
    expect(reasonOf(row({ id: 2 }))).toBe("old summary");
  });
  it("returns the confidence, or null from an old backend", () => {
    expect(confidenceOf(row({ id: 1, confidence: "high" }))).toBe("high");
    expect(confidenceOf(row({ id: 2 }))).toBeNull();
  });
});

describe("runMessage (R12)", () => {
  it("names each type and the withdrawn count", () => {
    const m = runMessage({
      proposed: 3, added: 3, updated: 4, skipped_recently_dismissed: 1, expired: 0, withdrawn: 2,
      by_type: { add: { proposed: 1, added: 1, updated: 2 }, move: { proposed: 1, added: 1, updated: 1 }, remove: { proposed: 1, added: 1, updated: 1 } },
      tier_run_recorded: true, tier_runs: 3,
    });
    for (const s of ["add", "move", "remove", "2 withdrawn"]) expect(m).toContain(s);
    expect(m).not.toContain("start after 2 runs");
  });
  it("falls back when by_type is missing (old backend)", () => {
    const m = runMessage({ proposed: 2, added: 2, updated: 1, skipped_recently_dismissed: 0, expired: 0 });
    expect(m).toContain("2");
    expect(m).not.toContain("undefined");
  });
  it("says Move and Remove wait for 2 runs when fewer are recorded", () => {
    const m = runMessage({ proposed: 0, added: 0, updated: 0, skipped_recently_dismissed: 0, expired: 0, tier_run_recorded: true, tier_runs: 1 });
    expect(m).toContain("start after 2 runs");
    expect(m).toContain("1 so far");
  });
});

describe("approveMessage (R10)", () => {
  it("reports applied and skipped", () => {
    const m = approveMessage({ applied: 3, skipped: 1, results: [{ id: 9, status: "skipped", reason: "tier set by you" }] });
    expect(m).toContain("Applied 3, skipped 1");
    expect(m).toContain("tier set by you");
  });
  it("handles no skips", () => {
    expect(approveMessage({ applied: 2, skipped: 0, results: [] })).toContain("Applied 2, skipped 0");
  });
});

describe("confirmAllText (R10)", () => {
  it("shows the count and the type", () => {
    const t = confirmAllText("move", 12);
    expect(t).toContain("12");
    expect(t.toLowerCase()).toContain("move");
  });
});

describe("selection (R10)", () => {
  it("toggles ids in and out without mutating", () => {
    const a = new Set<number>();
    const b = toggleSelected(a, 5);
    expect([...b]).toEqual([5]);
    expect(a.size).toBe(0);
    expect(toggleSelected(b, 5).size).toBe(0);
  });
  it("ticking three rows gives exactly those three ids", () => {
    const xs = [1, 2, 3, 4, 5].map((id) => row({ id, type: "add" }));
    let sel = new Set<number>();
    for (const id of [2, 4, 5]) sel = toggleSelected(sel, id);
    expect(selectedOfType(xs, sel, "add").sort()).toEqual([2, 4, 5]);
  });
  it("only returns ids of the asked type", () => {
    const xs = [row({ id: 1, type: "add" }), row({ id: 2, type: "move" })];
    expect(selectedOfType(xs, new Set([1, 2]), "move")).toEqual([2]);
  });
});
