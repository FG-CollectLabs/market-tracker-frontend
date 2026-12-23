import { describe, expect, it } from "vitest";
import { basisLabel, formatAssumption, needsLabel, parseCents, snapshotOdds } from "./boughtLearn";
import type { Assumption, BoughtCopy } from "./api";

// Acceptance tests for "learn from bought cards" (collectibles-hq#55): the Bought tab's pure helpers.
// Synthetic values only.

const asm = (over: Partial<Assumption>): Assumption =>
  ({ key: "x", label: "x", n: 30, needed: 0, unit: "share", note: "", ...over }) as Assumption;

// Flattens whatever shape formatAssumption returns (an object of strings or one string) to one text.
const text = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

describe("parseCents (R3, R5, R13)", () => {
  it.each([
    ["26.00", 2600],
    ["$26.00", 2600],
    ["1,234.50", 123450],
    ["$1,234.5", 123450],
    ["0", 0],
    ["23.5", 2350],
  ])("reads %s as %i cents", (input, cents) => {
    expect(parseCents(input)).toBe(cents);
  });

  it.each([[""], ["   "]])("returns null for blank %j (clears the override)", (input) => {
    expect(parseCents(input)).toBeNull();
  });

  it.each([["abc"], ["-5"], ["12.345"], ["1.2.3"], ["$"]])("returns undefined for invalid %j", (input) => {
    expect(parseCents(input)).toBeUndefined();
  });
});

describe("basisLabel (R9)", () => {
  it.each([
    ["seller", "seller's own"],
    ["overall", "overall"],
    ["start", "starting value"],
  ])("%s -> %s", (basis, label) => {
    expect(basisLabel(basis)).toBe(label);
  });
});

describe("needsLabel (R11)", () => {
  it.each([
    [29, 1, "needs 1 more"],
    [20, 10, "needs 10 more"],
    [30, 0, ""],
    [45, 0, ""],
  ])("n=%i needed=%i -> %j", (n, needed, label) => {
    expect(needsLabel(asm({ n, needed }))).toBe(label);
  });
});

describe("formatAssumption (R10)", () => {
  it("shows a share as a percentage", () => {
    const s = text(formatAssumption(asm({ unit: "share", assumed: 0.4, actual: 0.2, gap: -0.2, suggested: 0.5 })));
    expect(s).toContain("40%");
    expect(s).toContain("20%");
  });

  it("shows cents as dollars", () => {
    const s = text(formatAssumption(asm({ unit: "cents", assumed: 2000, actual: 1500, gap: -500, suggested: 1500 })));
    expect(s).toContain("$20");
    expect(s).toContain("$15");
  });

  it("shows a multiplier with ×", () => {
    const s = text(formatAssumption(asm({ unit: "multiplier", assumed: 1, actual: 0.75, gap: -0.25, suggested: 0.75 })));
    expect(s).toContain("×");
  });

  it("has no suggested text below 30 results (R11)", () => {
    const s = formatAssumption(asm({ unit: "share", n: 29, needed: 1, assumed: 0.4, actual: 0.2, gap: -0.2 }));
    const sug = typeof s === "object" && s !== null ? (s as Record<string, unknown>).suggested : undefined;
    expect(sug === undefined || sug === "" || sug === null).toBe(true);
  });
});

describe("snapshotOdds (R1, R2)", () => {
  it("says 'no snapshot' for a copy bought before the change", () => {
    expect(snapshotOdds({ has_snapshot: false } as BoughtCopy)).toBe("no snapshot");
    expect(snapshotOdds({} as BoughtCopy)).toBe("no snapshot");
  });

  it("shows the snapshot P(10) as a percentage", () => {
    const c = { has_snapshot: true, snapshot: { version: 1, taken_at: "2026-01-01T00:00:00Z", odds: { psa10_p: 0.42 } } } as unknown as BoughtCopy;
    expect(snapshotOdds(c)).toContain("42");
  });
});
