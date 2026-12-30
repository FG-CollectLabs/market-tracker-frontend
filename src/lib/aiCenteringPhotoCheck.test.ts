import { describe, expect, it } from "vitest";
import { photoCheckLine, toggleInclude } from "./aiCentering";

// Acceptance tests for collectibles-hq#299 (check photos by script), the AI centering confirm box: R9, R11.
// Contract (from the spec): photoCheckLine(pc) takes the prepare answer's `photo_check` block and returns
// the box's line; with no block it returns "". toggleInclude(include, id) adds or removes one copy id and
// returns a sorted, unique list, without changing the input.

const group = (count: number, extra: Record<string, unknown> = {}) => ({ count, copies: [], ...extra });
const pc = (skip: boolean) => ({
  enabled: true, skip, check_version: "pc1", threshold_stamp: "3f9a0c11e2b4", copies: 412,
  to_run: group(300),
  without_both_sides: group(40, { would_skip: !skip }),
  poor: group(52, { would_skip: !skip }),
  not_checked: group(20),
  included: [] as number[], unavailable: "",
});

describe("photoCheckLine (R9, R11)", () => {
  it("with skipping on: 'N copies: A to run, B without both sides, C poor photos'", () => {
    expect(photoCheckLine(pc(true))).toBe("412 copies: 300 to run, 40 without both sides, 52 poor photos (20 not checked, they run)");
  });
  it("with skipping off: says 'would skip' and that every copy runs", () => {
    const line = photoCheckLine(pc(false));
    expect(line).toMatch(/would skip/i);
    expect(line).toMatch(/412 copies/);
    expect(line).toMatch(/40 without both sides/);
    expect(line).toMatch(/52 poor/);
    expect(line).toMatch(/skipping is off: all run/i);
  });
  it("is empty for an older pre-grader (no photo_check)", () => {
    expect(photoCheckLine(undefined)).toBe("");
  });
  it("is empty when the check couldn't run", () => {
    expect(photoCheckLine({ ...pc(true), unavailable: "migration_missing" })).toBe("");
  });
});

describe("toggleInclude (R11: include one copy anyway, this job only)", () => {
  it.each([
    [[], 5, [5]],
    [[9, 3], 5, [3, 5, 9]],
    [[3, 5, 9], 5, [3, 9]],
    [[3, 3], 3, []],
  ])("%j + %i → %j", (list, id, want) => {
    expect(toggleInclude(list as number[], id as number)).toEqual(want);
  });
  it("doesn't change its input", () => {
    const list = [4, 2];
    toggleInclude(list, 7);
    expect(list).toEqual([4, 2]);
  });
});
