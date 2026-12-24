import { describe, expect, it } from "vitest";
import { agoText, oddsMetaText } from "./oddsMeta";

const now = Date.parse("2026-12-23T14:10:00Z");

describe("oddsMetaText", () => {
  it("joins what is there", () => {
    const t = oddsMetaText({ read_at: "2026-12-23T14:08:00Z", engine_version: "v0.7.6", measured_at: "2026-12-23T14:05:00Z" }, now);
    expect(t).toMatch(/^read 2 min ago · engine v0\.7\.6 · measured /);
  });
  it("leaves empty parts out (before the migration / pre-grader change)", () => {
    expect(oddsMetaText({ read_at: "2026-12-23T14:10:00Z" }, now)).toBe("read just now");
    expect(oddsMetaText({}, now)).toBe("");
    expect(oddsMetaText(undefined, now)).toBe("");
  });
  it.each([
    ["2026-12-23T13:10:00Z", "1 h ago"],
    ["2026-12-20T14:10:00Z", "3 d ago"],
  ])("%s -> %s", (iso, want) => expect(agoText(iso, now)).toBe(want));
});
