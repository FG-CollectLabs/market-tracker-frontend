import { describe, expect, it } from "vitest";
import { canRejectFor10, estimateText, progressCounts, scopeOf } from "./aiCentering";

// Acceptance tests for "AI centering" (collectibles-hq#46). Shapes follow the spec; where it leaves a
// field name open the test uses the spec's wording (see tests.md).

const odds = (front?: string, back?: string, reviewed = false) => ({
  id: 1, source: "ebay", status: "ready", created_at: "2026-12-22T00:00:00Z",
  front: { lr: 52, tb: 50 },
  ai_centering: { front: front ? { ai_state: front, ai_reviewed: reviewed } : undefined, back: back ? { ai_state: back, ai_reviewed: reviewed } : undefined },
});

describe("scopeOf (R7)", () => {
  it("is the filtered view, not the whole board", () => {
    const board = Array.from({ length: 20 }, (_, i) => ({ source: "ebay", listing_id: `L${i}` }));
    const view = board.filter((_, i) => i % 4 === 0);
    const scope = scopeOf(view);
    expect(scope).toHaveLength(5);
    expect(scope[0]).toEqual({ source: "ebay", listing_id: "L0" });
  });
  it("is empty for an empty view", () => expect(scopeOf([])).toEqual([]));
});

describe("progressCounts (R10)", () => {
  it("reads every count the dialog shows, missing ones as 0", () => {
    const c = progressCounts({ counts: { queued: 3, running: 1, proposed: 10, applied: 0, needs_me: 2, borderline: 1, skipped: 1 }, total: 18, cost_usd: 1.25 });
    expect(c).toMatchObject({ queued: 3, running: 1, proposed: 10, applied: 0, needs_me: 2, borderline: 1, skipped: 1, failed: 0 });
  });
});

describe("estimateText (R8, R5)", () => {
  const prep = {
    counts: { copies: 20, sides: 38 }, est_calls: { expected: 45, max: 150 }, model: "haiku", escalation_model: "sonnet",
    budget: { daily_cap: 300, used_today: 100, left: 200 }, would_exceed: false,
  };
  it("states cards, sides, calls and the budget left", () => {
    const t = estimateText(prep);
    for (const part of ["20", "38", "45", "150", "200"]) expect(t).toContain(part);
  });
  it("says so when the start would go over the budget", () => {
    const t = estimateText({ ...prep, budget: { daily_cap: 300, used_today: 290, left: 10 }, would_exceed: true });
    expect(t.toLowerCase()).toMatch(/budget|exceed|over|limit/);
    expect(t).toContain("10");
  });
});

describe("canRejectFor10 (R26)", () => {
  it("is false when a side was applied by the AI and nobody reviewed it", () => {
    expect(canRejectFor10(odds("applied", undefined, false) as never)).toBe(false);
    expect(canRejectFor10(odds("applied", "applied", false) as never)).toBe(false);
  });
  it("is true for a reviewed AI side, a proposal only, or no AI at all", () => {
    expect(canRejectFor10(odds("applied", undefined, true) as never)).toBe(true);
    expect(canRejectFor10(odds("proposed") as never)).toBe(true);
    expect(canRejectFor10(odds() as never)).toBe(true);
    expect(canRejectFor10(undefined)).toBe(true);
  });
});
