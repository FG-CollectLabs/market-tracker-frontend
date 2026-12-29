import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTE_MAX, buildClear, buildSet, defaultRange, isNotSetUp, rangeError, utcToday } from "./noDataMarks";

const NOW = new Date("2026-03-10T12:00:00Z");
afterEach(() => vi.useRealTimers());

describe("utcToday / defaultRange (R9)", () => {
  it("30 days ending on the UTC date", () => {
    expect(utcToday(NOW)).toBe("2026-03-10");
    expect(defaultRange(NOW)).toEqual({ from: "2026-02-09", to: "2026-03-10" });
  });
  it("late evening US time already uses the next UTC date", () => {
    expect(utcToday(new Date("2026-03-10T23:30:00-05:00"))).toBe("2026-03-11");
  });
  it("uses the system clock when no date is given", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(utcToday()).toBe("2026-03-10");
  });
});

describe("rangeError (R9)", () => {
  it.each([
    ["2026-03-10", "2026-03-09", false],
    ["2026-03-10", "2026-03-10", true],
    ["2025-03-10", "2026-03-10", true],
    ["2024-01-01", "2026-03-10", false],
    ["nope", "2026-03-10", false],
  ])("%s..%s ok=%s", (from, to, ok) => expect(rangeError(from, to) === null).toBe(ok));
  it("366 days ok, 367 not (both days counted, as the backend's daysIn)", () => {
    expect(rangeError("2025-03-10", "2026-03-10")).toBeNull();
    expect(rangeError("2025-03-09", "2026-03-10")).not.toBeNull();
  });
});

const base = { source: "test_src", scope: "sales" as const, day: "2026-03-05", note: "Source was down" };

describe("buildSet (R10)", () => {
  it("valid set body, reason defaults to manual", () => {
    expect(buildSet(base, NOW)).toEqual({ body: { source: "test_src", scope: "sales", day: "2026-03-05", no_data: true, reason: "manual", note: "Source was down" } });
  });
  it("keeps a chosen reason", () => {
    expect(buildSet({ ...base, reason: "outage" }, NOW)).toEqual({ body: expect.objectContaining({ reason: "outage" }) });
  });
  it("trims source and note", () => {
    const r = buildSet({ ...base, source: " test_src ", note: "  hi  " }, NOW);
    expect(r).toEqual({ body: expect.objectContaining({ source: "test_src", note: "hi" }) });
  });
  it.each([["" ], ["   "]])("empty note %j is an error and no body", (note) => {
    const r = buildSet({ ...base, note }, NOW);
    expect("error" in r && r.error).toBeTruthy();
    expect("body" in r).toBe(false);
  });
  it.each([
    [500, true], [501, false],
  ])("note of %i characters ok=%s", (n, ok) => {
    expect("body" in buildSet({ ...base, note: "a".repeat(n) }, NOW)).toBe(ok);
    expect(NOTE_MAX).toBe(500);
  });
  it("counts note length by code points", () => {
    expect("body" in buildSet({ ...base, note: "😀".repeat(500) }, NOW)).toBe(true);
    expect("body" in buildSet({ ...base, note: "😀".repeat(501) }, NOW)).toBe(false);
  });
  it.each([
    ["2026-03-10", true], ["2026-03-11", false], ["", false], ["03/05/2026", false],
  ])("day %j ok=%s", (day, ok) => expect("body" in buildSet({ ...base, day }, NOW)).toBe(ok));
  it.each([["Fanatics", false], ["test_src", true], ["a b", false], ["", false]])("source %j ok=%s", (source, ok) =>
    expect("body" in buildSet({ ...base, source }, NOW)).toBe(ok));
});

describe("buildClear (R10)", () => {
  it("no_data false and no reason key", () => {
    const r = buildClear(base, NOW);
    expect(r).toEqual({ body: { source: "test_src", scope: "sales", day: "2026-03-05", no_data: false, note: "Source was down" } });
    if ("body" in r) expect("reason" in r.body).toBe(false);
  });
  it("needs a note", () => {
    const r = buildClear({ ...base, note: " " }, NOW);
    expect("error" in r).toBe(true);
  });
});

describe("isNotSetUp (R11)", () => {
  it.each([
    [new Error("409: no_data_days is missing: apply the migration"), true],
    [new Error("400: invalid"), false],
    [new Error("500: boom"), false],
    ["409: x", false],
    [null, false],
  ])("%j -> %s", (e, want) => expect(isNotSetUp(e)).toBe(want));
});
