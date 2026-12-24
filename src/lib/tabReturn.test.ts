import { describe, expect, it } from "vitest";
import { TAB_CHECK_MIN_MS, shouldCheck, visibleRefs } from "./tabReturn";

// R16: returning to the tab asks about the visible copies, at most once a minute.
const T = Date.parse("2026-12-23T14:00:00Z");

describe("shouldCheck", () => {
  it("is one minute", () => expect(TAB_CHECK_MIN_MS).toBe(60_000));
  it.each([
    [0, T, true], // never checked
    [T - 59_000, T, false],
    [T - 60_000, T, true],
    [T - 3_600_000, T, true],
  ])("last=%i now=%i -> %s", (last, now, want) => {
    expect(shouldCheck(last, now)).toBe(want);
  });
});

describe("visibleRefs", () => {
  it("lists id and read_at of the rows on screen, once each, skipping rows with no odds", () => {
    const rows = [
      { grade_odds: { id: 12, read_at: "2026-12-23T13:00:00Z" } },
      { grade_odds: { id: 12, read_at: "2026-12-23T13:00:00Z" } },
      { grade_odds: { id: 40 } },
      { grade_odds: undefined },
      {},
    ];
    const refs = visibleRefs(rows);
    expect(refs.map((r) => r.id).sort((a, b) => a - b)).toEqual([12, 40]);
    expect(refs.find((r) => r.id === 12)?.read_at).toBe("2026-12-23T13:00:00Z");
  });
});
