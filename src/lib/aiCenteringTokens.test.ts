import { describe, expect, it } from "vitest";
import * as ai from "./aiCentering";

// Acceptance tests for "limit AI centering by tokens" (collectibles-hq#300): the pure wording of the
// Start dialog and job panel. Shapes follow the spec's "API: prepare" and "API: job" blocks.
// Functions are read from the module namespace so a missing one fails its own test, not the file.

const fn = (name: string) => (ai as Record<string, any>)[name] as (...a: any[]) => any;

const prep = (over: Record<string, unknown> = {}) => ({
  decides: true, trial: false, run_budget: 1_000_000, day_budget: 0,
  day_used: { standard: 0, plain: 0 }, day_left: null, remaining: 1_000_000, safety_cap: 2000,
  estimate: {
    sampled: 100, avg_per_copy: { standard: 40000, plain: 75000, usd: 0.04 },
    avg_cheapest_quarter: { standard: 20000, plain: 38000 }, fit: 25, fit_up_to: 50,
  },
  trial_offer: { offered: false, copies: 20 }, subscription: null, ...over,
});

describe("fmtTokens (R4)", () => {
  it("shows the standard and the plain total", () => {
    const t = fn("fmtTokens")({ standard: 11790, plain: 21060 });
    expect(t).toContain("11,790");
    expect(t).toContain("21,060");
    expect(t).toMatch(/standard/);
    expect(t).toMatch(/total/);
  });
  it("shows zero, not blank", () => {
    expect(fn("fmtTokens")({ standard: 0, plain: 0 })).toContain("0");
  });
});

describe("usdText (R3, R4)", () => {
  it("labels every dollar figure API-equivalent", () => {
    expect(fn("usdText")(0.0123)).toContain("API-equivalent");
    expect(fn("usdText")(0.0123)).toContain("$0.01");
  });
});

describe("tokenEstimateText (R10, R11)", () => {
  it("says how many copies fit, with the high end, the average and the sample", () => {
    const t = fn("tokenEstimateText")(prep(), 40);
    expect(t).toContain("About 25 copies fit");
    expect(t).toContain("50");
    expect(t).toContain("40,000");
    expect(t).toContain("75,000");
    expect(t).toMatch(/last 100 copies/);
  });
  it("says how many copies it used when fewer than 100", () => {
    const p = prep();
    p.estimate.sampled = 7;
    expect(fn("tokenEstimateText")(p, 40)).toMatch(/last 7 copies/);
  });
  it("with budgets off says no budget is set and shows the average only", () => {
    const p = prep({ decides: false, run_budget: 0, day_budget: 0, remaining: null });
    p.estimate.fit = null as any;
    p.estimate.fit_up_to = null as any;
    const t = fn("tokenEstimateText")(p, 40);
    expect(t).toMatch(/No token budget is set/);
    expect(t).toContain("40,000");
    expect(t).not.toMatch(/copies fit/);
  });
  it("with no figures says so and offers the 20-copy trial", () => {
    const t = fn("tokenEstimateText")(prep({ estimate: null, trial_offer: { offered: true, copies: 20 } }), 40);
    expect(t).toMatch(/No figures yet/);
    expect(t).toMatch(/20-copy trial/);
  });
  it("does not break when the pre-grader sent no tokens block (old server)", () => {
    expect(() => fn("tokenEstimateText")(undefined, 40)).not.toThrow();
    expect(fn("tokenEstimateText")(undefined, 40)).toMatch(/No figures yet/);
  });
});

describe("usedLeftText (R6)", () => {
  it("shows used and left", () => {
    expect(fn("usedLeftText")({ budget: 100000, used: { standard: 81000, plain: 190000 }, left: 19000 })).toBe("81,000 of 100,000 used · 19,000 left");
  });
  it("says off when the budget is 0", () => {
    const t = fn("usedLeftText")({ budget: 0, used: { standard: 5000, plain: 9000 }, left: null });
    expect(t).toMatch(/off/i);
    expect(t).not.toMatch(/left/);
  });
  it("never shows a negative left after an overshoot", () => {
    const t = fn("usedLeftText")({ budget: 100000, used: { standard: 130000, plain: 200000 }, left: -30000 });
    expect(t).not.toContain("-30,000");
    expect(t).toContain("130,000");
  });
});

describe("subscriptionText (R7)", () => {
  it("shows both windows", () => {
    expect(fn("subscriptionText")({ five_hour_pct: 42, seven_day_pct: 12 })).toBe("Subscription 42% (5 h) · 12% (7 days)");
  });
  it("says no subscription figures when there is no reading", () => {
    expect(fn("subscriptionText")(null)).toBe("no subscription figures");
    expect(fn("subscriptionText")(undefined)).toBe("no subscription figures");
  });
});

describe("pausedReasonText (R6, R7, R8)", () => {
  it.each(["tokens_run", "tokens_day", "subscription", "ai_limit", "person"])("%s has words", (r) => {
    const t = fn("pausedReasonText")(r);
    expect(t).toBeTruthy();
    expect(t).not.toBe(r);
    expect(t).not.toContain("_");
  });
  it("the three new reasons differ", () => {
    const set = new Set(["tokens_run", "tokens_day", "subscription"].map((r) => fn("pausedReasonText")(r)));
    expect(set.size).toBe(3);
  });
});

describe("summaryLines (R12)", () => {
  const summary = (over: Record<string, unknown> = {}) => ({
    sides: 40, copies: 20, per_side: { standard: 2025, plain: 4750 }, per_copy: { standard: 4050, plain: 9500 },
    total: { standard: 81000, plain: 190000, usd: 0.09 },
    by_model: [{ model: "haiku", jobs: 70, standard: 50000, plain: 160000, usd: 0.05 }, { model: "sonnet", jobs: 6, standard: 31000, plain: 30000, usd: 0.04 }],
    escalated_sides: 6, no_figures_jobs: 1, no_figures_sides: 1,
    approved: 12, per_approved: { standard: 6750, plain: 15833 }, ...over,
  });
  it("lists per side, per copy, by model, escalated and per approved reading", () => {
    const text = (fn("summaryLines")(summary()) as string[]).join("\n");
    expect(text).toContain("2,025");
    expect(text).toContain("4,050");
    expect(text).toMatch(/haiku/);
    expect(text).toMatch(/sonnet/);
    expect(text).toContain("6");
    expect(text).toContain("6,750");
  });
  it("says none approved yet", () => {
    const text = (fn("summaryLines")(summary({ approved: 0, per_approved: null })) as string[]).join("\n");
    expect(text).toMatch(/none approved yet/);
  });
  it("mentions jobs with no figures (R9)", () => {
    expect((fn("summaryLines")(summary()) as string[]).join("\n")).toMatch(/no figures/i);
  });
});

// Existing behaviour the change must keep: with no tokens block the old estimate text is unchanged.
describe("estimateText (existing)", () => {
  it("still words the call estimate", () => {
    const t = ai.estimateText({
      counts: { copies: 3, sides: 6 }, est_calls: { expected: 8, max: 12 },
      budget: { daily_cap: 300, used_today: 0, left: 300 }, would_exceed: false,
    } as any);
    expect(t).toContain("3 cards · 6 sides");
    expect(t).toContain("300 of 300 left today");
  });
});
