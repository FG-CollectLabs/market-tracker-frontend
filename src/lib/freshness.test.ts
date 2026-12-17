import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ago, daysAgo, freshness, isStale, newest } from "./freshness";

// Unit tests sit next to the module they test (src/lib/x.ts → src/lib/x.test.ts)
// and pin the clock when the code reads Date.now().
describe("freshness", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("counts whole days back", () => {
    expect(daysAgo("2026-12-10T12:00:00Z")).toBe(7);
    expect(daysAgo(null)).toBeNull();
    expect(ago("2026-12-17T08:00:00Z")).toBe("today");
    expect(ago("2026-12-16T12:00:00Z")).toBe("1 day ago");
    expect(ago(undefined)).toBe("never");
  });

  it("flags a missed weekly run, then old data", () => {
    expect(freshness("2026-12-12T12:00:00Z")).toBe("fresh");
    expect(isStale("2026-12-12T12:00:00Z")).toBe(false);
    expect(freshness("2026-12-01T12:00:00Z")).toBe("late");
    expect(isStale("2026-12-01T12:00:00Z")).toBe(true);
    expect(freshness("2026-11-01T12:00:00Z")).toBe("old");
  });

  it("picks the newest timestamp, ignoring missing ones", () => {
    expect(newest([null, "2026-12-01T00:00:00Z", undefined, "2026-12-03T00:00:00Z"])).toBe("2026-12-03T00:00:00Z");
    expect(newest([null, undefined])).toBeNull();
  });
});
