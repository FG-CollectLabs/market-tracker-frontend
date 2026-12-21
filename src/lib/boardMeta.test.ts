import { describe, expect, it } from "vitest";
import { boardAgeText, getBoardMeta, parseBuiltAt, setBoardMeta } from "./boardMeta";

describe("boardMeta", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  it("says how old a copy is (R4)", () => {
    expect(boardAgeText(now - 6 * 60_000, now)).toBe("6 min old");
    expect(boardAgeText(now - 20_000, now)).toBe("just now");
    expect(boardAgeText(now - 125 * 60_000, now)).toBe("2 h 5 min old");
    expect(boardAgeText(now - 3 * 86_400_000, now)).toBe("3 days old");
  });
  it("reads the header and keeps the latest per board path", () => {
    expect(parseBuiltAt("2026-12-21T11:54:00Z")).toBe(now - 6 * 60_000);
    expect(parseBuiltAt(null)).toBeNull();
    expect(parseBuiltAt("nonsense")).toBeNull();
    setBoardMeta("/v1/admin/watchlist?show_passed=1", { builtAt: 1, updating: true, fetchedAt: 2 });
    expect(getBoardMeta("/v1/admin/watchlist")?.updating).toBe(true);
  });
});
